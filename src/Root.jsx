import { useEffect, useState } from 'react'
import App from './App'
import Auth from './Auth'
import Landing from './Landing'
import ExtensionBanner from './ExtensionBanner'
import { isMobileApp } from './isMobileApp'
import { supabase, initStore } from './supabase'

// Sem Supabase configurado (ex.: rodando local sem .env), o painel abre em modo local.
export default function Root() {
  const [session, setSession] = useState(undefined)
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState('')
  const [recovery, setRecovery] = useState(false)
  // Página inicial pública antes do login (Landing + Pipo): null mostra a
  // Landing; 'entrar' | 'criar' abre o Auth no modo escolhido.
  const [authMode, setAuthMode] = useState(null)

  useEffect(() => {
    if (!supabase) { initStore(null).then(() => setReady(true)); return }
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      // Link de recuperação de senha: mostra o formulário de nova senha, não o painel.
      if (e === 'PASSWORD_RECOVERY') { setRecovery(true); setSession(s); return }
      // Sessão que caiu sem a pessoa clicar em "Sair" (expirou ou foi encerrada): avisa na tela de entrada.
      if (e === 'SIGNED_OUT' && !sessionStorage.getItem('mr:signingOut')) sessionStorage.setItem('mr:sessionLost', '1')
      if (e === 'SIGNED_IN') { sessionStorage.removeItem('mr:sessionLost'); setRecovery(false) }
      sessionStorage.removeItem('mr:signingOut')
      setSession(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const userId = session?.user?.id
  useEffect(() => {
    if (!supabase || !userId) return
    setReady(false); setErr('')
    initStore(userId).then(() => setReady(true)).catch(() => setErr('Não foi possível carregar seus dados. Verifique a conexão e recarregue.'))
  }, [userId])

  let page = null
  if (!supabase) page = ready ? <App /> : null
  else if (session === undefined) page = null
  else if (recovery) page = <Auth initialMode="nova-senha" onDone={() => setRecovery(false)} />
  else if (!session) page = authMode
    ? <Auth key={authMode} initialMode={authMode} onBack={() => setAuthMode(null)} />
    : <Landing onEnter={() => setAuthMode('entrar')} onCreate={() => setAuthMode('criar')} />
  else if (err) page = <p className="p-8 text-red-600">{err}</p>
  else if (!ready) page = <p className="p-8 text-slate-500">Carregando seus dados…</p>
  else page = <App key={userId} user={session.user} onSignOut={() => { sessionStorage.setItem('mr:signingOut', '1'); return supabase.auth.signOut({ scope: 'local' }) }} />
  // O aviso da extensão só aparece para quem já entrou: na tela de login ele
  // empurrava o formulário para baixo da dobra (Fase 0). No celular ou com o
  // app instalado ele nem aparece: lá o fluxo é o Modo Muse, não a extensão.
  return (
    <>
      {session && !recovery && !isMobileApp() && <ExtensionBanner />}
      {page}
    </>
  )
}
