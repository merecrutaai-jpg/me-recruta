// POST /api/reconcile — compara o perfil de uma plataforma (texto lido pela extensão) com o currículo base.
// A IA só organiza o texto da plataforma em itens; tudo é conferido contra esse texto (nada inventado)
// e a comparação com o currículo é feita aqui, sem IA.
import { json, norm, clip, requireUser, runJson } from '../../lib/ai.js'

function prompt(sections) {
  const part = (k, label) => sections[k] ? `### ${label}\n${clip(sections[k], 6000)}\n` : ''
  return `Organize em JSON o perfil profissional abaixo, copiando os textos EXATAMENTE como estão (sem traduzir, resumir ou inventar).
- "experiencias": cargo, empresa, inicio e fim como escritos (ex.: "out. de 2026", "jan. de 2020"), atual (true se "o momento"/"atual"), local, descricao (texto da experiência, se houver; inclua a linha de competências).
- "formacoes": curso (com o grau, ex.: "Bacharelado, Computer Software Engineering"), instituicao, inicio, fim.
- "cursos": certificações e cursos: nome, instituicao, data.
- "idiomas": idioma, nivel.
Ignore textos de navegação, anúncios e sugestões de outras pessoas.

${part('experience', 'EXPERIÊNCIA')}${part('education', 'FORMAÇÃO')}${part('certifications', 'LICENÇAS E CERTIFICADOS')}${part('courses', 'CURSOS')}${part('languages', 'IDIOMAS')}
Responda só JSON: {"experiencias":[{"cargo":"","empresa":"","inicio":"","fim":"","atual":false,"local":"","descricao":""}],"formacoes":[{"curso":"","instituicao":"","inicio":"","fim":""}],"cursos":[{"nome":"","instituicao":"","data":""}],"idiomas":[{"idioma":"","nivel":""}]}`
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
const has = (text, s) => !!s && norm(text).includes(norm(s))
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
    const cursoCore = core(curso.split(',').pop()) // "Bacharelado, Computer Software Engineering" → "computer software engineering"
    const ctx = near(section(resume, 'formacao'), inst)
    if (!ctx) { push({ ...item, status: 'novo' }); continue }
    const diffs = []
    if (!ctx.includes(cursoCore)) diffs.push('curso')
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
    else if (nivel && !ctx.includes(norm(nivel).slice(0, 12))) push({ kind: 'idioma', key: idioma, idioma, nivel, status: 'diferente', diffs: ['nível'], resumeText: ctx.slice(110, 200) })
  }
  return out
}

export async function onRequestPost({ request, env }) {
  if (!env.AI) return json({ error: 'ia_nao_configurada' }, 503)
  if (!(await requireUser(request))) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const resume = String(body.resume || '')
  const sections = Object.fromEntries(['experience', 'education', 'certifications', 'courses', 'languages'].map((k) => [k, String(body.sections?.[k] || '')]))
  const platformText = Object.values(sections).join('\n')
  if (!platformText.trim()) return json({ error: 'perfil_vazio' }, 400)
  try {
    const { model, data } = await runJson(env.AI, prompt(sections), { maxTokens: 4000, perModelMs: 60000, totalMs: 90000 })
    return json({ model, items: compare(resume, platformText, data) })
  } catch (e) {
    return json({ error: 'ia_falhou', message: String(e?.message || e).slice(0, 200) }, 502)
  }
}
