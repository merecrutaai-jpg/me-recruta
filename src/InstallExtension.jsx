import { useState } from 'react'

// Instalação da extensão.
// - Depois da aprovação na loja: configure as URLs em .env e o botão leva à loja do navegador.
//     VITE_CHROME_STORE_URL=https://chromewebstore.google.com/detail/me-recruta/<id>
//     VITE_EDGE_STORE_URL=https://microsoftedge.microsoft.com/addons/detail/<id>
// - Antes disso: o site oferece o .zip gerado no build (public/downloads) e o passo a passo.
const STORE = {
  chrome: import.meta.env.VITE_CHROME_STORE_URL || '',
  edge: import.meta.env.VITE_EDGE_STORE_URL || '',
}
export const DOWNLOAD_URL = `${import.meta.env.BASE_URL}downloads/me-recruta-extensao.zip`

export function detectBrowser() {
  const brands = navigator.userAgentData?.brands?.map((b) => b.brand) || []
  const ua = navigator.userAgent
  if (brands.includes('Microsoft Edge') || /Edg\//.test(ua)) return 'edge'
  if (brands.includes('Google Chrome') || brands.includes('Chromium') || /Chrome\//.test(ua)) return 'chrome'
  return 'other'
}

function CopyAddress({ text }) {
  const [ok, setOk] = useState(false)
  return (
    <button type="button"
      onClick={async () => { try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500) } catch { /* */ } }}
      className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs hover:bg-slate-50">
      {ok ? 'copiado!' : text}
    </button>
  )
}

export default function InstallExtension({ compact = false }) {
  const browser = detectBrowser()
  const storeUrl = browser === 'edge' ? STORE.edge || STORE.chrome : STORE.chrome
  const storeName = browser === 'edge' && STORE.edge ? 'Edge Add-ons' : 'Chrome Web Store'
  const extPage = browser === 'edge' ? 'edge://extensions' : 'chrome://extensions'

  if (browser === 'other') {
    return (
      <p className="text-sm text-slate-600">
        A extensão funciona no <strong>Google Chrome</strong> e no <strong>Microsoft Edge</strong>. Abra o Me Recruta num deles para instalar.
      </p>
    )
  }

  const connectBtn = (
    <button type="button" onClick={() => window.location.reload()}
      className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50">
      Já instalei — conectar
    </button>
  )

  if (storeUrl) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <a href={storeUrl} target="_blank" rel="noreferrer"
          className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700">
          Instalar extensão ({storeName})
        </a>
        {connectBtn}
        {!compact && <span className="text-slate-500">Na loja, clique em “Usar no {browser === 'edge' ? 'Edge' : 'Chrome'}”; depois volte aqui.</span>}
      </div>
    )
  }

  return (
    <div className="space-y-3 text-sm text-slate-700">
      <div className="flex flex-wrap items-center gap-3">
        <a href={DOWNLOAD_URL} download
          className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700">
          Baixar extensão (.zip)
        </a>
        {connectBtn}
      </div>
      <ol className="list-decimal space-y-1.5 pl-5">
        <li>Descompacte o arquivo numa pasta que você vai manter (por exemplo, Documentos\me-recruta-extensao). Não apague essa pasta depois.</li>
        <li>Na barra de endereço, abra <CopyAddress text={extPage} /> (clique para copiar e cole na barra).</li>
        <li>Ative o <strong>Modo do desenvolvedor</strong>, no canto da página.</li>
        <li>Clique em <strong>Carregar sem compactação</strong> e escolha a pasta descompactada.</li>
        <li>Volte aqui e clique em <strong>Já instalei — conectar</strong>.</li>
      </ol>
      {!compact && (
        <p className="text-xs text-slate-500">
          {`Em breve a extensão estará na ${browser === 'edge' ? 'loja do Edge' : 'Chrome Web Store'} e a instalação será com um clique.`}
        </p>
      )}
    </div>
  )
}
