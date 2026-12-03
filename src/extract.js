// Extrai texto de currículo em PDF, DOCX ou TXT, tudo no navegador (nada é enviado).
export async function extractText(file) {
  const name = file.name.toLowerCase()
  if (name.endsWith('.txt') || name.endsWith('.md')) return file.text()

  if (name.endsWith('.pdf')) {
    const pdfjs = await import('pdfjs-dist')
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.js', document.baseURI).href
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
    const pages = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      let line = ''
      const lines = []
      for (const it of content.items) {
        line += it.str
        if (it.hasEOL) { lines.push(line); line = '' }
      }
      if (line) lines.push(line)
      pages.push(lines.join('\n'))
    }
    return pages.join('\n\n')
  }

  if (name.endsWith('.docx')) {
    const mammoth = (await import('mammoth/mammoth.browser.js')).default
    const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
    return value
  }

  throw new Error('Formato não suportado. Use PDF, DOCX ou TXT.')
}
