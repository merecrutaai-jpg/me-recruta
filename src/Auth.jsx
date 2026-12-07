import { useState } from 'react'
import { supabase } from './supabase'

// Login por e-mail: senha ou link de acesso. Google/LinkedIn entram depois (precisam de app OAuth configurado).
export default function Auth() {
  const [mode, setMode] = useState('entrar') // entrar | criar | link
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(() => (sessionStorage.getItem('mr:sessionLost') ? { type: 'info', text: 'Sua sessão terminou (ela expira se ficar muito tempo sem uso ou se a conta sair de todos os aparelhos). Entre de novo: seus dados e a extensão continuam como estavam.' } : { type: '', text: '' }))

  const redirect = window.location.origin + window.location.pathname

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setMsg({ type: '', text: '' })
    try {
      if (mode === 'link') {
        const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } })
        if (error) throw error
        setMsg({ type: 'ok', text: 'Enviamos um link de acesso para o seu e-mail. Abra-o neste navegador.' })
      } else if (mode === 'criar') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirect } })
        if (error) throw error
        if (!data.session) setMsg({ type: 'ok', text: 'Conta criada. Confirme pelo link que enviamos ao seu e-mail.' })
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      }
    } catch (err) {
      const t = String(err?.message || '')
      setMsg({ type: 'err', text:
        /invalid login/i.test(t) ? 'E-mail ou senha incorretos.'
        : /not confirmed/i.test(t) ? 'Confirme seu e-mail pelo link que enviamos antes de entrar.'
        : /rate limit|too many/i.test(t) ? 'Muitas tentativas. Aguarde alguns minutos.'
        : /already registered/i.test(t) ? 'Este e-mail já tem conta. Use “Entrar”.'
        : /password/i.test(t) ? 'A senha precisa ter pelo menos 6 caracteres.'
        : 'Não foi possível concluir agora. Tente de novo.' })
    } finally { setBusy(false) }
  }

  const field = 'w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-slate-900'
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 px-4 py-10 text-slate-800">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold">Me Recruta</h1>
        <p className="mt-1 text-sm text-slate-500">Sua busca de emprego no LinkedIn, Catho, Gupy, Indeed e Sólides, com os seus dados.</p>

        <div className="mt-6 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 text-sm font-medium">
          {[['entrar', 'Entrar'], ['criar', 'Criar conta'], ['link', 'Link por e-mail']].map(([k, l]) => (
            <button key={k} onClick={() => { setMode(k); setMsg({ type: '', text: '' }) }}
              className={`rounded-md py-2 ${mode === k ? 'bg-white shadow-sm' : 'text-slate-500'}`}>{l}</button>
          ))}
        </div>

        <form onSubmit={submit} className="mt-6 space-y-4">
          <label className="block text-sm"><span className="mb-1 block font-medium text-slate-600">E-mail</span>
            <input type="email" required autoComplete="email" className={field} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {mode !== 'link' && (
            <label className="block text-sm"><span className="mb-1 block font-medium text-slate-600">Senha</span>
              <input type="password" required minLength={6} autoComplete={mode === 'criar' ? 'new-password' : 'current-password'}
                className={field} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          )}
          <button disabled={busy} className="w-full rounded-lg bg-slate-900 py-2.5 font-medium text-white disabled:opacity-50">
            {busy ? 'Aguarde…' : mode === 'criar' ? 'Criar conta' : mode === 'link' ? 'Enviar link de acesso' : 'Entrar'}
          </button>
        </form>

        {msg.text && <p className={`mt-4 text-sm ${msg.type === 'err' ? 'text-red-600' : 'text-emerald-700'}`}>{msg.text}</p>}
        <p className="mt-6 text-xs text-slate-400">
          Ao continuar, você concorda com a <a href="./privacidade.html" className="underline">política de privacidade</a>.
          Nunca pedimos as senhas do LinkedIn, Catho, Gupy, Indeed ou Sólides.
        </p>
      </div>
    </div>
  )
}
