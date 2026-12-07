// GET /api/usage — uso/cotas (Fase 2, plano §5; contagem real na Fase 1).
// Com as tabelas aplicadas, conta no servidor as candidaturas confirmadas
// hoje (queue_items com status enviada e confirmed_at de hoje) por
// plataforma — a extensão e o navegador passam a ver o mesmo uso.
// Sem as tabelas, source 'local': o uso continua calculado no navegador
// (src/Usage.jsx). Nenhum número de cota da Cloudflare é prometido aqui:
// só os limites diários por plataforma que a própria pessoa configurou.
import { json, authUser, sbRest, tableMissing } from '../../lib/ai.js'
import { AUTO_PLATFORMS } from '../../src/autoApply.js'

export async function onRequestGet({ request }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  const limits = Object.fromEntries(AUTO_PLATFORMS.map((p) => [p.id, { name: p.name, ready: p.ready, limit: p.limit }]))
  const today = new Date().toISOString().slice(0, 10)
  const res = await sbRest(request, `queue_items?select=jobs(platform),confirmed_at&user_id=eq.${user.id}&status=eq.enviada&confirmed_at=gte.${today}T00:00:00Z&limit=500`)
  if (tableMissing(res)) {
    return json({
      ok: true, source: 'local',
      note: 'O uso do dia é calculado no navegador a partir da fila e das candidaturas registradas; os limites efetivos são os configurados em Configurações.',
      limits,
    })
  }
  if (!res.ok) return json({ error: 'nao_li_o_uso' }, 502)
  const used = {}
  for (const row of Array.isArray(res.data) ? res.data : []) {
    const p = row.jobs?.platform || 'outra'
    used[p] = (used[p] || 0) + 1
  }
  return json({ ok: true, source: 'server', today, used, limits })
}
