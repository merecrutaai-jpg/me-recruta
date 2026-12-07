// POST /api/reconcile — compara o perfil de uma plataforma (texto lido pela extensão) com o currículo base.
// A IA só organiza o texto da plataforma em itens; tudo é conferido contra esse texto (nada inventado)
// e a comparação com o currículo é feita aqui, sem IA.
import { json, norm, clip, requireUser, runJson } from '../../lib/ai.js'

const ask = (what, shape, text) => `Liste em JSON ${what} do texto abaixo, copiando os textos EXATAMENTE como estão (sem traduzir nem inventar). Ignore navegação, anúncios e sugestões de outras pessoas.

"""${clip(text, 7000)}"""

Responda só JSON: ${shape}`
const PROMPTS = {
  experience: (t) => ask('as experiências profissionais (cargo, empresa sem "· Tempo integral", inicio e fim como escritos, atual=true se "o momento"/"atual", local)', '{"experiencias":[{"cargo":"","empresa":"","inicio":"","fim":"","atual":false,"local":""}]}', t),
  education: (t) => ask('as formações (curso com o grau, ex.: "Bacharelado, Computer Software Engineering"; instituicao; inicio; fim) e os idiomas (idioma, nivel)', '{"formacoes":[{"curso":"","instituicao":"","inicio":"","fim":""}],"idiomas":[{"idioma":"","nivel":""}]}', t),
  certifications: (t) => ask('as certificações e cursos (nome, instituicao, data)', '{"cursos":[{"nome":"","instituicao":"","data":""}]}', t),
}

// Descrição da experiência recortada do próprio texto da plataforma (sem IA): linhas entre o
// cabeçalho desta experiência e o cargo da próxima, sem as linhas de empresa, datas e local.
export function descriptionFrom(text, exps, idx) {
  const lines = String(text || '').split('\n').map((l) => l.trim())
  const find = (cargo, from = 0) => lines.findIndex((l, i) => i >= from && norm(l) === norm(cargo))
  const start = find(exps[idx].cargo)
  if (start < 0) return ''
  let end = lines.length
  for (let k = idx + 1; k < exps.length; k++) { const e = find(exps[k].cargo, start + 1); if (e > 0) { end = e; break } }
  const skip = (l) => !l || l.length < 25 || norm(l).includes(norm(exps[idx].empresa)) || /\b(19|20)\d{2}\b/.test(l) && /[-–]/.test(l) && l.length < 60
    || norm(l) === norm(exps[idx].local) || /e mais \d+ compet/i.test(l) || /^o momento$/i.test(l)
  return lines.slice(start + 1, end).filter((l) => !skip(l)).join('\n').slice(0, 2000)
}

