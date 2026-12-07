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

// ---- Modo automático: a fila envia sozinha, então toda pergunta precisa de resposta verdadeira ----
const YEARS_Q = /\b(anos?|tempo|years?)\b/i
const SALARY_Q = /(pretens[aã]o|sal[aá]ri|remunera|expectativa|salary|compensation)/i
const ID_DOC_Q = /\b(cpf|rg|cnh|passaporte|pis|ctps|documento de identidade)\b/i
const DEMO = /(g[eê]nero|sexo\b|ra[cç]a|\bcor\b|etnia|defici[eê]ncia|\bpcd\b|orienta[cç][aã]o sexual|religi|data de nascimento|estado civil|identidade de g)/i
const PREFER_NOT = /prefiro n[aã]o|n[aã]o (desejo|quero) (informar|declarar|responder)|prefer not|n[aã]o informar/i
const QWORDS = new Set(['ha', 'voce', 'possui', 'qual', 'quais', 'quantos', 'quanto', 'anos', 'tempo', 'experiencia', 'trabalho', 'framework', 'curso', 'sim', 'nao', 'tem', 'pelo', 'menos', 'completou', 'completa', 'esta', 'informe', 'descreva', 'conte', 'utilizando', 'usa', 'ja', 'em', 'no', 'na', 'de', 'do', 'da', 'com', 'e', 'ou', 'como', 'cargo', 'area', 'areas', 'afins', 'nivel', 'linguagem', 'desenvolvedor', 'analista', 'arquiteto', 'engenharia', 'ciencia', 'computacao', 'sistemas', 'informacao', 'software'])
// Ferramentas/títulos citados na pergunta que não aparecem em nenhum lugar do currículo.
export function termsMissing(label, resume) {
  const src = bare(resume)
  const words = String(label).match(/\p{L}[\p{L}\p{N}.+#-]*/gu) || []
  const cand = words.filter((w, i) => i > 0 && (/^\p{Lu}/u.test(w) || /[.+#]/.test(w)) && !QWORDS.has(bare(w)) && bare(w).length >= 2)
  const miss = [...new Set(cand.filter((w) => !src.includes(bare(w))))]
  // Pergunta com alternativas ("X, Y ou áreas afins"): só conta como ausente se nenhuma aparece.
  return miss.length === new Set(cand).size ? miss : []
}
const pick = (q, re) => (q.options || []).find((o) => re.test(o))
const salaryRange = (t) => { const m = String(t || '').match(/R\$\s*([\d.]+)(?:,\d+)?\s*(?:[–-]|a|at[ée])\s*R?\$?\s*([\d.]+)/i); if (!m) return null; const a = +m[1].replace(/\./g, ''), b = +m[2].replace(/\./g, ''); return a && b ? { min: Math.min(a, b), max: Math.max(a, b) } : null }

// Regras fixas (sem IA). Devolve {resposta, origem, motivo} ou null para a IA responder.
export function ruleAnswer(q, { resume, prefs, job }) {
  const label = q.label || ''
  if (ID_DOC_Q.test(label)) return { resposta: '', origem: 'regra', motivo: 'documento pessoal: o Me Recruta nunca preenche' }
  if (DEMO.test(label)) { const o = pick(q, PREFER_NOT); return o ? { resposta: o, origem: 'regra', motivo: 'dado pessoal: escolhida a opção de não informar' } : { resposta: '', origem: 'regra', motivo: 'dado pessoal sem opção "prefiro não informar"' } }
  if (SALARY_Q.test(label)) {
    // Faixa da pessoa: mínimo que aceita e pretensão ideal (Configurações). Com faixa anunciada na
    // vaga, responde o topo da faixa da vaga dentro da faixa da pessoa; sem faixa, o meio da faixa dela.
    const num = (v) => +String(v || '').replace(/\D/g, '') || 0
    const lo = num(prefs?.salMin), hi = num(prefs?.salMax) || lo
    const numeric = q.kind === 'numero'
    const fmt = (v) => (numeric ? String(v) : `R$ ${v.toLocaleString('pt-BR')}`)
    const range = salaryRange(job, true)
    if (lo && range) { const v = range.min > (hi || 0) && hi ? range.min : Math.min(Math.max(range.max, lo), hi || range.max); return { resposta: fmt(v), origem: 'regra', motivo: `faixa da vaga R$ ${range.min.toLocaleString('pt-BR')}–${range.max.toLocaleString('pt-BR')} dentro da sua faixa (Configurações)` } }
    if (lo) { if (!numeric && !q.options?.length) { const txt = hi > lo ? `Entre R$ ${lo.toLocaleString('pt-BR')} e R$ ${hi.toLocaleString('pt-BR')}` : fmt(lo); return { resposta: q.max && txt.length > q.max ? (hi > lo ? `${lo.toLocaleString('pt-BR')} a ${hi.toLocaleString('pt-BR')}` : String(lo)).slice(0, q.max) : txt, origem: 'regra', motivo: 'sua faixa salarial (Configurações)' } } if (numeric) { const v = Math.round((lo + hi) / 2 / 100) * 100; return { resposta: String(v), origem: 'regra', motivo: 'meio da sua faixa salarial (Configurações)' } } }
    const mid = range ? Math.round((range.min + range.max) / 2 / 100) * 100 : 0
    if (numeric) return mid ? { resposta: String(mid), origem: 'regra', motivo: 'meio da faixa anunciada na vaga (sem pretensão nas Configurações)' } : { resposta: '', origem: 'regra', motivo: 'campo numérico de salário sem pretensão nas Configurações' }
    if (q.options?.length) return null
    return { resposta: prefs?.salaryText || 'A combinar', origem: 'regra', motivo: 'pretensão “a combinar” (Configurações)' }
  }
  const missing = termsMissing(label, resume)
  if (missing.length) {
    if (YEARS_Q.test(label)) { const o = q.options?.length ? pick(q, /^(0|nenhum|menos de 1|n[aã]o|sem experi)/i) : '0'; if (o) return { resposta: o, origem: 'regra', motivo: `${missing.join(', ')} não aparece no seu currículo` } }
    const no = pick(q, /^n[aã]o$|^no$/i)
    if (no) return { resposta: no, origem: 'regra', motivo: `${missing.join(', ')} não aparece no seu currículo` }
  }
  return null
}

function autoPrompt({ resume, facts, questions, job }) {
  const qs = questions.map((q) => `- id ${q.id}: "${q.label}"${q.options?.length ? ` (opções: ${q.options.join(' | ')})` : ''}${q.kind === 'numero' ? ' (só número)' : ''}${q.max ? ` (máximo ${q.max} caracteres)` : ''}`).join('\n')
  return `Você preenche o questionário de uma candidatura em nome da pessoa, que será enviado sem revisão. Responda em português, primeira pessoa, curto e profissional, usando SOMENTE o CURRÍCULO e as PREFERÊNCIAS. Nunca invente experiência, ferramenta, curso ou certificação.
- Perguntas de "quantos anos/tempo de experiência": calcule pelas datas das experiências do currículo (hoje é dezembro de 2026), arredonde para baixo e responda só o número inteiro (ou a opção correspondente). Se a ferramenta não aparece no currículo, responda 0.
- Perguntas de sim/não: "Sim" só se o currículo mostrar; senão "Não".
- Perguntas abertas (sobre você, motivação, projetos): 2 a 4 frases com fatos do currículo.
- "evidencia" = trecho copiado do CURRÍCULO ou das PREFERÊNCIAS que sustenta a resposta (para "0"/"Não" por ausência, escreva "ausente").
- Se a pergunta tem opções, "resposta" deve ser exatamente uma delas.

VAGA: ${clip(job, 1500)}
PREFERÊNCIAS:
${facts}
CURRÍCULO:
<<<${clip(resume, 9000)}>>>

PERGUNTAS:
${qs}

Responda só JSON: {"respostas":[{"id":"","resposta":"","evidencia":""}]}`
}

export function validateAuto(questions, data, resume, facts) {
  const list = Array.isArray(data?.respostas) ? data.respostas : []
  return questions.map((q, i) => {
    const r = list.find((x) => String(x?.id) === String(q.id)) || list[i] || {}
    let resposta = clip(r.resposta, q.max || 500).trim()
    const evidencia = clip(r.evidencia, 400).trim()
    const firstYear = Math.min(...(String(resume).match(/\b(19|20)\d{2}\b/g) || ['2026']).map(Number))
    const years = YEARS_Q.test(q.label) && /^\d{1,2}$/.test(resposta) && +resposta <= Math.max(0, 2026 - firstYear)
    const absent = /^ausente$/i.test(evidencia) && (/^0$/.test(resposta) || /^n[aã]o$/i.test(resposta))
    const ok = years || absent || evidenceOk(evidencia, resume) || evidenceOk(evidencia, facts)
    if (!ok) resposta = ''
    if (q.options?.length && resposta) { const o = q.options.find((x) => norm(x) === norm(resposta)); resposta = o || '' }
    if (q.kind === 'numero' && resposta && !/^\d+([.,]\d+)?$/.test(resposta)) resposta = ''
    if (q.min && resposta.length < q.min) resposta = ''
    // Nada de nome/número que não esteja nas fontes (exceto anos calculados).
    if (resposta && !years && !absent && unsupported(resposta, `${resume}\n${facts}`).length) resposta = ''
    return { id: q.id, label: q.label, resposta, evidencia, origem: 'ia', motivo: resposta ? (years ? 'anos calculados pelas datas do currículo' : 'tirado do currículo') : 'a IA não achou resposta verdadeira no currículo' }
  })
}

export async function autoAnswers(env, { resume, prefs, questions, job }) {
  const facts = factsText(prefs)
  const out = {}, forAi = []
  for (const q of questions) { const r = ruleAnswer(q, { resume, prefs, job }); if (r) out[q.id] = { id: q.id, label: q.label, ...r }; else forAi.push(q) }
  if (forAi.length && env.AI) {
    try {
      const { data } = await runJson(env.AI, autoPrompt({ resume, facts, questions: forAi, job }), { maxTokens: 1800 })
      for (const a of validateAuto(forAi, data, resume, facts)) out[a.id] = a
    } catch (e) { for (const q of forAi) out[q.id] = { id: q.id, label: q.label, resposta: '', origem: 'ia', motivo: `a IA não respondeu (${String(e?.message || e).slice(0, 80)})` } }
  }
  return questions.map((q) => out[q.id] || { id: q.id, label: q.label, resposta: '', origem: 'ia', motivo: 'sem resposta' })
}

export async function onRequestPost({ request, env }) {
  if (!(await requireUser(request))) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const resume = String(body.resume || '')
  const questions = (Array.isArray(body.questions) ? body.questions : []).slice(0, 20).map((q) => ({
    id: String(q?.id || ''), label: clip(q?.label, 300), kind: q?.kind || 'texto', options: (q?.options || []).map((o) => clip(o, 120)), min: +q?.min || 0, max: +q?.max || 0,
  })).filter((q) => q.label)
  if (!resume.trim()) return json({ error: 'curriculo_vazio' }, 400)
  if (!questions.length) return json({ error: 'sem_perguntas' }, 400)
  if (!env.AI && !body.auto) return json({ error: 'ia_nao_configurada' }, 503)
  if (body.auto) return json({ auto: true, respostas: await autoAnswers(env, { resume, prefs: body.prefs || {}, questions, job: clip(body.job, 4000) }) })
  const facts = factsText(body.prefs)
  try {
    const { model, data } = await runJson(env.AI, prompt({ resume, facts, questions, job: String(body.job || '') }), { maxTokens: 1500 })
    return json({ model, respostas: validate(questions, data, resume, facts) })
  } catch (e) {
    return json({ error: 'ia_falhou', message: String(e?.message || e).slice(0, 200) }, 502)
  }
}
