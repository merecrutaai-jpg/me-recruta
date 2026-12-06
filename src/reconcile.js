// Aplica no texto do currículo base os itens que a pessoa escolheu trazer de uma plataforma.
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const SECTIONS = {
  experiencia: { re: /^\s*experi[eê]ncias?( profissional| profissionais)?\s*$/im, title: 'Experiência profissional', top: true },
  formacao: { re: /^\s*(educa[cç][aã]o|forma[cç][aã]o( acad[eê]mica)?)\s*$/im, title: 'Educação' },
  curso: { re: /^\s*(cursos( e certifica[cç][oõ]es)?|certifica[cç][oõ]es|licen[cç]as e certifica[cç][oõ]es)\s*$/im, title: 'Cursos e certificações' },
  idioma: { re: /^\s*idiomas?\s*$/im, title: 'Idiomas' },
}
const ANY_HEADER = /^\s*(experi[eê]ncias?( profissional| profissionais)?|educa[cç][aã]o|forma[cç][aã]o( acad[eê]mica)?|cursos( e certifica[cç][oõ]es)?|certifica[cç][oõ]es|licen[cç]as e certifica[cç][oõ]es|idiomas?|conhecimento t[eé]cnico|compet[eê]ncias|habilidades)\s*$/i

const MONTH = { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12 }
// Valor da data de início de uma linha "Out 2026 – Atual | Remoto" (para ordenar).
export function dateVal(line) {
  const t = norm(line).split(/[–|]/)[0]
  const y = (t.match(/(19|20)\d{2}/) || [])[0]
  if (!y) return null
  const m = (t.match(/\b(jan|fev|feb|mar|abr|apr|mai|may|jun|jul|ago|aug|set|sep|out|oct|nov|dez|dec)/) || [])[1]
  return +y * 12 + (m ? MONTH[m] : 1)
}
const period = (a, b) => [a, b].filter(Boolean).join(' – ')

export function itemLines(it) {
  if (it.kind === 'experiencia') return [`${it.empresa} – ${it.cargo}`, [period(it.inicio, it.fim), it.local].filter(Boolean).join(' | '), ...(it.descricao ? it.descricao.split('\n') : [])].filter(Boolean)
  if (it.kind === 'formacao') return [it.curso, [it.instituicao, period(it.inicio, it.fim)].filter(Boolean).join(' | ')]
  if (it.kind === 'curso') return [[it.nome, it.instituicao].filter(Boolean).join(' – ') + (it.data ? ` | ${it.data}` : '')]
  if (it.kind === 'idioma') return [[it.idioma, it.nivel].filter(Boolean).join(' – ')]
  return []
}

function addToSection(lines, kind, newLines) {
  const sec = SECTIONS[kind]
  let h = lines.findIndex((l) => sec.re.test(l))
  if (h < 0) { lines.push(sec.title, ...newLines); return }
  if (sec.top) { // experiência: entra antes da primeira que começou antes dela
    const mine = dateVal(newLines[1])
    let end = lines.length
    for (let i = h + 1; i < lines.length; i++) if (ANY_HEADER.test(lines[i])) { end = i; break }
    for (let i = h + 2; i < end; i++) {
      const v = /\b(19|20)\d{2}\b/.test(lines[i]) && /[–-]/.test(lines[i]) && i - 1 > h ? dateVal(lines[i]) : null
      if (v != null && mine != null && v < mine) { lines.splice(i - 1, 0, ...newLines); return }
    }
    lines.splice(mine == null ? h + 1 : end, 0, ...newLines); return
  }
  let end = lines.length
  for (let i = h + 1; i < lines.length; i++) if (ANY_HEADER.test(lines[i])) { end = i; break }
  lines.splice(end, 0, ...newLines)
}

// Atualiza o item existente (cargo/datas/curso/nível) trocando as linhas de cabeçalho dele.
function updateExisting(lines, it) {
  const sec = SECTIONS[it.kind]
  const h = lines.findIndex((l) => sec.re.test(l))
  const from = h < 0 ? 0 : h + 1
  const key = norm(it.kind === 'formacao' ? it.instituicao : it.kind === 'idioma' ? it.idioma : it.empresa).replace(/\s*·.*$/, '').trim()
  const i = lines.findIndex((l, idx) => idx >= from && norm(l).includes(key))
  if (i < 0) return false
  const [head, dates] = itemLines(it)
  if (it.kind === 'experiencia') {
    lines[i] = head
    if (/\b(19|20)\d{2}\b/.test(lines[i + 1] || '')) lines[i + 1] = dates; else lines.splice(i + 1, 0, dates)
  } else if (it.kind === 'formacao') {
    // Formato do currículo: curso numa linha, "instituição | anos" na seguinte.
    if (i > from && !ANY_HEADER.test(lines[i - 1])) lines[i - 1] = head
    lines[i] = dates
  } else lines[i] = head
  return true
}

export function applyItems(resume, items) {
  const lines = String(resume || '').replace(/\s+$/, '').split('\n')
  for (const it of orderForInsert(items)) {
    if (it.status === 'diferente' && updateExisting(lines, it)) continue
    addToSection(lines, it.kind, itemLines(it))
  }
  return lines.join('\n') + '\n'
}

export function orderForInsert(items) {
  // Primeiro atualiza o que já existe (as datas novas valem para ordenar), depois insere.
  return [...items.filter((i) => i.status === 'diferente'), ...items.filter((i) => i.status !== 'diferente')]
}
