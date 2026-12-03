import { useEffect, useState } from 'react'
import App from './App'
import Auth from './Auth'
import { supabase, initStore } from './supabase'

// Sem Supabase configurado (ex.: rodando local sem .env), o painel abre em modo local.
export default function Root() {
  const [session, setSession] = useState(undefined)
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!supabase) { initStore(null).then(() => setReady(true)); return }
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  const userId = session?.user?.id
  useEffect(() => {
    if (!supabase || !userId) return
    setReady(false); setErr('')
    initStore(userId).then(() => setReady(true)).catch(() => setErr('Não foi possível carregar seus dados. Verifique a conexão e recarregue.'))
  }, [userId])

  if (!supabase) return ready ? <App /> : null
  if (session === undefined) return null
  if (!session) return <Auth />
  if (err) return <p className="p-8 text-red-600">{err}</p>
  if (!ready) return <p className="p-8 text-slate-500">Carregando seus dados…</p>
  return <App key={userId} user={session.user} onSignOut={() => supabase.auth.signOut()} />
}
