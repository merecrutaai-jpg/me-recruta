// Botão "Instalar extensão": leva à página da extensão na loja do navegador em uso.
// As URLs só existem depois da 1ª publicação (o ID é gerado pela loja). Configure em .env:
//   VITE_CHROME_STORE_URL=https://chromewebstore.google.com/detail/me-recruta/<id>
//   VITE_EDGE_STORE_URL=https://microsoftedge.microsoft.com/addons/detail/<id>
const STORE = {
  chrome: import.meta.env.VITE_CHROME_STORE_URL || '',
  edge: import.meta.env.VITE_EDGE_STORE_URL || '',
}

export function detectBrowser() {
  const brands = navigator.userAgentData?.brands?.map((b) => b.brand) || []
  const ua = navigator.userAgent
  if (brands.includes('Microsoft Edge') || /Edg\//.test(ua)) return 'edge'
  if (brands.includes('Google Chrome') || brands.includes('Chromium') || /Chrome\//.test(ua)) return 'chrome'
  return 'other'
}

export default function InstallExtension({ compact = false }) {
  const browser = detectBrowser()
  const url = browser === 'edge' ? STORE.edge || STORE.chrome : STORE.chrome
  const storeName = browser === 'edge' && STORE.edge ? 'Edge Add-ons' : 'Chrome Web Store'
  const published = Boolean(url)

  if (browser === 'other') {
    return (
      <p className="text-sm text-slate-600">
        A extensão funciona no <strong>Google Chrome</strong> e no <strong>Microsoft Edge</strong>. Abra o Me Recruta num deles para instalar.
      </p>
    )
  }

  return (
    <div className={`flex flex-wrap items-center gap-3 ${compact ? '' : 'text-sm'}`}>
      {published ? (
        <>
          <a href={url} target="_blank" rel="noreferrer"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700">
            Instalar extensão ({storeName})
          </a>
          <button onClick={() => window.location.reload()}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">
            Já instalei — conectar
          </button>
          {!compact && <span className="text-slate-500">Na loja, clique em “Usar no {browser === 'edge' ? 'Edge' : 'Chrome'}”; depois volte aqui e clique em “Já instalei”.</span>}
        </>
      ) : (
        <span className="text-slate-600">
          Extensão ainda não publicada na loja. Para testar: <code>{browser === 'edge' ? 'edge' : 'chrome'}://extensions</code> → “Modo do desenvolvedor” →
          “Carregar sem compactação” → pasta <code>extension</code> → recarregue esta página.
        </span>
      )}
    </div>
  )
}
