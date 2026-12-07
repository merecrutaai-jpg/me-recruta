// Currículo por vaga a partir do currículo base — sem IA e sem texto novo.
// Tudo o que vai para o PDF é texto do currículo base; a adaptação só (1) reordena listas de
// competências pondo primeiro as que a vaga cita e (2) adiciona "Destaques para esta vaga" com
// competências do próprio currículo.
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const HEAD = /^\s*(conhecimento t[eé]cnico|compet[eê]ncias|habilidades|educa[cç][aã]o|forma[cç][aã]o( acad[eê]mica)?|experi[eê]ncias?( profissional| profissionais)?|cursos( e certifica[cç][oõ]es)?|certifica[cç][oõ]es|idiomas?)\s*$/i
const KIND = (h) => (/conhecimento|compet|habilid/i.test(h) ? 'skills' : /educa|forma/i.test(h) ? 'edu' : /experi/i.test(h) ? 'exp' : /curso|certif/i.test(h) ? 'courses' : 'lang')

// Divide uma lista por vírgulas sem quebrar o que está entre parênteses: "AWS (ECS, ECR)".
export function splitList(text) {
  const out = []; let cur = '', depth = 0
  for (const ch of String(text)) {
    if (ch === '(') depth++
    if (ch === ')') depth = Math.max(0, depth - 1)
    if (ch === ',' && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim().replace(/\.$/, ''))
  return out
}

export function parseBase(resume) {
  const lines = String(resume || '').replace(/\r/g, '').split('\n')
  const doc = { header: [], summary: [], sections: [] }
  let cur = null
  for (const raw of lines) {
    const l = raw.trim()
    if (!l) continue
    if (HEAD.test(l)) { cur = { title: l, kind: KIND(l), lines: [] }; doc.sections.push(cur); continue }
    if (cur) cur.lines.push(l)
    else if (doc.header.length < 2) doc.header.push(l)
    else doc.summary.push(l)
  }
  // Textos quebrados em várias linhas (PDF) viram parágrafos.
  doc.summaryText = doc.summary.join(' ').replace(/\s+/g, ' ').trim()
  for (const s of doc.sections) if (s.kind === 'skills') s.items = splitList(s.lines.join(' ').replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')'))
  for (const s of doc.sections) if (s.kind === 'exp') s.entries = expEntries(s.lines)
  return doc
}

const DATE = /\b(19|20)\d{2}\b.*[–-]|[–-].*\b(19|20)\d{2}\b|\batual\b/i
function expEntries(lines) {
  const out = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i + 1] && DATE.test(lines[i + 1]) && !DATE.test(lines[i])) { out.push({ title: lines[i], dates: lines[i + 1], body: [] }); i++; continue }
    if (out.length) out[out.length - 1].body.push(lines[i])
  }
  for (const e of out) {
    // Junta linhas quebradas e separa a linha de competências.
    const text = e.body.join('\n')
    const m = text.match(/Compet[eê]ncias:\s*([\s\S]*)$/i)
    e.desc = (m ? text.slice(0, m.index) : text).split('\n').map((l) => l.trim()).filter(Boolean)
    e.skills = m ? splitList(m[1].replace(/\s+/g, ' ')) : []
  }
  return out
}

// Termos que a vaga usa e que existem no currículo (com apelidos comuns).
const ALIAS = { 'react.js': ['react'], 'node.js': ['node'], 'vue.js': ['vue'], llms: ['llm', 'llms', 'ia generativa', 'genai', 'large language'], 'inteligência artificial': ['ia', 'inteligencia artificial', 'ai'], 'aprendizado de máquina': ['machine learning', 'ml'], 'api rest': ['rest', 'apis rest', 'api rest'], 'ci/cd (azure pipelines)': ['ci/cd', 'ci cd', 'pipelines'], 'ui/ux design': ['ux', 'ui/ux', 'ui ux'], 'teste de software': ['testes', 'qa', 'testes automatizados'], typescript: ['ts', 'typescript'], aws: ['aws', 'amazon web services'] }
const cleanSkill = (s) => norm(s).replace(/\(.*?\)/g, '').replace(/[^a-z0-9#+./ ]/g, ' ').replace(/\s+/g, ' ').trim()
export function skillInJob(skill, jobText) {
  // Ponto final de frase não faz parte da palavra ("PostgreSQL." no fim da
  // frase é PostgreSQL); ponto dentro da palavra fica ("Node.js").
  const j = ` ${norm(jobText).replace(/[^a-z0-9#+./ ]/g, ' ').replace(/\.(?=\s|$)/g, '').replace(/\s+/g, ' ')} `
  const base = cleanSkill(skill)
  const names = [base, ...(ALIAS[norm(skill).replace(/\s+/g, ' ').trim()] || ALIAS[base] || [])]
  // Partes entre parênteses também contam ("AWS (ECS, Lambda)" bate com "Lambda").
  const inner = (String(skill).match(/\(([^)]*)\)/) || [])[1]
  if (inner) names.push(...inner.split(',').map((x) => cleanSkill(x)).filter((x) => x.length >= 2))
  return names.some((n) => n && n.length >= 2 && j.includes(` ${n} `))
}

const prioritize = (list, job) => [...list.filter((s) => skillInJob(s, job)), ...list.filter((s) => !skillInJob(s, job))]

export function tailor(resume, jobText) {
  const doc = parseBase(resume)
  const matched = new Set()
  for (const s of doc.sections) {
    if (s.kind === 'skills') { s.items = prioritize(s.items, jobText); s.items.filter((x) => skillInJob(x, jobText)).forEach((x) => matched.add(x)) }
    if (s.kind === 'exp') for (const e of s.entries) { e.skills = prioritize(e.skills, jobText); e.skills.filter((x) => skillInJob(x, jobText)).forEach((x) => matched.add(x)) }
  }
  // Destaques sem repetição: "AWS (ECS, ...)" e "AWS" viram um só "AWS".
  const seen = new Set()
  doc.highlights = [...matched].map((x) => x.replace(/\s*\(.*?\)\s*/g, ' ').trim()).filter((x) => { const k = norm(x); if (seen.has(k)) return false; seen.add(k); return true }).slice(0, 10)
  return doc
}
