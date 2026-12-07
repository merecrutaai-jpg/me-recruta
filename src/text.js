// Texto exibido ao usuário: decodifica entidades HTML e remove markdown cru.
// Causa raiz (Fase 0): títulos vindos de HTML raspado chegavam como "S&#xEA;nior" /
// "Cach&#xE9;" (o decode antigo só tratava &#decimal;) e respostas da IA chegavam
// com "**Inteligência Artificial**". A limpeza acontece na ingestão E na exibição,
// para corrigir também os dados já guardados.
const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®',
  ecirc: 'ê', Ecirc: 'Ê', eacute: 'é', Eacute: 'É', egrave: 'è', Egrave: 'È',
  agrave: 'à', Agrave: 'À', aacute: 'á', Aacute: 'Á', atilde: 'ã', Atilde: 'Ã',
  acirc: 'â', Acirc: 'Â', auml: 'ä', Auml: 'Ä', ccedil: 'ç', Ccedil: 'Ç',
  iacute: 'í', Iacute: 'Í', icirc: 'î', Icirc: 'Î', oacute: 'ó', Oacute: 'Ó',
  ocirc: 'ô', Ocirc: 'Ô', otilde: 'õ', Otilde: 'Õ', uacute: 'ú', Uacute: 'Ú',
  ucirc: 'û', Ucirc: 'Û', ntilde: 'ñ', Ntilde: 'Ñ', yacute: 'ý', Yacute: 'Ý',
  hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', trade: '™', euro: '€', pound: '£', yen: '¥', deg: '°',
}

export function decodeEntities(text) {
  let s = String(text || '')
  if (!s.includes('&')) return s
  // Entidades numéricas: decimais &#234; e hexadecimais &#xEA; / &#XEA;.
  s = s.replace(/&#x([0-9a-fA-F]+);/g, (_, h) => { const n = parseInt(h, 16); return Number.isFinite(n) ? String.fromCodePoint(n) : _ })
  s = s.replace(/&#(\d+);/g, (_, n) => { const c = Number(n); return Number.isFinite(c) ? String.fromCodePoint(c) : _ })
  s = s.replace(/&([a-zA-Z]+);/g, (m, name) => (name in NAMED ? NAMED[name] : m))
  // Nomes que não estão no mapa acima: usa o navegador quando disponível.
  if (typeof document !== 'undefined' && /&[a-zA-Z]+;/.test(s)) {
    const t = document.createElement('textarea')
    t.innerHTML = s
    s = t.value
  }
  return s
}

// Remove formatação markdown crua que vaza para a tela ("**texto**", "*texto*",
// "`código`", "# título", "[texto](url)"). Não toca em texto sem markdown.
export function stripMarkdown(text) {
  let s = String(text || '')
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  s = s.replace(/(\*\*|__)([^*_]+?)\1/g, '$2')
  s = s.replace(/(^|[\s(])\*([^*\n]+?)\*(?=[\s).,;:!?]|$)/g, '$1$2')
  s = s.replace(/(^|[\s(])_([^_\n]+?)_(?=[\s).,;:!?]|$)/g, '$1$2')
  s = s.replace(/`([^`]+)`/g, '$1')
  s = s.replace(/^#{1,6}\s+/gm, '')
  return s
}

export function cleanText(text) {
  return stripMarkdown(decodeEntities(text)).replace(/\s+/g, ' ').trim()
}

export function formatSavedAt(date) {
  try {
    return `Salvo às ${new Date(date).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  } catch { return 'Salvo' }
}
