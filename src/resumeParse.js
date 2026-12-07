// Extrai dados do texto do currículo para pré-preencher as Configurações.
// Só copia o que está escrito no currículo; não deduz nem inventa.
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')
const TITLE_WORDS = /\b(analista|assistente|auxiliar|atendente|coordenador[a]?|gerente|supervisor[a]?|desenvolvedor[a]?|programador[a]?|engenheir[oa]|t[ée]cnic[oa]|consultor[a]?|vendedor[a]?|representante|especialista|designer|operador[a]?|recepcionista|secret[áa]ri[oa]|estagi[áa]ri[oa]|jovem aprendiz|sdr|bdr|executiv[oa] de contas|customer success|suporte|administrativ[oa]|contador[a]?|professor[a]?|enfermeir[oa]|motorista|cozinheir[oa]|promotor[a]?|caixa|estoquista|comprador[a]?|l[íi]der|diretor[a]?|product manager|scrum master|marketing|financeir[oa]|rh|recursos humanos)\b/i
const HEADERS = /^(resumo|perfil|objetivo|sobre( mim)?|experi[êe]ncias?( profissionais?)?|hist[óo]rico profissional|forma[çc][ãa]o( acad[êe]mica)?|educa[çc][ãa]o|escolaridade|cursos?( complementares)?|certifica[çc][õo]es|idiomas|habilidades|compet[êe]ncias|conhecimentos?( t[ée]cnicos?)?|skills|stack|tecnologias|ferramentas|qualifica[çc][õo]es|informa[çc][õo]es adicionais|contato|dados pessoais|refer[êe]ncias)\s*:?$/i
const SKILL_HEADERS = /^(habilidades|compet[êe]ncias|conhecimentos?( t[ée]cnicos?)?|skills|qualifica[çc][õo]es|stack|tecnologias|ferramentas)\s*:?$/i
export const isHeader = (s) => HEADERS.test(String(s || '').trim())

// Divide uma linha de competências sem quebrar o que está entre parênteses:
// "AWS (ECS, ECR, ALB, S3)" é UMA competência, não quatro ("(ECS", "ECR"...).
// Separadores fora de parênteses: vírgula, ponto e vírgula, •, ·, | e " - ".
function splitSkillsLine(line) {
  const out = []
  let cur = '', depth = 0
  const flush = () => { const v = cur.trim().replace(/^[-–*▪●]\s*/, ''); if (v) out.push(v); cur = '' }
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '(') depth++
    if (ch === ')') depth = Math.max(0, depth - 1)
    if (depth === 0 && (ch === ',' || ch === ';' || ch === '•' || ch === '·' || ch === '|')) { flush(); continue }
    if (depth === 0 && ch === '-' && /\s/.test(line[i - 1] || '') && /\s/.test(line[i + 1] || '')) { flush(); continue }
    cur += ch
  }
  flush()
  return out
}

const clean = (s) => s.replace(/\s+/g, ' ').trim()

