import { json, norm, clip, withTimeout, requireUser, runJson, MODELS } from '../../lib/ai.js'
// POST /api/skills — analisa as competências do LinkedIn contra o currículo e a vaga de foco.
// IA gratuita: Cloudflare Workers AI (binding "AI" configurado no projeto Pages).
// Só para usuários logados no Me Recruta (token do Supabase), para não gastar a cota à toa.
function buildPrompt({ resume, experience, focus, linkedinSkills, confirmed, notes }) {
  return `Você é especialista em recrutamento no Brasil e em perfis do LinkedIn.
Tarefa: decidir quais competências esta pessoa deve manter, remover e adicionar no LinkedIn para ficar coerente com a VAGA DE FOCO, considerando cargos atuais (peso maior) e antigos (peso menor, mas contam se ainda relevantes).

REGRAS OBRIGATÓRIAS
- "remover" e "manter" só podem conter nomes EXATOS da LISTA DO LINKEDIN.
- "adicionar" só pode conter competências que aparecem no CURRÍCULO ou nas HABILIDADES CONFIRMADAS. Nunca invente.
- Se achar que algo ajudaria mas não está no currículo, coloque em "confirmar" (a pessoa decide).
- O LinkedIn aceita no máximo 100 competências: (total atual - remover + adicionar) <= 100.
- Remova duplicadas (ex.: "CRM" e "Gestão de relacionamento com o cliente (CRM)": mantenha uma), itens genéricos ou sem relação com a vaga de foco e com a trajetória.
- "destaque": as 3 a 5 competências mais fortes para a vaga de foco (nomes que ficarão na lista final).
- "cargos": para cada competência adicionada, os cargos do histórico onde ela foi usada (texto curto, como aparece na experiência).
- Motivos curtos (até 15 palavras), em português.
${notes ? `\nOBSERVAÇÕES DA PESSOA (siga, sem violar as regras acima):\n${clip(notes, 1500)}\n` : ''}
VAGA DE FOCO: ${focus || '(não informada; use a trajetória mais recente)'}

CURRÍCULO:
"""${clip(resume, 9000)}"""

EXPERIÊNCIAS NO LINKEDIN:
"""${clip(experience, 5000)}"""

HABILIDADES CONFIRMADAS PELA PESSOA: ${confirmed.join(', ') || '(nenhuma)'}

LISTA DO LINKEDIN (${linkedinSkills.length}): ${linkedinSkills.join(' | ')}

Responda APENAS com JSON válido, sem texto antes ou depois:
{"manter":[{"nome":"","motivo":""}],"remover":[{"nome":"","motivo":""}],"adicionar":[{"nome":"","motivo":"","cargos":[""]}],"confirmar":[{"nome":"","motivo":""}],"destaque":[""],"resumo":""}`
}

export async function onRequestPost({ request, env }) {
  if (!env.AI && !env.GEMINI_API_KEY) return json({ error: 'ia_nao_configurada', message: 'Ative o Workers AI (binding "AI") ou cadastre a chave do Gemini (secret GEMINI_API_KEY) no projeto Pages.' }, 503)

  if (!(await requireUser(request))) return json({ error: 'login_necessario' }, 401)

  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }

  // Diagnóstico: mede quais modelos respondem e em quanto tempo (prompt mínimo).
  // O ping é só do Workers AI (usa env.AI.run); sem o binding, informa isso.
  if (body.ping) {
    if (!env.AI) return json({ ping: MODELS.map((model) => ({ model, ok: false, error: 'Workers AI não configurado' })) })
    const res = await Promise.all(MODELS.map(async (model) => {
      const t = Date.now()
      try {
        const out = await withTimeout(env.AI.run(model, { messages: [{ role: 'user', content: 'Responda apenas: ok' }], max_tokens: 20 }), 25000)
        const text = typeof out === 'string' ? out : out?.response ?? out?.choices?.[0]?.message?.content ?? JSON.stringify(out).slice(0, 60)
        return { model, ok: true, ms: Date.now() - t, text: String(text).slice(0, 40) }
      } catch (e) { return { model, ok: false, ms: Date.now() - t, error: String(e?.message || e).slice(0, 120) } }
    }))
    return json({ ping: res })
  }
  const linkedinSkills = (Array.isArray(body.linkedinSkills) ? body.linkedinSkills : []).map(String).slice(0, 120)
  const confirmed = (Array.isArray(body.confirmed) ? body.confirmed : []).map(String).slice(0, 200)
  const input = { resume: String(body.resume || ''), experience: String(body.experience || ''), focus: clip(body.focus, 120), linkedinSkills, confirmed, notes: String(body.notes || '') }
  if (!input.resume.trim()) return json({ error: 'curriculo_vazio' }, 400)
  if (!linkedinSkills.length) return json({ error: 'lista_vazia' }, 400)

  let result
  try { result = await runJson(env, buildPrompt(input)) } catch (e) {
    return json({ error: 'ia_falhou', message: String(e?.message || e).slice(0, 200) }, 502)
  }

  // Validação: a IA não decide sozinha o que é fato.
  const onLinkedin = new Map(linkedinSkills.map((s) => [norm(s), s]))
  const evidence = norm(`${input.resume} ${confirmed.join(' ')}`)
  const item = (x) => ({ nome: clip(x?.nome ?? x?.name, 80).trim(), motivo: clip(x?.motivo ?? x?.reason, 160), cargos: Array.isArray(x?.cargos) ? x.cargos.map((c) => clip(c, 120)).slice(0, 6) : [] })
  const d = result.data || {}
  let remover = (d.remover || []).map(item).filter((x) => onLinkedin.has(norm(x.nome))).map((x) => ({ ...x, nome: onLinkedin.get(norm(x.nome)) }))
  // Duplicadas: se a IA mandou remover TODAS as variações (ex.: "CRM" e "Gestão de ... (CRM)"), mantém uma.
  const core = (n) => { const p = norm(n).match(/\(([^)]+)\)/); return p ? p[1].trim() : norm(n) }
  const groups = new Map()
  for (const sk of linkedinSkills) { const c = core(sk); groups.set(c, [...(groups.get(c) || []), sk]) }
  for (const [, members] of groups) {
    if (members.length < 2) continue
    const allRemoved = members.every((m) => remover.some((x) => norm(x.nome) === norm(m)))
    if (allRemoved) { const keep = members[0]; const i = remover.findIndex((x) => norm(x.nome) === norm(keep)); if (i >= 0) remover.splice(i, 1) }
  }
  const removed = new Set(remover.map((x) => norm(x.nome)))
  const manter = linkedinSkills.filter((s) => !removed.has(norm(s))).map((nome) => {
    const m = (d.manter || []).map(item).find((x) => norm(x.nome) === norm(nome))
    return { nome, motivo: m?.motivo || '' }
  })
  const adicionar = [], confirmar = (d.confirmar || []).map(item).filter((x) => x.nome)
  for (const x of (d.adicionar || []).map(item)) {
    if (!x.nome || onLinkedin.has(norm(x.nome))) continue
    if (evidence.includes(norm(x.nome))) adicionar.push(x)
    else confirmar.push({ ...x, motivo: `Não encontrei no currículo. ${x.motivo}`.trim() })
  }
  const vagas = 100 - (linkedinSkills.length - remover.length)
  const destaque = (d.destaque || []).map((s) => clip(s, 80)).filter(Boolean).slice(0, 5)
  return json({ model: result.model, resumo: clip(d.resumo, 400), manter, remover, adicionar, confirmar, destaque, vagas })
}
