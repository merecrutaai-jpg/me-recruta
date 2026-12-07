// GET /api/usage — uso/cotas (Fase 2, plano §5).
// Devolve os limites diários padrão por plataforma. O uso do dia é calculado
// no navegador (src/Usage.jsx) a partir da fila e das candidaturas
// registradas: o servidor ainda não tem tabelas de fila (Fase 1), então não
// há contagem no servidor para devolver — e nenhum número de cota da
// Cloudflare é prometido aqui. Os limites efetivos são os que a pessoa
// configurou em Configurações.
import { json, requireUser } from '../../lib/ai.js'
import { AUTO_PLATFORMS } from '../../src/autoApply.js'

export async function onRequestGet({ request }) {
  if (!(await requireUser(request))) return json({ error: 'login_necessario' }, 401)
  return json({
    ok: true,
    source: 'local',
    note: 'O uso do dia é calculado no navegador a partir da fila e das candidaturas registradas; os limites efetivos são os configurados em Configurações.',
    limits: Object.fromEntries(AUTO_PLATFORMS.map((p) => [p.id, { name: p.name, ready: p.ready, limit: p.limit }])),
  })
}