export function parseResume(text) {
  const lines = String(text || '').split(/\r?\n/).map(clean).filter(Boolean)
  const out = { name: '', roles: '', city: '', email: '', phone: '', linkedinUrl: '', skills: [] }

  out.email = (text.match(/[\w.+-]+@[\w-]+\.[\w.]+/) || [''])[0]
  out.phone = (text.match(/(\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}/) || [''])[0]
  const li = text.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[\w%-]+\/?/i)
  if (li) out.linkedinUrl = li[0].startsWith('http') ? li[0] : `https://${li[0]}`

  // Nome: primeira linha "só de palavras" (2 a 6), sem e-mail, números ou título de seção.
  const nameLine = lines.slice(0, 6).find((l) => /^[\p{L}'´`.\s-]+$/u.test(l) && l.split(' ').length >= 2 && l.split(' ').length <= 6 && !HEADERS.test(l) && !TITLE_WORDS.test(l))
  if (nameLine) out.name = nameLine.replace(/\b(\p{L})(\p{L}*)/gu, (m, a, b) => (m === m.toUpperCase() && m.length > 2 ? a + b.toLowerCase() : m))

  // Cidade/UF: "Cidade - UF", "Cidade/UF", "Cidade, UF".
  for (const l of lines.slice(0, 25)) {
    const m = l.match(/([\p{Lu}][\p{L}' ]{1,40}?)\s*[-–/,]\s*([A-Z]{2})\b/u)
    if (m && UFS.includes(m[2]) && !/@/.test(m[1])) { out.city = `${clean(m[1])}, ${m[2]}`; break }
  }

  // Cargo: linha "Objetivo: ..." ou a primeira linha de cargo no topo do currículo.
  const objIdx = lines.findIndex((l) => /^objetivo/i.test(l))
  if (objIdx >= 0) {
    const after = lines[objIdx].replace(/^objetivo( profissional)?\s*:?\s*/i, '') || lines[objIdx + 1] || ''
    if (after && after.length <= 80) out.roles = after.replace(/[.;]+$/, '')
  }
  if (!out.roles) {
    const top = lines.slice(0, 8).find((l) => TITLE_WORDS.test(l) && l.length <= 70 && !/@|\d{4}/.test(l) && !isHeader(l))
    if (top) out.roles = top.replace(/[|•·]+/g, ',').replace(/\s*,\s*/g, ', ').replace(/[.;]+$/, '')
  }

  // "Engenheira de Software com experiência em..." → cargo antes de "com experiência".
  if (!out.roles) {
    for (const l of lines.slice(0, 10)) {
      const m = l.match(/^([\p{L} ]{4,50}?)\s+(com|with)\s+(\d+\s+anos\s+de\s+|mais de \d+ anos de\s+)?(experi[êe]ncia|vivência|atuação|experience)/iu)
      if (m && !isHeader(m[1]) && !/^(profissional|pessoa|candidat[oa]|algu[ée]m)$/i.test(clean(m[1]))) { out.roles = clean(m[1]).replace(/^(sou|i am|atuo como)\s+/i, ''); break }
    }
  }

  // Competências: itens listados sob o título da seção de habilidades.
  const sIdx = lines.findIndex((l) => SKILL_HEADERS.test(l))
  if (sIdx >= 0) {
    const items = []
    for (const l of lines.slice(sIdx + 1)) {
      if (HEADERS.test(l)) break
      splitSkillsLine(l).map((x) => clean(x)).forEach((x) => {
        if (x.length >= 2 && x.length <= 40 && !/[:.]$/.test(x) && x.split(' ').length <= 5) items.push(x)
      })
      if (items.length >= 30) break
    }
    const seen = new Set()
    out.skills = items.filter((x) => { const k = x.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true })
  }
  return out
}

// Preenche só o que estiver vazio. Retorna { prefs, skills, filled: [nomes dos campos] }.
export function prefillFromResume(resume, prefs, skills) {
  const p = parseResume(resume)
  const filled = []
  const next = { ...prefs }
  for (const [k, label] of [['name', 'Nome'], ['roles', 'Vaga de foco'], ['city', 'Cidade'], ['linkedinUrl', 'LinkedIn']]) {
    const cur = String(next[k] || '').trim()
    if ((!cur || isHeader(cur)) && p[k]) { next[k] = p[k]; filled.push(label) } // título de seção salvo por engano conta como vazio
  }
  next.prefilledAt = new Date().toISOString()
  next.prefillVersion = 2
  const known = new Set([...skills.confirmed, ...skills.pending].map((s) => s.toLowerCase()))
  const add = p.skills.filter((s) => !known.has(s.toLowerCase()))
  if (add.length) filled.push(`${add.length} competência(s) do currículo`)
  return { prefs: next, skills: { ...skills, confirmed: [...skills.confirmed, ...add] }, filled }
}
