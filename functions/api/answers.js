// POST /api/answers — sugere respostas para perguntas de candidatura (questionários das plataformas)
// a partir do currículo base (que já inclui o LinkedIn) e das Configurações. Toda sugestão precisa
// de uma evidência que exista nesses textos; sem evidência, a pergunta fica para a pessoa responder.
import { json, norm, clip, requireUser, runJson } from '../../lib/ai.js'

const bare = (s) => norm(s).replace(/[^a-z0-9#+]+/g, ' ').replace(/\s+/g, ' ').trim()
// Evidência vale se a maior parte das palavras dela aparece na fonte (permite cortes e reticências).
export function evidenceOk(evidence, source) {
  const ws = bare(evidence).split(' ').filter((w) => w.length >= 3)
  if (ws.length < 2) return false
  const src = ` ${bare(source)} `
  return ws.filter((w) => src.includes(` ${w} `) || src.includes(w)).length / ws.length >= 0.8
}

function prompt({ resume, facts, questions, job }) {
  const qs = questions.map((q) => `- id ${q.id}: "${q.label}"${q.options?.length ? ` (opções: ${q.options.join(' | ')})` : ''}${q.min ? ` (mínimo ${q.min} caracteres)` : ''}`).join('\n')
  return `Você ajuda uma pessoa a responder o questionário de uma candidatura. Responda em português, em primeira pessoa, de forma curta e profissional (1 a 3 frases), usando SOMENTE informações do CURRÍCULO e das PREFERÊNCIAS abaixo. Nunca invente experiência, ferramenta, tempo de experiência, cidade ou disponibilidade.
Para cada pergunta devolva: "resposta"; "evidencia" = trecho copiado do CURRÍCULO ou das PREFERÊNCIAS que sustenta a resposta; "confianca" = "alta" (a fonte responde diretamente), "parcial" (responde em parte) ou "nenhuma" (a fonte não responde; nesse caso deixe "resposta" vazia).
Se a pergunta tem opções, "resposta" deve ser exatamente uma das opções.

VAGA: ${clip(job, 300)}
PREFERÊNCIAS:
${facts}
CURRÍCULO:
"""${clip(resume, 9000)}"""

PERGUNTAS:
${qs}

Responda só JSON: {"respostas":[{"id":"","resposta":"","evidencia":"","confianca":"alta"}]}`
}

export function factsText(p) {
  const lines = []
  if (p?.city) lines.push(`Cidade onde moro: ${p.city}`)
  if (p?.workModes?.length) lines.push(`Modalidades que aceito: ${p.workModes.join(', ')}`)
  if (p?.salary) lines.push(`Pretensão salarial: ${p.salary}`)
  if (p?.availability) lines.push(`Disponibilidade: ${p.availability}`)
  return lines.join('\n') || '(nenhuma)'
}

// Números e nomes próprios da resposta (ferramentas, empresas, anos) precisam existir nas fontes.
const COMMON = new Set(['sim', 'nao', 'tenho', 'possuo', 'na', 'no', 'em', 'atualmente', 'ja', 'atuo', 'atuei', 'trabalho', 'trabalhei', 'experiencia', 'conhecimento', 'como', 'com', 'para', 'de', 'eu', 'minha', 'meu', 'desenvolvi', 'sou', 'estou', 'lidero', 'utilizo'])
export function unsupported(answer, sources) {
  const src = bare(sources)
  const nums = (answer.match(/\d+([.,]\d+)?/g) || []).filter((n) => !` ${src} `.includes(` ${bare(n)} `))
  const names = (answer.match(/\b[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\w.+#-]{1,}/g) || []).map((w) => bare(w)).filter((w) => w.length >= 2 && !COMMON.has(w) && !src.includes(w))
  return [...new Set([...nums, ...names])]
}

export function validate(questions, data, resume, facts) {
  const list = Array.isArray(data?.respostas) ? data.respostas : []
  return questions.map((q, i) => {
    const r = list.find((x) => String(x?.id) === String(q.id)) || list[i] || {}
    let resposta = clip(r.resposta, q.max || 500).trim()
    const evidencia = clip(r.evidencia, 400).trim()
    let confianca = ['alta', 'parcial'].includes(r.confianca) ? r.confianca : 'nenhuma'
    const fromResume = evidenceOk(evidencia, resume), fromFacts = evidenceOk(evidencia, facts)
    if (!resposta || !(fromResume || fromFacts)) { confianca = 'nenhuma'; resposta = '' }
    if (q.options?.length && resposta && !q.options.some((o) => norm(o) === norm(resposta))) { confianca = 'nenhuma'; resposta = '' }
    if (q.min && resposta && resposta.length < q.min) resposta = ''
    const alerta = resposta ? unsupported(resposta, `${resume}\n${facts}`) : []
    if (alerta.length && confianca === 'alta') confianca = 'parcial'
    return { id: q.id, label: q.label, resposta, evidencia: confianca === 'nenhuma' ? '' : evidencia, fonte: fromResume ? 'currículo' : fromFacts ? 'configurações' : '', confianca, alerta }
  })
}

export async function onRequestPost({ request, env }) {
  if (!env.AI) return json({ error: 'ia_nao_configurada' }, 503)
  if (!(await requireUser(request))) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const resume = String(body.resume || '')
  const questions = (Array.isArray(body.questions) ? body.questions : []).slice(0, 20).map((q) => ({
    id: String(q?.id || ''), label: clip(q?.label, 300), kind: q?.kind || 'texto', options: (q?.options || []).map((o) => clip(o, 120)), min: +q?.min || 0, max: +q?.max || 0,
  })).filter((q) => q.label)
  if (!resume.trim()) return json({ error: 'curriculo_vazio' }, 400)
  if (!questions.length) return json({ error: 'sem_perguntas' }, 400)
  const facts = factsText(body.prefs)
  try {
    const { model, data } = await runJson(env.AI, prompt({ resume, facts, questions, job: String(body.job || '') }), { maxTokens: 1500 })
    return json({ model, respostas: validate(questions, data, resume, facts) })
  } catch (e) {
    return json({ error: 'ia_falhou', message: String(e?.message || e).slice(0, 200) }, 502)
  }
}
