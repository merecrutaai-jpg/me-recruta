// POST /api/skills — analisa as competências do LinkedIn contra o currículo e a vaga de foco.
// IA gratuita: Cloudflare Workers AI (binding "AI" configurado no projeto Pages).
// Só para usuários logados no Me Recruta (token do Supabase), para não gastar a cota à toa.
const SUPABASE_URL = 'https://tlteiptioeesaegmibsq.supabase.co'
const SUPABASE_KEY = 'sb_publishable_l7RCv5JapW1o-E-6eeWw3w_3n8PIGtn'

// Modelos tentados em ordem (catálogo muda; se um sair, cai para o próximo).
const MODELS = [
  '@cf/qwen/qwen3.8-27b',
  '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
]

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const clip = (s, n) => String(s || '').slice(0, n)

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

function extractJson(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '')
  const start = t.indexOf('{'), end = t.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('sem JSON')
  return JSON.parse(t.slice(start, end + 1))
}

async function runModel(ai, prompt) {
  let lastErr
  for (const model of MODELS) {
    try {
      const out = await ai.run(model, {
        messages: [
          { role: 'system', content: 'Responda somente com JSON válido.' },
          { role: 'user', content: prompt },
        ],
        max_tokens: 4096,
        temperature: 0.2,
      })
      const text = typeof out === 'string' ? out : out?.response ?? out?.choices?.[0]?.message?.content ?? ''
      const data = typeof text === 'object' ? text : extractJson(text)
      return { model, data }
    } catch (e) { lastErr = e }
  }
  throw lastErr || new Error('nenhum modelo respondeu')
}

export async function onRequestPost({ request, env }) {
  if (!env.AI) return json({ error: 'ia_nao_configurada', message: 'Ative o Workers AI (binding "AI") no projeto Pages.' }, 503)

  const auth = request.headers.get('authorization') || ''
  if (!/^Bearer\s+\S+/.test(auth)) return json({ error: 'login_necessario' }, 401)
  const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, authorization: auth } })
  if (!who.ok) return json({ error: 'login_necessario' }, 401)

  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const linkedinSkills = (Array.isArray(body.linkedinSkills) ? body.linkedinSkills : []).map(String).slice(0, 120)
  const confirmed = (Array.isArray(body.confirmed) ? body.confirmed : []).map(String).slice(0, 200)
  const input = { resume: String(body.resume || ''), experience: String(body.experience || ''), focus: clip(body.focus, 120), linkedinSkills, confirmed, notes: String(body.notes || '') }
  if (!input.resume.trim()) return json({ error: 'curriculo_vazio' }, 400)
  if (!linkedinSkills.length) return json({ error: 'lista_vazia' }, 400)

  let result
  try { result = await runModel(env.AI, buildPrompt(input)) } catch (e) {
    return json({ error: 'ia_falhou', message: String(e?.message || e).slice(0, 200) }, 502)
  }

  // Validação: a IA não decide sozinha o que é fato.
  const onLinkedin = new Map(linkedinSkills.map((s) => [norm(s), s]))
  const evidence = norm(`${input.resume} ${confirmed.join(' ')}`)
  const item = (x) => ({ nome: clip(x?.nome ?? x?.name, 80).trim(), motivo: clip(x?.motivo ?? x?.reason, 160), cargos: Array.isArray(x?.cargos) ? x.cargos.map((c) => clip(c, 120)).slice(0, 6) : [] })
  const d = result.data || {}
  const remover = (d.remover || []).map(item).filter((x) => onLinkedin.has(norm(x.nome))).map((x) => ({ ...x, nome: onLinkedin.get(norm(x.nome)) }))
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
