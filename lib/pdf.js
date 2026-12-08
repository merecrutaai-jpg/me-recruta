// Gerador mínimo de PDF (Fase 1, plano §5): PDF a partir de um template
// simples, sem biblioteca pesada e sem serviço externo de PDF. Puro JS,
// sem DOM e sem rede — funciona no Worker (Pages Functions) e em Node.
// Fonte Helvetica (WinAnsi/Latin-1): acentos comuns funcionam; caracteres
// fora do Latin-1 são substituídos por equivalentes ASCII.
// Retorna Uint8Array com um PDF A4 válido.
//
// Currículo de uma página (12/2026): o documento é ajustado para caber em
// UMA página A4 — a fonte encolhe em degraus (corpo até o piso de 9pt) e o
// texto reflui (mais caracteres por linha com a fonte menor). Se mesmo no
// piso não couber, buildKitPdfInfo devolve pages > 1 com overflow: true —
// o PDF nunca derrama silenciosamente para 2 páginas: quem chama
// (generateKit) registra o aviso e a tela mostra.
const PAGE_W = 595, PAGE_H = 842, MARGIN = 48
export const USABLE_HEIGHT = PAGE_H - 2 * MARGIN
const MIN_BODY_PT = 9
const FIT_SCALES = [1, 0.95, 0.9]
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

// Quantos caracteres cabem numa linha: largura útil / largura média do
// caractere (Helvetica ~0.55em). Nunca quebra palavra: o wrap só quebra
// em espaços.
const maxCharsFor = (size) => Math.max(24, Math.floor((PAGE_W - 2 * MARGIN) / (size * 0.55)))

// doc: { header: [nome, contato], summaryText, highlights: [], sections: [
//   { title, kind: 'skills'|'exp'|'edu'|'courses'|'lang', items?, entries?, lines? } ] }
// Devolve as linhas já com os tamanhos efetivos (escala aplicada).
function layoutDoc(doc, { jobTitle = '', scale = 1 } = {}) {
  const lines = [] // { text, size, bold }
  const sz = (n) => Math.max(n === 10 || n === 9 ? MIN_BODY_PT : 1, +(n * scale).toFixed(1))
  const push = (text, { size = 10, bold = false } = {}) => {
    const s = sz(size)
    for (const line of wrap(text, maxCharsFor(s))) lines.push({ text: line, size: s, bold })
  }
  const blank = () => lines.push({ text: '', size: sz(10), bold: false })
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
  return lines
}

// Altura total (pt) das linhas com a escala dada. Exportada para teste.
export function measureHeight(doc, { jobTitle = '', scale = 1 } = {}) {
  return layoutDoc(doc, { jobTitle, scale }).reduce((acc, l) => acc + l.size + 3, 0)
}

// Ajuste para uma página: tenta as escalas em ordem e fica com a primeira
// que cabe; no piso (corpo 9pt), devolve fits:false com a contagem de
// linhas que sobraram — nunca corta conteúdo silenciosamente.
export function fitOnePage(doc, { jobTitle = '' } = {}) {
  let last = null
  for (const scale of FIT_SCALES) {
    const lines = layoutDoc(doc, { jobTitle, scale })
    const height = lines.reduce((acc, l) => acc + l.size + 3, 0)
    last = { lines, scale, height }
    if (height <= USABLE_HEIGHT) return { ...last, fits: true, overflowLines: 0 }
  }
  const { lines, scale, height } = last
  let used = 0, overflowLines = 0
  for (const l of lines) { used += l.size + 3; if (used > USABLE_HEIGHT) overflowLines++ }
  return { lines, scale, height, fits: false, overflowLines }
}

// O PDF é WinAnsi (1 byte por caractere): codificar em Latin-1, não em
// UTF-8 — TextEncoder gerava 2 bytes por acento e o leitor mostrava "ÃŠ".
// O conteúdo dos streams já passa por pdfEscape (só Latin-1) e o resto da
// estrutura é ASCII, então 1 byte por caractere é exato.
function latin1Bytes(s) {
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i) & 0xFF
  return bytes
}

function paginate(lines) {
  const pages = []
  let cur = [], used = 0
  for (const l of lines) {
    const h = l.size + 3
    if (used + h > USABLE_HEIGHT && cur.length) { pages.push(cur); cur = []; used = 0 }
    cur.push(l); used += h
  }
  if (cur.length) pages.push(cur)
  if (!pages.length) pages.push([{ text: 'Currículo', size: 18, bold: true }])
  return pages
}

// bytes + metadados do ajuste: pages, overflow (não coube em 1 página),
// overflowLines (linhas além da primeira página) e scale usada.
export function buildKitPdfInfo(doc, { jobTitle = '' } = {}) {
  const fit = fitOnePage(doc, { jobTitle })
  const pages = paginate(fit.lines)

  const objects = []
  const contentIds = pages.map((_, i) => 4 + i * 2)
  const pageIds = pages.map((_, i) => 5 + i * 2)
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  pages.forEach((pageLines, i) => {
    let y = PAGE_H - MARGIN, stream = ''
    for (const l of pageLines) {
      y -= l.size + 3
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
  return { bytes: latin1Bytes(chunks.join('')), pages: pages.length, overflow: !fit.fits, overflowLines: fit.overflowLines, scale: fit.scale }
}

// Compatibilidade: os chamadores antigos (e-mail, prévia no navegador)
// recebem só os bytes, como antes.
export function buildKitPdf(doc, opts = {}) {
  return buildKitPdfInfo(doc, opts).bytes
}
