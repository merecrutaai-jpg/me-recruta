// POST /api/queue/:id/confirm — Fase 1, plano §5 (o servidor passa a
// registrar a confirmação; o registro em Candidaturas continua no navegador
// até a Fase 3, quando a extensão consumir esta mesma API).
// Body: { outcome: 'enviada' | 'pulada' | 'voce' | 'nao-enviada',
//         note?, mode?: 'manual' | 'extension',
//         failure_code?, failure_message? }
// Fase 3: a extensão confirma por aqui (mode 'extension'). 'nao-enviada'
// registra a falha com o motivo específico (failure_code/failure_message)
// em vez de criar um segundo registro: o item continua sendo um só, e o
// app e a extensão veem o mesmo status. Sem as tabelas, 503.
import { json, authUser, sbRest, tableMissing } from '../../../../lib/ai.js'

const MAP = { enviada: 'enviada', pulada: 'pulada', voce: 'voce', 'nao-enviada': 'nao-enviada' }

export async function onRequestPost({ request, params }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  const jobId = params?.id
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const status = MAP[body.outcome]
  if (!jobId || !status) return json({ error: 'outcome_invalido' }, 400)
  const mode = body.mode === 'extension' ? 'extension' : 'manual'
  const now = new Date().toISOString()
  const patch = { status, confirmed_at: now, confirmed_mode: mode }
  if (status === 'pulada') patch.skip_reason = String(body.note || 'Sem motivo informado.').slice(0, 300)
  if (status === 'nao-enviada') {
    patch.failure_code = String(body.failure_code || 'falha').slice(0, 50)
    patch.failure_message = String(body.failure_message || 'O envio falhou sem motivo informado pela plataforma.').slice(0, 500)
  }
  if (status === 'voce' && body.note) patch.skip_reason = String(body.note).slice(0, 300)
  const res = await sbRest(request, `queue_items?job_id=eq.${jobId}&user_id=eq.${user.id}&return=representation`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: patch,
  })
  if (tableMissing(res)) return json({ error: 'tabelas_nao_aplicadas' }, 503)
  if (!res.ok || !Array.isArray(res.data) || !res.data[0]) return json({ error: 'item_nao_encontrado' }, 404)
  return json({ ok: true, item: { job_id: jobId, status, confirmed_at: now, confirmed_mode: mode, skip_reason: patch.skip_reason || null, failure_code: patch.failure_code || null, failure_message: patch.failure_message || null } })
}
