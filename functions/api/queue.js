// GET /api/queue — Fase 1, plano §5. A fila única no servidor (a mesma
// que a extensão vai consumir na Fase 3). ?status= filtra por um dos estados
// únicos da Fase 2. Sem as tabelas, 503 tabelas_nao_aplicadas e o navegador
// usa a fila local.
import { json, authUser, sbRest, tableMissing } from '../../../lib/ai.js'

export async function onRequestGet({ request }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  const url = new URL(request.url)
  const status = url.searchParams.get('status') || ''
  const valid = ['fila', 'kit', 'aberta', 'enviada', 'nao-enviada', 'pulada', 'voce']
  const filter = valid.includes(status) ? `&status=eq.${status}` : ''
  const res = await sbRest(request, `queue_items?select=id,job_id,status,match_score,skip_reason,failure_code,failure_message,opened_at,confirmed_at,confirmed_mode,created_at,jobs(id,url,title,company,platform,description)&user_id=eq.${user.id}${filter}&order=created_at.desc&limit=200`)
  if (tableMissing(res)) return json({ error: 'tabelas_nao_aplicadas' }, 503)
  if (!res.ok) return json({ error: 'nao_li_a_fila' }, 502)
  const items = (Array.isArray(res.data) ? res.data : []).map((i) => ({
    id: i.job_id, queue_id: i.id, url: i.jobs?.url || null, title: i.jobs?.title || '', company: i.jobs?.company || '',
    platform: i.jobs?.platform || 'outra', status: i.status, match_score: i.match_score, skip_reason: i.skip_reason,
    failure: i.failure_message ? { code: i.failure_code || 'falha', message: i.failure_message } : undefined,
    opened_at: i.opened_at, confirmed_at: i.confirmed_at, confirmed_mode: i.confirmed_mode, created_at: i.created_at,
  }))
  return json({ ok: true, source: 'server', items })
}
