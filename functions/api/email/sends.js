// GET /api/email/sends — envio de e-mail, Fase 1 (07/12/2026).
// Lista os e-mails enviados pela pessoa (mais recentes primeiro) e quantos
// já foram hoje (para o contador do limite diário de 50).
import { json, authUser, sbRest, tableMissing } from '../../../lib/ai.js'
import { EMAIL_DAILY_LIMIT } from '../../../lib/email.js'

export async function onRequestGet({ request }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  const list = await sbRest(request, `email_sends?select=id,cnpj,company_name,to_email,subject,sent_at,provider_status&user_id=eq.${user.id}&order=sent_at.desc&limit=50`)
  if (tableMissing(list)) return json({ error: 'tabelas_nao_aplicadas', message: 'As tabelas do envio de e-mail ainda não foram aplicadas no Supabase.' }, 503)
  if (!list.ok) return json({ error: 'nao_li_envios' }, 502)
  const today = new Date().toISOString().slice(0, 10)
  const day = await sbRest(request, `email_sends?select=id&user_id=eq.${user.id}&sent_at=gte.${today}T00:00:00Z&limit=${EMAIL_DAILY_LIMIT + 1}`)
  const sentToday = Array.isArray(day.data) ? day.data.length : 0
  return json({ ok: true, sends: Array.isArray(list.data) ? list.data : [], sent_today: sentToday, limit: EMAIL_DAILY_LIMIT })
}
