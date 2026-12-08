# Migrations do Supabase — Fase 1 (Kit da vaga) e envio de e-mail

## O que há aqui

- `20261207_fase1_kit_da_vaga.sql` — tabelas `jobs`, `queue_items`,
  `job_kits`, `ai_jobs` e `qa_bank`, todas com RLS por usuário
  (`user_id = auth.uid()`), mais o bucket privado `kits` para os PDFs
  gerados. Nada é aplicado automaticamente: o arquivo é só o que vai
  para o repo.
- `20261207_envio_email.sql` — tabelas `email_sends` (registro dos
  e-mails enviados, com dedupe por empresa) e `email_optouts` (lista de
  supressão), mais a função `add_email_optout` (SECURITY DEFINER, só
  insere) usada pela página pública de remoção do rodapé do e-mail.
  Aplicar depois da Fase 1, no mesmo SQL Editor.

## Como aplicar (sem tocar em produção pelo código)

1. Abra o projeto no Supabase Dashboard → **SQL Editor** → **New query**.
2. Cole o conteúdo de `20261207_fase1_kit_da_vaga.sql` e rode.
3. Cole o conteúdo de `20261207_envio_email.sql` e rode.
4. Confirme que as 7 tabelas existem em **Table Editor** e que o bucket
   `kits` existe em **Storage** (privado).
4. Alternativa com CLI (se o projeto já usa): `supabase db push`
   a partir da raiz do repo.

Enquanto a migration não for aplicada, o site continua funcionando no
modo local: os endpoints devolvem `tabelas_nao_aplicadas` e o navegador
usa a fila local (Fase 2), sem erro para a pessoa.

## Verificar

```sql
select table_name from information_schema.tables
where table_schema = 'public'
and table_name in ('jobs', 'queue_items', 'job_kits', 'ai_jobs', 'qa_bank', 'email_sends', 'email_optouts');
```

## Retenção dos PDFs (30 dias após a confirmação)

Não há job automático no plano gratuito. Para limpar manualmente:

```sql
-- Apaga os kits de vagas confirmadas há mais de 30 dias
-- (o arquivo no Storage deve ser removido junto, pelo Dashboard).
delete from public.job_kits
where job_id in (
  select job_id from public.queue_items
  where status = 'enviada' and confirmed_at < now() - interval '30 days'
);
```
