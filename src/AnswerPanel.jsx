import { useState } from 'react'
import { supabase } from './supabase'
import { cleanText } from './text'
import { acceptedModes, modeLabel } from './workModes'

// Mesma normalização da extensão (chave do banco de respostas).
export const qkey = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

export const facts = (prefs) => ({
  city: prefs.city || '', workModes: acceptedModes(prefs).map((m) => modeLabel([m])),
  salary: prefs.salaryText || (prefs.salMin ? `a partir de R$ ${prefs.salMin}` : 'a combinar'), availability: prefs.availability || '',
})

const CONF = { alta: 'bg-emerald-100 text-emerald-800', parcial: 'bg-amber-100 text-amber-800', nenhuma: 'bg-slate-100 text-slate-600' }

// Responder um questionário: sugestões com evidência do currículo/Configurações; a pessoa revisa e envia.
export default function AnswerPanel({ item, prefs, setPrefs, resume, onSend, onClose }) {
  const bank = prefs.answerBank || {}
  const [ans, setAns] = useState(() => Object.fromEntries(item.questions.map((q) => [q.id, item.answers?.[q.id] || bank[qkey(q.label)] || (q.sensitive ? '' : q.prefilled) || ''])))
  const [sug, setSug] = useState({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [save, setSave] = useState(true)

  const suggest = async () => {
    setErr(''); setBusy(true)
    try {
      const { data } = await supabase.auth.getSession()
      const res = await fetch('/api/answers', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token || ''}` },
        body: JSON.stringify({ resume, prefs: facts(prefs), job: `${item.title} ${item.company || ''}`, questions: item.questions.filter((q) => !q.sensitive && !q.idDoc) }),
      })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(out.error === 'ia_falhou' ? 'A IA não respondeu agora. Tente de novo em instantes ou responda você mesma.' : 'Falha ao sugerir respostas.')
      setSug(Object.fromEntries(out.respostas.map((r) => [r.id, r])))
      setAns((a) => Object.fromEntries(item.questions.map((q) => [q.id, a[q.id] || out.respostas.find((r) => r.id === q.id)?.resposta || ''])))
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  const missing = item.questions.filter((q) => !String(ans[q.id] || '').trim() || (q.min && String(ans[q.id]).trim().length < q.min))
  const send = () => {
    if (save) setPrefs((p) => ({ ...p, answerBank: { ...(p.answerBank || {}), ...Object.fromEntries(item.questions.filter((q) => !q.idDoc).map((q) => [qkey(q.label), String(ans[q.id]).trim()])) } }))
    onSend(Object.fromEntries(item.questions.map((q) => [q.id, String(ans[q.id]).trim()])))
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Responder questionário">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
        <header className="border-b border-slate-200 p-5">
          <h3 className="text-lg font-semibold">Questionário da vaga</h3>
          <p className="text-sm text-slate-500"><a href={item.url} target="_blank" rel="noreferrer" className="text-sky-700 underline">{item.title}</a>{item.company ? ` — ${item.company}` : ''}. Responda com a verdade: o sistema só sugere o que encontra no seu currículo base (com o LinkedIn) e nas Configurações.</p>
          <button onClick={suggest} disabled={busy} className="mt-3 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium disabled:opacity-50">{busy ? 'Procurando no currículo…' : 'Sugerir respostas pelo currículo e LinkedIn'}</button>
          {err && <p className="mt-2 text-sm text-red-700">{err}</p>}
        </header>
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          {item.questions.map((q) => {
            const s = sug[q.id]
            return (
              <div key={q.id}>
                <label className="mb-1 block font-medium text-slate-700" htmlFor={`a-${q.id}`}>{cleanText(q.label)}
                  {q.prefilled && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">o site já tinha preenchido “{q.prefilled}” (de uma candidatura antiga): confira</span>}
                  {q.idDoc && <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 text-xs font-medium text-rose-800">dado pessoal: só você responde, não é guardado</span>}
                  {!q.idDoc && q.sensitive && <span className="ml-2 rounded bg-violet-100 px-1.5 py-0.5 text-xs font-medium text-violet-800">dado pessoal: só você responde</span>}</label>
                {q.kind === 'multipla' && q.options?.length ? (
                  <div className="flex flex-wrap gap-2">{q.options.map((o) => {
                    const cur = String(ans[q.id] || '').split(/\s*;\s*/).filter(Boolean), on = cur.includes(o)
                    return <label key={o} className={`flex items-center gap-1 rounded border px-2 py-1 ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300'}`}>
                      <input type="checkbox" className="sr-only" checked={on} onChange={() => setAns({ ...ans, [q.id]: (on ? cur.filter((x) => x !== o) : [...cur, o]).join('; ') })} />{o}</label>
                  })}</div>
                ) : q.options?.length ? (
                  <select id={`a-${q.id}`} value={ans[q.id]} onChange={(e) => setAns({ ...ans, [q.id]: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2">
                    <option value="">Escolha…</option>{q.options.map((o) => <option key={o}>{o}</option>)}
                  </select>
                ) : (
                  <textarea id={`a-${q.id}`} rows={q.kind === 'numero' ? 1 : 3} maxLength={q.max || 500} value={ans[q.id]} onChange={(e) => setAns({ ...ans, [q.id]: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-slate-900" placeholder={q.min ? `Mínimo ${q.min} caracteres` : ''} />
                )}
                {s && (
                  <p className="mt-1 text-xs">
                    <span className={`mr-1 rounded px-1.5 py-0.5 font-medium ${CONF[s.confianca]}`}>{s.confianca === 'nenhuma' ? 'Sem base no currículo: responda você' : s.confianca === 'alta' ? 'Base no ' + s.fonte : 'Base parcial no ' + s.fonte}</span>
                    {s.evidencia && <span className="text-slate-500">“{s.evidencia}”</span>}
                    {s.alerta?.length > 0 && <span className="block text-amber-700">Confira: {s.alerta.join(', ')} não aparece no currículo.</span>}
                  </p>
                )}
                {!s && bank[qkey(q.label)] && <p className="mt-1 text-xs text-slate-500">Resposta do seu banco de respostas.</p>}
              </div>
            )
          })}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 p-4">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} className="h-4 w-4 accent-slate-900" />Usar estas respostas em perguntas iguais (banco de respostas; documentos e data de nascimento nunca são guardados)</label>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium">Agora não</button>
            <button disabled={missing.length > 0} onClick={send} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{missing.length ? `Faltam ${missing.length}` : 'Enviar candidatura com estas respostas'}</button>
          </div>
        </footer>
      </div>
    </div>
  )
}
