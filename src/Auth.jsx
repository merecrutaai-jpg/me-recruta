import { useState } from 'react'
import { supabase } from './supabase'
import { PIPO } from './mascote'

// Login por e-mail: senha ou link de acesso. Google/LinkedIn entram depois (precisam de app OAuth configurado).
export default function Auth({ initialMode, onDone, onBack }) {
  const [mode, setMode] = useState(initialMode || 'entrar') // entrar | criar | link | recuperar | nova-senha
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(() => (sessionStorage.getItem('mr:sessionLost') ? { type: 'info', text: 'Sua sessão terminou (ela expira se ficar muito tempo sem uso ou se a conta sair de todos os aparelhos). Entre de novo: seus dados e a extensão continuam como estavam.' } : { type: '', text: '' }))

  const redirect = window.location.origin + window.location.pathname

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setMsg({ type: '', text: '' })
    try {
      if (mode === 'recuperar') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirect })
        if (error) throw error
        setMsg({ type: 'ok', text: 'Enviamos um link para redefinir a senha para o seu e-mail. Ele vale por pouco tempo: abra-o neste navegador.' })
      } else if (mode === 'nova-senha') {
        const { error } = await supabase.auth.updateUser({ password })
        if (error) throw error
        setMsg({ type: 'ok', text: 'Senha alterada. Você já pode entrar com a nova senha.' })
        if (onDone) setTimeout(onDone, 1200)
      } else if (mode === 'link') {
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
  const submitLabel = busy ? 'Aguarde…'
    : mode === 'criar' ? 'Criar conta'
    : mode === 'link' ? 'Enviar link de acesso'
    : mode === 'recuperar' ? 'Enviar link de recuperação'
    : mode === 'nova-senha' ? 'Salvar nova senha'
    : 'Entrar'
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 px-4 py-10 text-slate-800">
      <div className="w-full max-w-md">
        {onBack && (
          <button type="button" onClick={onBack} className="mb-4 text-sm text-sky-700 underline">← Voltar para a página inicial</button>
        )}
        {/* Pipo acenando oi — o mascote recebe quem chega para entrar. */}
        {(mode === 'entrar' || mode === 'criar' || mode === 'link') && (
          <div className="mb-4 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <img src={PIPO.oi} alt="Pipo, o aviãozinho de currículos, acenando oi" className="h-16 w-16 shrink-0 rounded-full object-cover" />
            <p className="text-sm text-slate-600"><strong className="text-slate-800">Oi! Eu sou o Pipo,</strong> seu aviãozinho de currículos. Entra que eu já deixo tudo pronto pra você voar. ✈️</p>
          </div>
        )}
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-bold">Me Recruta</h1>
          <p className="mt-1 text-sm text-slate-500">Sua busca de emprego no LinkedIn, Catho, Gupy, Indeed e Sólides, com os seus dados.</p>

          {mode === 'recuperar' && <p className="mt-4 text-sm font-medium">Esqueci minha senha — enviamos um link para o seu e-mail.</p>}
          {mode === 'nova-senha' && <p className="mt-4 text-sm font-medium">Defina uma nova senha (mínimo 6 caracteres).</p>}

          {(mode === 'entrar' || mode === 'criar' || mode === 'link') && (
            <div className="mt-6 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 text-sm font-medium">
              {[['entrar', 'Entrar'], ['criar', 'Criar conta'], ['link', 'Link por e-mail']].map(([k, l]) => (
                <button key={k} type="button" onClick={() => { setMode(k); setMsg({ type: '', text: '' }) }}
                  className={`rounded-md py-2 ${mode === k ? 'bg-white shadow-sm' : 'text-slate-500'}`}>{l}</button>
              ))}
            </div>
          )}

          <form onSubmit={submit} className="mt-6 space-y-4">
            {mode !== 'nova-senha' && (
              <label className="block text-sm"><span className="mb-1 block font-medium text-slate-600">E-mail</span>
                <input type="email" required autoComplete="email" className={field} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            )}
            {mode !== 'link' && mode !== 'recuperar' && (
              <label className="block text-sm"><span className="mb-1 block font-medium text-slate-600">{mode === 'nova-senha' ? 'Nova senha' : 'Senha'}</span>
                <input type="password" required minLength={6} autoComplete={mode === 'criar' ? 'new-password' : mode === 'nova-senha' ? 'new-password' : 'current-password'}
                  className={field} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            )}
            <button disabled={busy} className="w-full rounded-lg bg-slate-900 py-2.5 font-medium text-white disabled:opacity-50">
              {submitLabel}
            </button>
          </form>

          {mode === 'entrar' && (
            <button type="button" onClick={() => { setMode('recuperar'); setMsg({ type: '', text: '' }) }} className="mt-3 text-sm text-sky-700 underline">
              Esqueci minha senha
            </button>
          )}
          {(mode === 'recuperar' || mode === 'nova-senha') && (
            <button type="button" onClick={() => { setMode('entrar'); setMsg({ type: '', text: '' }) }} className="mt-3 text-sm text-sky-700 underline">
              Voltar para entrar
            </button>
          )}

          {msg.text && <p className={`mt-4 text-sm ${msg.type === 'err' ? 'text-red-600' : 'text-emerald-700'}`}>{msg.text}</p>}
          <p className="mt-6 text-xs text-slate-400">
            Ao continuar, você concorda com a <a href="./privacidade.html" className="underline">política de privacidade</a>.
            Nunca pedimos as senhas do LinkedIn, Catho, Gupy, Indeed ou Sólides.
            Precisa de ajuda? Escreva para <a href="mailto:merecrutaai@gmail.com" className="underline">merecrutaai@gmail.com</a>.
          </p>
        </div>

        {/* Apresentação pública do produto (Fase 0): fica ABAIXO do login, para o
            formulário continuar visível sem rolar — inclusive no celular. */}
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          <h2 className="text-base font-semibold text-slate-800">O que é o Me Recruta?</h2>
          <p className="mt-1">Um copiloto gratuito de busca de emprego. Ele adapta o seu currículo a cada plataforma e organiza suas candidaturas — sem inventar habilidades.</p>
          <ol className="mt-3 list-decimal space-y-1 pl-5">
            <li><strong className="text-slate-800">Cadastre seu currículo</strong> — ele é a fonte da verdade de tudo.</li>
            <li><strong className="text-slate-800">Receba o kit de cada vaga</strong> — currículo adaptado e respostas prontas para copiar.</li>
            <li><strong className="text-slate-800">Candidate-se na plataforma</strong> — abra a vaga, anexe o currículo e envie.</li>
          </ol>
          <p className="mt-3">Grátis, sem instalar nada para começar. A extensão do navegador é opcional e só acelera o envio automático.</p>
        </section>
      </div>
    </div>
  )
}
