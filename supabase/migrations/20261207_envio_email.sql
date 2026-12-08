-- Envio de e-mail com currículo — Fase 1 (07/12/2026).
-- Tabelas do envio de e-mail por CNPJ, todas com RLS por usuário
-- (user_id = auth.uid()). NADA aqui é aplicado sozinho: este arquivo é só
-- o que vai para o repo. Para aplicar, veja supabase/migrations/README.md.
--
-- Convenções:
--   email_sends: um registro por e-mail enviado. A chave única
--     (user_id, cnpj, to_email) é o dedupe: um e-mail por empresa; o segundo
--     envio à mesma empresa exige confirmação explícita no front (o servidor
--     recusa sem confirmDuplicate e o front mostra o aviso).
--   email_optouts: lista de supressão. A escrita pública (quem recebe o
--     e-mail e clica no link do rodapé) passa pela função SECURITY DEFINER
--     add_email_optout — ela só insere na lista do remetente indicado no
--     link, nunca lê nem apaga nada. O envio recusa e-mails dessa lista.
--   Não guardamos telefone de MEI nem dados de sócios: só o necessário
--     (empresa, e-mail, assunto, data). A base inteira do CNPJ NÃO vem para
--     o banco — a empresa é consultada por CNPJ na hora (BrasilAPI) e só o
--     envio é registrado.

-- ============ email_sends ============
create table if not exists public.email_sends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  cnpj text not null,
  company_name text not null default '',
  to_email text not null,
  subject text not null default '',
  sent_at timestamptz not null default now(),
  provider text not null default 'brevo',
  provider_status text,
  kit_job_id uuid,
  constraint email_sends_user_company_unique unique (user_id, cnpj, to_email)
);
create index if not exists email_sends_user_day_idx on public.email_sends (user_id, sent_at desc);
alter table public.email_sends enable row level security;
drop policy if exists email_sends_owner on public.email_sends;
create policy email_sends_owner on public.email_sends for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ email_optouts ============
create table if not exists public.email_optouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  constraint email_optouts_user_email_unique unique (user_id, email)
);
create index if not exists email_optouts_user_email_idx on public.email_optouts (user_id, email);
alter table public.email_optouts enable row level security;
drop policy if exists email_optouts_owner on public.email_optouts;
create policy email_optouts_owner on public.email_optouts for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ opt-out público (SECURITY DEFINER, só insere) ============
-- Quem recebe o e-mail clica no link do rodapé e confirma a remoção sem
-- login. A função só insere (ou ignora, se já existir) na lista do
-- remetente indicado — não lê, não atualiza e não apaga nada.
create or replace function public.add_email_optout(p_user_id uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.email_optouts (user_id, email)
  values (p_user_id, lower(trim(p_email)))
  on conflict (user_id, email) do nothing;
end;
$$;
revoke all on function public.add_email_optout(uuid, text) from public;
grant execute on function public.add_email_optout(uuid, text) to anon, authenticated;
