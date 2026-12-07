import { useEffect, useState } from 'react'
import InstallExtension, { detectBrowser } from './InstallExtension'

const DISMISS_KEY = 'mr:extBannerDismissedAt'
const DISMISS_DAYS = 7

// Detecta a extensão pela ponte (content/bridge.js responde "pong").
export function useExtensionPresence(timeoutMs = 1500) {
  const [state, setState] = useState('checking') // checking | installed | missing
  useEffect(() => {
    let done = false
    const onMsg = (e) => {
      if (e.source !== window || e.origin !== window.location.origin) return
      if (e.data?.source === 'er-ext' && e.data.type === 'pong') { done = true; setState('installed') }
    }
    window.addEventListener('message', onMsg)
    window.postMessage({ source: 'er-app', type: 'ping' }, window.location.origin)
    const t = setTimeout(() => { if (!done) setState('missing') }, timeoutMs)
    return () => { window.removeEventListener('message', onMsg); clearTimeout(t) }
  }, [timeoutMs])
  return state
}

function recentlyDismissed() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0)
    return at && Date.now() - at < DISMISS_DAYS * 86400000
  } catch { return false }
}

// Card no topo do site quando a extensão não está instalada. Pode ser fechado (volta em 7 dias).
export default function ExtensionBanner() {
  const presence = useExtensionPresence()
  const [hidden, setHidden] = useState(recentlyDismissed)
  const [open, setOpen] = useState(false)

  if (presence !== 'missing' || hidden) return null
  const unsupported = detectBrowser() === 'other'

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())) } catch { /* */ }
    setHidden(true)
  }

  return (
    <div role="region" aria-label="Instalar extensão" className="border-b border-emerald-200 bg-emerald-50 text-emerald-950">
      <div className="mx-auto max-w-6xl px-6 py-3">
        <div className="flex items-start gap-3">
          <span aria-hidden className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-900 text-sm font-extrabold text-emerald-400">M</span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">A extensão Me Recruta não está instalada neste navegador.</p>
            <p className="text-emerald-900/80">
              {unsupported
                ? 'Ela funciona no Google Chrome e no Microsoft Edge — e é opcional: sem ela você continua usando o painel, a fila e os currículos adaptados.'
                : 'Com ela, o painel mostra em quais plataformas você está logado e preenche seus perfis com os seus dados. Ela é opcional — o envio automático é o único recurso que precisa dela.'}
            </p>
            {!unsupported && (
              <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
                className="mt-2 rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-700">
                {open ? 'Ocultar instruções' : 'Instalar extensão'}
              </button>
            )}
          </div>
          <button type="button" onClick={dismiss} aria-label="Fechar aviso"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-lg text-emerald-900/70 hover:bg-emerald-100">×</button>
        </div>
        {open && <div className="mt-3 rounded-xl border border-emerald-200 bg-white p-4"><InstallExtension compact /></div>}
      </div>
    </div>
  )
}
