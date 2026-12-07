// Gera o PDF do currículo (base ou adaptado para uma vaga) no navegador, a partir de tailor()/parseBase().
import { jsPDF } from 'jspdf'
import { parseBase, tailor } from './tailor.js'

// A fonte padrão do PDF (Helvetica/WinAnsi) não tem emojis e alguns símbolos.
const safe = (s) => String(s || '').replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")

export function buildPdf(doc, { jobTitle } = {}) {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' })
  const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight(), M = 48, maxW = W - 2 * M
  let y = M
  const ensure = (h) => { if (y + h > H - M) { pdf.addPage(); y = M } }
  const text = (t, { size = 10, bold = false, color = [30, 41, 59], gap = 3, indent = 0 } = {}) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.setFontSize(size); pdf.setTextColor(...color)
    for (const line of pdf.splitTextToSize(safe(t), maxW - indent)) { ensure(size + gap); pdf.text(line, M + indent, y + size); y += size + gap }
  }
  const section = (t) => { y += 8; ensure(24); text(t.toUpperCase(), { size: 10.5, bold: true, color: [15, 23, 42], gap: 2 }); pdf.setDrawColor(203, 213, 225); pdf.line(M, y + 2, W - M, y + 2); y += 8 }

  text(doc.header[0] || '', { size: 18, bold: true, color: [15, 23, 42], gap: 4 })
  if (doc.header[1]) text(doc.header[1], { size: 9.5, color: [71, 85, 105] })
  if (doc.summaryText) { y += 6; text(doc.summaryText) }
  if (doc.highlights?.length) { y += 2; text(`Destaques para esta vaga${jobTitle ? ` (${jobTitle})` : ''}: ${doc.highlights.join(', ')}.`, { size: 9.5, bold: true, color: [3, 105, 161] }) }

  for (const s of doc.sections) {
    section(s.title)
    if (s.kind === 'skills') { text(s.items.join(', ') + '.') ; continue }
    if (s.kind === 'exp') {
      for (const e of s.entries) {
        ensure(40); y += 2
        text(e.title, { bold: true, size: 10.5, gap: 1 })
        text(e.dates, { size: 9, color: [100, 116, 139] })
        for (const d of e.desc) text(d, { size: 9.5, indent: 8 })
        if (e.skills.length) text(`Competências: ${e.skills.join(', ')}.`, { size: 9, color: [51, 65, 85], indent: 8 })
        y += 3
      }
      continue
    }
    for (const l of s.lines) text(l, { size: 9.5 })
  }
  return pdf
}

const fileBase = (doc) => (doc.header[0] || 'curriculo').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')

// Currículo base (sem adaptação): substitui o arquivo antigo enviado no cadastro.
export function basePdf(resume) {
  const doc = parseBase(resume)
  const pdf = buildPdf(doc)
  return { name: `Curriculo-${fileBase(doc)}.pdf`, type: 'application/pdf', dataUrl: pdf.output('datauristring'), doc }
}

// Currículo para uma vaga: mesma informação, competências que a vaga cita primeiro.
export function jobPdf(resume, jobText, jobTitle) {
  const doc = tailor(resume, `${jobTitle || ''}\n${jobText || ''}`)
  const pdf = buildPdf(doc, { jobTitle })
  return { name: `Curriculo-${fileBase(doc)}.pdf`, type: 'application/pdf', dataUrl: pdf.output('datauristring'), doc, highlights: doc.highlights }
}