// Leitura direta do padrão do LinkedIn (sem IA): "Cargo / Empresa · Tipo / jan. de 2020 - o momento · 2 anos / Local".
const M = '(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez|feb|apr|may|aug|sep|oct|dec)[a-z]*\\.?( de)? (19|20)\\d{2}'
const RANGE = new RegExp(`^(${M}|(19|20)\\d{2})\\s*[-–]\\s*(${M}|(19|20)\\d{2}|o momento|atual|present)`, 'i')
const LOCAL = /(brasil|brazil|remoto|remote|h[ií]brido|hybrid|no local|presencial|on-site|,)/i
const lines = (t) => String(t || '').split('\n').map((l) => l.trim()).filter(Boolean)
const splitRange = (l) => { const [a, b] = l.split(/·/)[0].split(/\s+[-–]\s+/); return { inicio: (a || '').trim(), fim: (b || '').trim(), atual: /momento|atual|present/i.test(b || '') } }
export function parseLinkedIn(sections) {
  const out = { experiencias: [], formacoes: [], cursos: [], idiomas: [] }
  const ex = lines(sections.experience)
  ex.forEach((l, i) => {
    if (!RANGE.test(l) || i < 2) return
    const hasDot = ex[i - 1].includes('·')
    const empresa = (hasDot ? ex[i - 1] : ex.slice(0, i).reverse().find((x) => x.includes('·')) || ex[i - 1]).split('·')[0].trim()
    const cargo = hasDot ? ex[i - 2] : ex[i - 1]
    const local = ex[i + 1] && ex[i + 1].length < 80 && LOCAL.test(ex[i + 1]) && !RANGE.test(ex[i + 1]) ? ex[i + 1] : ''
    out.experiencias.push({ cargo, empresa, local, ...splitRange(l) })
  })
  const ed = lines(sections.education)
  ed.forEach((l, i) => {
    if (!RANGE.test(l) || i < 2) return
    out.formacoes.push({ instituicao: ed[i - 2], curso: ed[i - 1], ...splitRange(l) })
  })
  const ce = lines([sections.certifications, sections.courses].join('\n'))
  ce.forEach((l, i) => {
    const m = l.match(/^(emitida em|emitido em|issued)\s+(.+)$/i)
    if (m && i >= 2) out.cursos.push({ nome: ce[i - 2], instituicao: ce[i - 1], data: m[2] })
  })
  const la = lines(sections.languages)
  la.forEach((l, i) => {
    if (i > 0 && /(n[ií]vel|fluente|nativo|b[aá]sico|intermedi|avan[cç]ad|proficiency|native|fluent)/i.test(l) && !/n[ií]vel|fluente|nativo|b[aá]sico|intermedi|avan[cç]ad|idiomas/i.test(la[i - 1])) out.idiomas.push({ idioma: la[i - 1], nivel: l })
  })
  return out
}

