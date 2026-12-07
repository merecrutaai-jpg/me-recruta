// POST /api/queue/:id/confirm — Fase 1, plano §5 (o servidor passa a
// registrar a confirmação; o registro em Candidaturas continua no navegador
// até a Fase 3, quando a extensão consumir esta mesma API).
// Body: { outcome: 'enviada' | 'pulada' | 'voce', note? }
import { json, authUser, sbRest, tableMissing } from '../../../../lib/ai.js'

const MAP = { enviada: 'enviada', pulada: 'pulada', voce: 'voce' }

export async function onRequestPost({ request, params }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  const jobId = params?.id
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const status = MAP[body.outcome]
  if (!jobId || !status) return json({ error: 'outcome_invalido' }, 400)
  const now = new Date().toISOString()
  const patch = { status, confirmed_at: now, confirmed_mode: 'manual' }
  if (status === 'pulada') patch.skip_reason = String(body.note || 'Sem motivo informado.').slice(0, 300)
  const res = await sbRest(request, `queue_items?job_id=eq.${jobId}&user_id=eq.${user.id}&return=representation`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: patch,
  })
  if (tableMissing(res)) return json({ error: 'tabelas_nao_aplicadas' }, 503)
  if (!res.ok || !Array.isArray(res.data) || !res.data[0]) return json({ error: 'item_nao_encontrado' }, 404)
  return json({ ok: true, item: { job_id: jobId, status, confirmed_at: now, skip_reason: patch.skip_reason || null } })
}
