// Detecta "modo aplicativo ou celular": PWA instalado (standalone) ou
// dispositivo móvel. Puro e testável em Node: recebe um ambiente parecido
// com window (só para os checks); sem argumento, lê o window real. Sem
// window (Node), devolve false. Usado para não pedir a instalação da
// extensão onde ela não cabe — no celular o fluxo é o Modo Muse.
export function isMobileApp(env) {
  const w = env || (typeof window !== 'undefined' ? window : null)
  if (!w) return false
  const nav = w.navigator || {}
  const mm = (q) => {
    try { return !!w.matchMedia?.(q)?.matches } catch { return false }
  }
  // PWA instalado / aberto como aplicativo.
  if (mm('(display-mode: standalone)')) return true
  if (nav.standalone) return true
  // Dispositivo móvel declarado (user agent ou userAgentData).
  if (nav.userAgentData?.mobile) return true
  if (/Android|iPhone|iPad|iPod|Mobile|IEMobile|Opera Mini/i.test(String(nav.userAgent || ''))) return true
  // Tela de toque estreita (ex.: celular com o navegador em modo desktop):
  // só conta como celular com toque E viewport estreita — um notebook com
  // tela de toque tem viewport larga e não entra aqui.
  if (mm('(pointer: coarse)') && mm('(max-width: 768px)')) return true
  return false
}
