// POST /api/answers — sugere respostas para perguntas de candidatura (questionários das plataformas)
// a partir do currículo base (que já inclui o LinkedIn) e das Configurações. Toda sugestão precisa
// de uma evidência que exista nesses textos; sem evidência, a pergunta fica para a pessoa responder.
import { json, norm, clip, cleanText, requireUser, runJson } from '../../lib/ai.js'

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
    let resposta = cleanText(clip(r.resposta, q.max || 500))
    const evidencia = cleanText(clip(r.evidencia, 400))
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

// Experiências com datas do currículo base: [{start, end, text}] (meses desde o ano 0).
const MESES = { jan: 0, fev: 1, feb: 1, mar: 2, abr: 3, apr: 3, mai: 4, may: 4, jun: 5, jul: 6, ago: 7, aug: 7, set: 8, sep: 8, out: 9, oct: 9, nov: 10, dez: 11, dec: 11 }
const NOW = 2026 * 12 + 11
export function resumePeriods(resume) {
  // só a seção de experiência (formação também tem datas)
  const all = String(resume || '')
  const k = all.search(/\n\s*experi[eê]ncias?( profissional| profissionais)?\s*\n/i)
  const t = k >= 0 ? all.slice(k) : all
  const re = /\b(jan|fev|feb|mar|abr|apr|mai|may|jun|jul|ago|aug|set|sep|out|oct|nov|dez|dec)\w*\.?\s+(\d{4})\s*[–-]\s*(atual|presente|o momento|(jan|fev|feb|mar|abr|apr|mai|may|jun|jul|ago|aug|set|sep|out|oct|nov|dez|dec)\w*\.?\s+(\d{4}))/gi
  const hits = [...t.matchAll(re)]
  return hits.map((m, i) => {
    const start = +m[2] * 12 + MESES[m[1].toLowerCase()]
    const end = /^(atual|presente|o momento)$/i.test(m[3]) ? NOW : +m[5] * 12 + MESES[m[4].toLowerCase()]
    // texto da experiência: da linha do título (antes das datas) até as próximas datas
    const from = t.lastIndexOf('\n', t.lastIndexOf('\n', m.index - 1) - 1)
    const to = hits[i + 1] ? t.lastIndexOf('\n', t.lastIndexOf('\n', hits[i + 1].index - 1) - 1) : t.length
    return { start, end, text: t.slice(Math.max(0, from), Math.max(to, m.index)) }
  }).filter((p) => p.end >= p.start)
}
// Anos (arredondados para baixo) somando os períodos em que o termo aparece, sem contar sobreposição.
export function yearsWith(resume, term) {
  const k = bare(term)
  const months = new Set()
  for (const p of resumePeriods(resume)) if (bare(p.text).includes(k)) for (let m = p.start; m <= p.end; m++) months.add(m)
  return months.size ? Math.max(1, Math.round(months.size / 12)) : 0 // arredondado; menos de 6 meses conta 1
}
const EDU_Q = /(gradua|completa|forma[cç][aã]o|curso superior|bacharel|ensino superior)/i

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
  // Formação: "Completa em X, Y ou áreas afins?" → Sim se alguma área citada está na formação do currículo.
  const yes = pick(q, /^sim$|^yes$/i)
  if (yes && EDU_Q.test(label)) {
    const edu = bare(String(resume).slice(String(resume).search(/\n\s*(educa[cç][aã]o|forma[cç][aã]o)\s*\n/i)).split(/\n\s*experi[eê]ncia/i)[0])
    const areas = label.split(/,|\bou\b|\be\b|\?|:/).map((x) => bare(x.replace(/^.*\bem\b/i, ''))).filter((x) => x.split(' ').length >= 2 && x.length > 8)
    const hit = areas.find((a) => edu.includes(a))
    if (hit) return { resposta: yes, origem: 'regra', motivo: `“${hit}” está na sua formação` }
  }
  const missing = termsMissing(label, resume)
  // Anos com uma ferramenta que está no currículo: soma dos períodos das experiências que a citam.
  if (YEARS_Q.test(label) && !missing.length && !q.options?.length) {
    const terms = (String(label).match(/\p{L}[\p{L}\p{N}.+#-]*/gu) || []).filter((w, i) => i > 0 && (/^\p{Lu}/u.test(w) || /[.+#]/.test(w)) && !QWORDS.has(bare(w)))
    if (terms.length === 1 && yearsWith(resume, terms[0])) { const y = yearsWith(resume, terms[0]); return { resposta: String(y), origem: 'regra', motivo: `${terms[0]} aparece em experiências que somam ${y} ano(s) no currículo` } }
  }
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
    let resposta = cleanText(clip(r.resposta, q.max || 500))
    const evidencia = cleanText(clip(r.evidencia, 400))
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
  if (forAi.length && (env.AI || env.GEMINI_API_KEY)) {
    try {
      const { data } = await runJson(env, autoPrompt({ resume, facts, questions: forAi, job }), { maxTokens: 1800 })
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
  if (!env.AI && !env.GEMINI_API_KEY && !body.auto) return json({ error: 'ia_nao_configurada' }, 503)
  if (body.auto) return json({ auto: true, respostas: await autoAnswers(env, { resume, prefs: body.prefs || {}, questions, job: clip(body.job, 4000) }) })
  const facts = factsText(body.prefs)
  try {
    const { model, data } = await runJson(env, prompt({ resume, facts, questions, job: String(body.job || '') }), { maxTokens: 1500 })
    return json({ model, respostas: validate(questions, data, resume, facts) })
  } catch (e) {
    return json({ error: 'ia_falhou', message: String(e?.message || e).slice(0, 200) }, 502)
  }
}
