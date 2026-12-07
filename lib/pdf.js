// Gerador mínimo de PDF (Fase 1, plano §5): PDF a partir de um template
// simples, sem biblioteca pesada e sem serviço externo de PDF. Puro JS,
// sem DOM e sem rede — funciona no Worker (Pages Functions) e em Node.
// Fonte Helvetica (WinAnsi/Latin-1): acentos comuns funcionam; caracteres
// fora do Latin-1 são substituídos por equivalentes ASCII.
// Retorna Uint8Array com um PDF A4 válido.
const PAGE_W = 595, PAGE_H = 842, MARGIN = 48
const REPLACEMENTS = { '—': '-', '–': '-', '“': '"', '”': '"', '‘': "'", '’': "'", '…': '...', '•': '-', '·': '-', '→': '->', '✓': 'v', '✗': 'x' }

function toLatin1(s) {
  let out = ''
  for (const ch of String(s || '')) {
    const mapped = REPLACEMENTS[ch] ?? ch
    for (const c of mapped) {
      const code = c.codePointAt(0)
      out += code <= 0xFF ? c : '?'
    }
  }
  return out
}

function pdfEscape(s) {
  return toLatin1(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
}

function wrap(text, maxChars) {
  const words = String(text || '').split(/\s+/).filter(Boolean)
  const lines = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (next.length > maxChars && cur) { lines.push(cur); cur = w } else cur = next
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : ['']
}

// doc: { header: [nome, contato], summaryText, highlights: [], sections: [
//   { title, kind: 'skills'|'exp'|'edu'|'courses'|'lang', items?, entries?, lines? } ] }
export function buildKitPdf(doc, { jobTitle = '' } = {}) {
  const lines = [] // { text, size, bold, y }
  const push = (text, { size = 10, bold = false } = {}) => {
    for (const line of wrap(text, size >= 14 ? 52 : size >= 11 ? 78 : 96)) lines.push({ text: line, size, bold })
  }
  const blank = () => lines.push({ text: '', size: 10, bold: false })
  push(doc?.header?.[0] || 'Currículo', { size: 18, bold: true })
  if (doc?.header?.[1]) push(doc.header[1], { size: 9 })
  if (doc?.summaryText) { blank(); push(doc.summaryText, { size: 10 }) }
  if (doc?.highlights?.length) {
    blank()
    push(`Destaques para esta vaga${jobTitle ? ` (${jobTitle})` : ''}: ${doc.highlights.join(', ')}.`, { size: 9, bold: true })
  }
  for (const s of doc?.sections || []) {
    blank()
    push(String(s.title || '').toUpperCase(), { size: 11, bold: true })
    if (s.kind === 'skills') { push(`${(s.items || []).join(', ')}.`, { size: 10 }); continue }
    if (s.kind === 'exp') {
      for (const e of s.entries || []) {
        push(e.title || '', { size: 10, bold: true })
        if (e.dates) push(e.dates, { size: 9 })
        for (const d of e.desc || []) push(`- ${d}`, { size: 9 })
        if (e.skills?.length) push(`Competências: ${e.skills.join(', ')}.`, { size: 9 })
      }
      continue
    }
    for (const l of s.lines || []) push(l, { size: 10 })
  }

  // Pagina: ~52 linhas úteis por página A4 com os tamanhos acima.
  const pages = []
  let cur = [], used = 0
  for (const l of lines) {
    const h = l.size + 4
    if (used + h > PAGE_H - 2 * MARGIN && cur.length) { pages.push(cur); cur = []; used = 0 }
    cur.push(l); used += h
  }
  if (cur.length) pages.push(cur)
  if (!pages.length) pages.push([{ text: 'Currículo', size: 18, bold: true }])

  const objects = []
  const contentIds = pages.map((_, i) => 4 + i * 2)
  const pageIds = pages.map((_, i) => 5 + i * 2)
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  pages.forEach((pageLines, i) => {
    let y = PAGE_H - MARGIN, stream = ''
    for (const l of pageLines) {
      y -= l.size + 4
      if (!l.text) continue
      stream += `BT /F1 ${l.size} Tf ${l.bold ? '1 0 0 1' : '1 0 0 1'} ${MARGIN} ${y.toFixed(1)} Tm (${pdfEscape(l.text)}) Tj ET\n`
    }
    objects[contentIds[i]] = `<< /Length ${stream.length} >>\nstream\n${stream}endstream`
    objects[pageIds[i]] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentIds[i]} 0 R >>`
  })

  const chunks = ['%PDF-1.4\n']
  const offsets = [0]
  for (let i = 1; i < objects.length; i++) {
    if (!objects[i]) continue
    offsets[i] = chunks.join('').length
    chunks.push(`${i} 0 obj\n${objects[i]}\nendobj\n`)
  }
  const xrefAt = chunks.join('').length
  const count = objects.length
  chunks.push(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let i = 1; i < count; i++) chunks.push(`${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`)
  chunks.push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`)
  return new TextEncoder().encode(chunks.join(''))
}
