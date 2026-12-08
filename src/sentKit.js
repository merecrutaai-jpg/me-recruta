// Currículo enviado anexado (12/2026). Puro e testável em Node.
//
// O problema: quando um envio é confirmado (manual, pelo Muse ou pela
// extensão), o item vira 'enviada' e o registro vai para Candidaturas —
// mas nada guarda QUAL currículo foi enviado, nem há como abrir o PDF exato
// daquele envio a partir do registro. O kit existe (job_kits no servidor +
// PDF gerado no navegador), mas a referência dele se perdia na confirmação.
//
// A correção: na confirmação, o item da fila e o registro em Candidaturas
// ganham `sentKit` — uma referência pequena do kit enviado, sem bytes e
// sem URL assinada (a URL do PDF expira em 1h, então não é guardada):
//   servidor: { source: 'server', jobId, kitId, contentHash, at }
//   local:    { source: 'local', adapted: true|false, at }
// Com ela, "Ver o currículo enviado" abre o PDF exato guardado no servidor
// (pdf_url) ou regenera o PDF a partir da descrição guardada no kit — e,
// sem servidor, usa o PDF do navegador (adaptado com a extensão, base sem
// ela). O anexo vive no registro local (localStorage + user_state, como
// fila e apps); persistir no servidor é follow-up (exige migration e
// mudança no endpoint de confirmação).
//
// Regras: o anexo nunca trava o envio — falha ou timeout ao resolver a
// referência confirma normalmente, sem anexo. Funções nunca lançam exceção:
// entrada inválida devolve o item sem tocar (ou null, nos builders).
export function isValidSentKitRef(ref) {
  if (!ref || typeof ref !== 'object' || Array.isArray(ref)) return false
  if (typeof ref.at !== 'string' || !ref.at.trim()) return false
  if (ref.source === 'server') {
    return [ref.jobId, ref.kitId, ref.contentHash].every((v) => typeof v === 'string' && v.trim())
  }
  if (ref.source === 'local') return typeof ref.adapted === 'boolean'
  return false
}

function isoNow(now) {
  return now instanceof Date && !Number.isNaN(now.getTime()) ? now.toISOString() : new Date().toISOString()
}

// Referência do kit do servidor (job_kits). Campos vazios ou ausentes:
// devolve null (o chamador confirma sem anexo).
export function buildServerSentKit({ jobId, kitId, contentHash } = {}, now = new Date()) {
  if (![jobId, kitId, contentHash].every((v) => typeof v === 'string' && v.trim())) return null
  return { source: 'server', jobId, kitId, contentHash, at: isoNow(now) }
}

// Referência do PDF gerado no navegador (item só local, sem queueId).
// `adapted` diz se o PDF foi adaptado para a vaga (com extensão) ou é o
// currículo base (sem extensão).
export function buildLocalSentKit({ adapted } = {}, now = new Date()) {
  return { source: 'local', adapted: !!adapted, at: isoNow(now) }
}

// Anexa a referência ao item da fila (novo objeto; ref inválida ou item
// nulo devolve o item como está, sem tocar).
export function attachSentKit(item, ref) {
  if (!item || !isValidSentKitRef(ref)) return item
  return { ...item, sentKit: ref }
}

// Anexa a referência ao registro em Candidaturas (mesma regra).
export function attachSentKitToApp(rec, ref) {
  if (!rec || !isValidSentKitRef(ref)) return rec
  return { ...rec, sentKit: ref }
}

function fmtDate(at) {
  try {
    const d = new Date(at)
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR')
  } catch { return '' }
}

// Texto do botão "Ver o currículo enviado" (title). Sem ref: ''.
export function sentKitLabel(ref) {
  if (!isValidSentKitRef(ref)) return ''
  const date = fmtDate(ref.at)
  const when = date ? ` (${date})` : ''
  if (ref.source === 'server') return `Currículo enviado — kit da vaga${when}`
  return ref.adapted ? `Currículo enviado — PDF adaptado para a vaga${when}` : `Currículo enviado — currículo base${when}`
}

// De onde vem o PDF para abrir: o PDF guardado no servidor, o PDF
// regenerado a partir da descrição do kit, o PDF do navegador (adaptado
// com a extensão, base sem ela) ou nada (sem ref). `kitData` é a resposta
// de getKit (ou null, quando a chamada falhou).
export function pickSentKitSource({ ref, kitData, extInstalled } = {}) {
  if (!isValidSentKitRef(ref)) return 'none'
  if (ref.source === 'server') {
    if (kitData?.pdf_url) return 'server-pdf'
    if (kitData?.job) return 'server-regen'
  }
  return extInstalled ? 'local-adapted' : 'local-base'
}

// A ref é do kit exato desta vaga? (jobId + contentHash do servidor.)
export function sentKitMatches(ref, jobId, contentHash) {
  if (!isValidSentKitRef(ref) || ref.source !== 'server') return false
  return ref.jobId === jobId && ref.contentHash === contentHash
}