const MONTHS = { jan: '01', fev: '02', mar: '03', abr: '04', mai: '05', jun: '06', jul: '07', ago: '08', set: '09', out: '10', nov: '11', dez: '12', feb: '02', apr: '04', may: '05', aug: '08', sep: '09', oct: '10', dec: '12' }
// "out. de 2026" → "Out 2026"; "2020" → "2020"
export function prettyDate(s) {
  const t = norm(s)
  if (!t || /momento|atual|present/.test(t)) return ''
  const y = (t.match(/(19|20)\d{2}/) || [])[0] || ''
  const m = (t.match(/\b(jan|fev|feb|mar|abr|apr|mai|may|jun|jul|ago|aug|set|sep|out|oct|nov|dez|dec)/) || [])[1]
  return m ? `${m[0].toUpperCase()}${m.slice(1)} ${y}` : y
}
const bare = (s) => norm(s).replace(/[^a-z0-9#+]+/g, ' ').replace(/\s+/g, ' ').trim()
const has = (text, s) => !!s && !!bare(s) && bare(text).includes(bare(s))
// Nome "essencial" de empresa/curso para comparar ("Pluree · Tempo integral" → "pluree")
const core = (s) => norm(s).replace(/·.*$/, '').replace(/\b(s\.?a\.?|ltda|eireli|me|tempo integral|meio periodo)\b/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

// Só a seção do currículo que interessa ("Experiência profissional", "Educação"...), para não confundir
// a empresa "UTFPR" da experiência com a universidade da formação.
const HEADERS = { experiencia: /^\s*experi[eê]ncias?( profissional| profissionais)?\s*$/im, formacao: /^\s*(educa[cç][aã]o|forma[cç][aã]o( acad[eê]mica)?)\s*$/im, idioma: /^\s*idiomas?\s*$/im }
const ANY_HEADER = /^\s*(experi[eê]ncias?( profissional| profissionais)?|educa[cç][aã]o|forma[cç][aã]o( acad[eê]mica)?|cursos( e certifica[cç][oõ]es)?|certifica[cç][oõ]es|idiomas?|conhecimento t[eé]cnico|compet[eê]ncias|habilidades)\s*$/gim
export function section(resume, kind) {
  const re = HEADERS[kind]
  const m = re && re.exec(resume)
  if (!m) return resume
  const start = m.index + m[0].length
  ANY_HEADER.lastIndex = start
  const next = ANY_HEADER.exec(resume)
  return resume.slice(start, next ? next.index : undefined)
}
// Trecho perto de onde aparece um nome (para comparar cargo/datas daquele item).
function near(resume, name) {
  const r = norm(resume), i = r.indexOf(core(name))
  return i < 0 ? '' : r.slice(Math.max(0, i - 120), i + 260)
}

// Nome "parecido": a maioria das palavras significativas aparece no trecho do currículo.
const STOPW = new Set(['de', 'da', 'do', 'das', 'dos', 'em', 'e', 'a', 'o', 'para', 'com', 'lato', 'sensu', 'general', 'curso'])
function overlap(name, ctx) {
  const ws = bare(name).split(' ').filter((w) => w.length >= 3 && !STOPW.has(w))
  if (!ws.length) return true
  const c = bare(ctx)
  return ws.filter((w) => c.includes(w)).length / ws.length >= 0.6
}

export function compare(resume, platformText, data) {
  const out = []
  const seen = new Set()
  const push = (item) => { const k = `${item.kind}:${core(item.key)}`; if (seen.has(k)) return; seen.add(k); out.push({ ...item, id: k }) }

  for (const e of data?.experiencias || []) {
    const empresa = clip(e?.empresa, 100).replace(/\s*·.*$/, '').trim(), cargo = clip(e?.cargo, 160).trim()
    if (!empresa || !cargo || !has(platformText, empresa) || !has(platformText, cargo)) continue
    const inicio = prettyDate(e.inicio), fim = e.atual ? 'Atual' : prettyDate(e.fim)
    const local = has(platformText, e?.local) ? clip(e.local, 100) : ''
    const descricao = String(e?.descricao || '').split('\n').map((l) => l.trim()).filter((l) => l && has(platformText, l.slice(0, 50))).join('\n').slice(0, 2000)
    const item = { kind: 'experiencia', key: empresa, empresa, cargo, inicio, fim, local, descricao }
    const ctx = near(section(resume, 'experiencia'), empresa)
    if (!ctx) { push({ ...item, status: 'novo' }); continue }
    const diffs = []
    if (!ctx.includes(norm(cargo))) diffs.push('cargo')
    const y = (inicio.match(/\d{4}/) || [])[0]
    if (y && !ctx.includes(y)) diffs.push('datas')
    else if (inicio && !ctx.includes(norm(inicio).slice(0, 3))) diffs.push('datas')
    if (diffs.length) push({ ...item, status: 'diferente', diffs, resumeText: ctx.slice(110, 230) })
  }

  for (const f of data?.formacoes || []) {
    const inst = clip(f?.instituicao, 150).trim(), curso = clip(f?.curso, 200).trim()
    if (!inst || !curso || !has(platformText, inst) || !has(platformText, curso)) continue
    const inicio = prettyDate(f.inicio), fim = prettyDate(f.fim)
    const item = { kind: 'formacao', key: `${inst} ${curso}`, instituicao: inst, curso, inicio, fim }
    const ctx = near(section(resume, 'formacao'), inst)
    if (!ctx) { push({ ...item, status: 'novo' }); continue }
    const diffs = []
    if (!overlap(curso.split(',').slice(1).join(' ') || curso, ctx) && !overlap(curso, ctx)) diffs.push('curso')
    const y = (inicio.match(/\d{4}/) || [])[0]
    if (y && !ctx.includes(y)) diffs.push('datas')
    if (diffs.length) push({ ...item, status: 'diferente', diffs, resumeText: ctx.slice(110, 230) })
  }

  for (const c of data?.cursos || []) {
    const nome = clip(c?.nome, 200).trim()
    if (!nome || !has(platformText, nome) || has(resume, nome)) continue
    push({ kind: 'curso', key: nome, nome, instituicao: has(platformText, c?.instituicao) ? clip(c.instituicao, 120) : '', data: prettyDate(c?.data), status: 'novo' })
  }

  for (const l of data?.idiomas || []) {
    const idioma = clip(l?.idioma, 40).trim()
    if (!idioma || !has(platformText, idioma)) continue
    const nivel = has(platformText, l?.nivel) ? clip(l.nivel, 60) : ''
    const ctx = near(section(resume, 'idioma'), idioma)
    if (!ctx) push({ kind: 'idioma', key: idioma, idioma, nivel, status: 'novo' })
    else if (nivel && !bare(ctx).includes(bare(nivel).replace(/^nivel /, '').slice(0, 12))) push({ kind: 'idioma', key: idioma, idioma, nivel, status: 'diferente', diffs: ['nível'], resumeText: ctx.slice(110, 200) })
  }
  return out
}

export async function onRequestPost({ request, env }) {
  if (!env.AI && !env.GEMINI_API_KEY) return json({ error: 'ia_nao_configurada' }, 503)
  if (!(await requireUser(request))) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const resume = String(body.resume || '')
  const sections = Object.fromEntries(['experience', 'education', 'certifications', 'courses', 'languages'].map((k) => [k, String(body.sections?.[k] || '')]))
  const platformText = Object.values(sections).join('\n')
  if (!platformText.trim()) return json({ error: 'perfil_vazio' }, 400)
  const certText = [sections.certifications, sections.courses].filter(Boolean).join('\n\n')
  const eduText = [sections.education, sections.languages].filter(Boolean).join('\n\n')
  // LinkedIn: leitura direta; a IA só entra para a seção que não seguir o padrão.
  const li = body.platform === 'linkedin' ? parseLinkedIn(sections) : null
  const need = {
    experience: !(li && li.experiencias.length) && sections.experience.trim(),
    education: !(li && (li.formacoes.length || li.idiomas.length)) && [sections.education, sections.languages].join('').trim(),
    certifications: !(li && li.cursos.length) && [sections.certifications, sections.courses].join('').trim(),
  }
  try {
    const jobs = [
      need.experience ? runJson(env, PROMPTS.experience(sections.experience), { maxTokens: 1500, perModelMs: 45000, totalMs: 80000 }) : null,
      need.education ? runJson(env, PROMPTS.education(eduText), { maxTokens: 1200, perModelMs: 45000, totalMs: 80000 }) : null,
      need.certifications ? runJson(env, PROMPTS.certifications(certText), { maxTokens: 1500, perModelMs: 45000, totalMs: 80000 }) : null,
    ]
    const outs = await Promise.allSettled(jobs.map((j) => j || Promise.resolve(null)))
    if (!li && !outs.some((o) => o.status === 'fulfilled' && o.value)) throw outs.find((o) => o.status === 'rejected')?.reason || new Error('sem resposta')
    const val = (i) => (outs[i].status === 'fulfilled' && outs[i].value?.data) || {}
    const exps = (need.experience ? val(0).experiencias || [] : li.experiencias).filter((e) => e?.cargo && e?.empresa)
    exps.forEach((e, i) => { e.descricao = descriptionFrom(sections.experience, exps, i) })
    const data = {
      experiencias: exps,
      formacoes: need.education ? val(1).formacoes || [] : li.formacoes,
      idiomas: need.education ? val(1).idiomas || [] : li.idiomas,
      cursos: need.certifications ? val(2).cursos || [] : li.cursos,
    }
    const partial = outs.map((o, i) => (o.status === 'rejected' ? ['experiências', 'formação e idiomas', 'cursos e certificações'][i] : null)).filter(Boolean)
    const model = outs.find((o) => o.status === 'fulfilled' && o.value)?.value.model || (li ? 'leitura direta do LinkedIn' : '')
    const reasons = outs.map((o) => (o.status === 'rejected' ? String(o.reason?.message || o.reason).slice(0, 300) : null))
    return json({ model, items: compare(resume, platformText, data), partial, reasons })
  } catch (e) {
    return json({ error: 'ia_falhou', message: String(e?.message || e).slice(0, 200) }, 502)
  }
}
