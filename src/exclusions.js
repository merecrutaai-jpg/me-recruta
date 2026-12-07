// Empresas para não se candidatar: a lista manual das Configurações + (opcional, ligado por padrão)
// as empresas onde a pessoa já trabalhou, tiradas da seção de experiência do currículo base.
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\b(s\.?\s?a\.?|ltda\.?|eireli|me|servi[cç]os em tecnologia)\b/g, ' ').replace(/[^a-z0-9& ]/g, ' ').replace(/\s+/g, ' ').trim()

const EXP = /^\s*experi[eê]ncias?( profissional| profissionais)?\s*$/i
const HEADER = /^\s*(educa[cç][aã]o|forma[cç][aã]o( acad[eê]mica)?|cursos( e certifica[cç][oõ]es)?|certifica[cç][oõ]es|idiomas?|conhecimento t[eé]cnico|compet[eê]ncias|habilidades)\s*$/i
const DATES = /\b(19|20)\d{2}\b.*[–-]|[–-].*\b(19|20)\d{2}\b|atual/i

export function pastEmployers(resume) {
  const lines = String(resume || '').split('\n').map((l) => l.trim())
  const start = lines.findIndex((l) => EXP.test(l))
  if (start < 0) return []
  const out = []
  for (let i = start + 1; i < lines.length - 1; i++) {
    if (HEADER.test(lines[i])) break
    if (!lines[i] || !DATES.test(lines[i + 1]) || DATES.test(lines[i])) continue
    // "Empresa – Cargo" ou "Empresa - Cargo": a empresa vem antes do primeiro traço.
    const company = lines[i].split(/\s+[–-]\s+/)[0].trim()
    if (company && company.length <= 80 && !out.includes(company)) out.push(company)
  }
  return out
}

export function exclusionList(prefs, resume) {
  const manual = String(prefs?.blocked || '').split(/[,;\n]/).map((b) => b.trim()).filter(Boolean)
  const past = prefs?.skipPastEmployers === false ? [] : pastEmployers(resume)
  return { manual, past, all: [...new Set([...manual, ...past])] }
}

// Retorna o nome da lista que bate com a empresa (ou '').
export function excludedBy(company, list) {
  const c = norm(company)
  if (!c) return ''
  // Nome inteiro da empresa, palavra por palavra ("Banco BTG Pactual" bate com "BTG Pactual"; "Assessor XP" não bate com "Grupo Assessor").
  return list.find((x) => { const n = norm(x); return n.length >= 3 && ` ${c} `.includes(` ${n} `) }) || ''
}
