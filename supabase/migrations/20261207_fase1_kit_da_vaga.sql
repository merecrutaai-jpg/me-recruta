-- Fase 1 — Kit da vaga (plano técnico §5).
-- Tabelas do modo sem extensão, todas com RLS por usuário (user_id = auth.uid()).
-- NADA aqui é aplicado sozinho: este arquivo é só o que vai para o repo.
-- Para aplicar, veja supabase/migrations/README.md. Não há dados de exemplo
-- nem credenciais neste arquivo. Retenção dos PDFs: 30 dias após a confirmação
-- (limpeza manual/SQL no README; nenhum job automático no plano gratuito).
--
-- Convenções:
--   jobs.source_url_normalized: URL normalizada (lib/kit.js normalizeUrl) ou
--     "texto:<hash>" para vaga colada como texto — a chave única impede duplicata.
--   queue_items.status: estados únicos da Fase 2 (src/queue.js QUEUE_STATUSES):
--     fila | kit | aberta | enviada | nao-enviada | pulada | voce
--   job_kits.content_hash: hash(vaga + versão/texto do currículo) — mesmo hash,
--     mesmo kit: não regenera nem paga IA duas vezes.

-- ============ jobs ============
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source_url_normalized text not null,
  url text,
  title text not null default '',
  company text not null default '',
  platform text not null default 'outra',
  description text not null default '',
  raw_text boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint jobs_user_url_unique unique (user_id, source_url_normalized)
);
create index if not exists jobs_user_created_idx on public.jobs (user_id, created_at desc);
alter table public.jobs enable row level security;
drop policy if exists jobs_owner on public.jobs;
create policy jobs_owner on public.jobs for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ queue_items ============
create table if not exists public.queue_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  status text not null default 'fila'
    check (status in ('fila', 'kit', 'aberta', 'enviada', 'nao-enviada', 'pulada', 'voce')),
  match_score int check (match_score is null or (match_score >= 0 and match_score <= 100)),
  skip_reason text,
  failure_code text,
  failure_message text,
  opened_at timestamptz,
  confirmed_at timestamptz,
  confirmed_mode text check (confirmed_mode is null or confirmed_mode in ('manual', 'extension')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint queue_user_job_unique unique (user_id, job_id)
);
create index if not exists queue_user_status_idx on public.queue_items (user_id, status, created_at desc);
create index if not exists queue_user_confirmed_idx on public.queue_items (user_id, confirmed_at desc);
alter table public.queue_items enable row level security;
drop policy if exists queue_owner on public.queue_items;
create policy queue_owner on public.queue_items for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ job_kits ============
create table if not exists public.job_kits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  resume_version int not null default 1,
  content_hash text not null,
  pdf_path text,
  answers jsonb not null default '[]'::jsonb,
  checklist jsonb not null default '{}'::jsonb,
  match_score int check (match_score is null or (match_score >= 0 and match_score <= 100)),
  created_at timestamptz not null default now(),
  constraint kits_user_job_hash_unique unique (user_id, job_id, content_hash)
);
create index if not exists kits_user_job_idx on public.job_kits (user_id, job_id, created_at desc);
alter table public.job_kits enable row level security;
drop policy if exists kits_owner on public.job_kits;
create policy kits_owner on public.job_kits for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ ai_jobs ============
create table if not exists public.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete cascade,
  type text not null default 'kit' check (type in ('kit')),
  payload_hash text not null,
  status text not null default 'pendente'
    check (status in ('pendente', 'processando', 'concluido', 'falhou')),
  attempts int not null default 0 check (attempts >= 0),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_jobs_user_status_idx on public.ai_jobs (user_id, status, created_at desc);
alter table public.ai_jobs enable row level security;
drop policy if exists ai_jobs_owner on public.ai_jobs;
create policy ai_jobs_owner on public.ai_jobs for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ qa_bank ============
-- Banco de respostas de questionários (antes só existia nas preferências do
-- navegador, sincronizadas via user_state). A chave é a pergunta normalizada
-- (mesma regra de src/queue.js qaKey / AnswerPanel qkey).
create table if not exists public.qa_bank (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  question text not null,
  answer text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint qa_user_key_unique unique (user_id, key)
);
create index if not exists qa_user_key_idx on public.qa_bank (user_id, key);
alter table public.qa_bank enable row level security;
drop policy if exists qa_owner on public.qa_bank;
create policy qa_owner on public.qa_bank for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ bucket "kits" (PDFs gerados, privado, retenção curta) ============
-- O bucket é criado aqui de forma idempotente; as políticas de Storage dão
-- acesso só aos arquivos com prefixo <user_id>/ (o path que o Worker usa).
insert into storage.buckets (id, name, public)
values ('kits', 'kits', false)
on conflict (id) do nothing;

drop policy if exists kits_storage_owner_read on storage.objects;
create policy kits_storage_owner_read on storage.objects for select
  using (bucket_id = 'kits' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists kits_storage_owner_write on storage.objects;
create policy kits_storage_owner_write on storage.objects for insert
  with check (bucket_id = 'kits' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists kits_storage_owner_update on storage.objects;
create policy kits_storage_owner_update on storage.objects for update
  using (bucket_id = 'kits' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists kits_storage_owner_delete on storage.objects;
create policy kits_storage_owner_delete on storage.objects for delete
  using (bucket_id = 'kits' and (storage.foldername(name))[1] = auth.uid()::text);
