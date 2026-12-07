import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { applyItems, itemLines } from './reconcile'

// Quando uma plataforma é conectada (login detectado pela extensão), lê o perfil completo,
// compara com o currículo base e pergunta o que trazer para o currículo.
export const RECONCILE_PLATFORMS = { linkedin: 'LinkedIn', catho: 'Catho' }
const KIND = { experiencia: 'Experiências profissionais', formacao: 'Formação', curso: 'Cursos e certificações', idioma: 'Idiomas' }

async function compare(resume, sections, platform) {
  const { data } = await supabase.auth.getSession()
  const res = await fetch('/api/reconcile', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token || ''}` },
    body: JSON.stringify({ resume, sections, platform }),
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error === 'ia_falhou' ? 'A IA não respondeu agora (limite diário gratuito?). Tente mais tarde.' : out.error === 'perfil_vazio' ? 'Não consegui ler o perfil.' : 'Falha ao comparar.')
  return { items: out.items || [], partial: out.partial || [] }
}

export default function ReconcileWatcher({ ext, prefs, setPrefs, resume, setResume }) {
  const [job, setJob] = useState(null) // {platform, phase:'lendo'|'escolher'|'erro', items, sel:Set, error}
  const started = useRef(new Set())

  const run = async (platform, manual) => {
    if (job && job.phase === 'lendo') return
    setJob({ platform, phase: 'lendo', manual })
    try {
      const prof = await ext.profileFull(platform)
      if (!prof?.sections) throw new Error(prof?.error || 'A extensão não respondeu. Confira se você está logada na plataforma.')
      const ignored = new Set(prefs.reconcileIgnored?.[platform] || [])
      const { items: all, partial } = await compare(resume, prof.sections, platform)
      const items = all.filter((i) => manual || !ignored.has(i.id))
      if (!items.length && partial.length) throw new Error(`não consegui ler: ${partial.join(', ')}. Tente de novo em alguns minutos.`)
      if (!items.length) {
        setPrefs((p) => ({ ...p, reconciled: { ...(p.reconciled || {}), [platform]: new Date().toISOString() } }))
        setJob(manual ? { platform, phase: 'igual' } : null)
        return
      }
      setJob({ platform, phase: 'escolher', items, partial, sel: new Set(items.filter((i) => i.status === 'novo').map((i) => i.id)) })
    } catch (e) { setJob({ platform, phase: 'erro', error: e.message }) }
  }

  // Dispara sozinho na 1ª vez que cada plataforma aparece logada.
  useEffect(() => {
    if (!ext.installed || !resume.trim()) return
    for (const p of Object.keys(RECONCILE_PLATFORMS)) {
      if (ext.status?.[p]?.logged && !prefs.reconciled?.[p] && !started.current.has(p)) { started.current.add(p); run(p, false); break }
    }
  }, [ext.installed, ext.status, prefs.reconciled]) // eslint-disable-line react-hooks/exhaustive-deps

  // Botão "Comparar com meu currículo" no cartão da plataforma.
  useEffect(() => {
    const on = (e) => run(e.detail, true)
    window.addEventListener('mr:reconcile', on)
    return () => window.removeEventListener('mr:reconcile', on)
  })

  if (!job) return null
  const name = RECONCILE_PLATFORMS[job.platform]
  const close = () => {
    setPrefs((p) => ({ ...p, reconciled: { ...(p.reconciled || {}), [job.platform]: new Date().toISOString() } }))
    setJob(null)
  }

  if (job.phase === 'lendo') {
    return <div className="fixed bottom-4 right-4 z-40 max-w-sm rounded-xl border border-sky-200 bg-white p-4 text-sm text-sky-800 shadow-lg">Lendo seu perfil do {name} para comparar com o currículo base… (leva até 1 minuto; nada é alterado no {name})</div>
  }
  if (job.phase === 'erro' || job.phase === 'igual') {
    return (
      <div className={`fixed bottom-4 right-4 z-40 max-w-sm rounded-xl border bg-white p-4 text-sm shadow-lg ${job.phase === 'erro' ? 'border-red-200 text-red-800' : 'border-emerald-200 text-emerald-800'}`}>
        {job.phase === 'erro' ? `Não consegui comparar com o ${name}: ${job.error}` : job.done ? `✓ ${job.done} item(ns) do ${name} adicionados ao currículo base.` : `✓ Seu currículo base já tem tudo o que está no ${name}.`}
        <button onClick={() => setJob(null)} className="ml-2 underline">Fechar</button>
      </div>
    )
  }

  const toggle = (id) => setJob((j) => { const sel = new Set(j.sel); sel.has(id) ? sel.delete(id) : sel.add(id); return { ...j, sel } })
  const save = () => {
    const chosen = job.items.filter((i) => job.sel.has(i.id))
    if (chosen.length) setResume(applyItems(resume, chosen))
    const skipped = job.items.filter((i) => !job.sel.has(i.id)).map((i) => i.id)
    setPrefs((p) => ({
      ...p,
      reconciled: { ...(p.reconciled || {}), [job.platform]: new Date().toISOString() },
      reconcileIgnored: { ...(p.reconcileIgnored || {}), [job.platform]: [...new Set([...(p.reconcileIgnored?.[job.platform] || []), ...skipped])] },
    }))
    setJob({ platform: job.platform, phase: 'igual', done: chosen.length })
  }
  const groups = Object.keys(KIND).map((k) => [k, job.items.filter((i) => i.kind === k)]).filter(([, l]) => l.length)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={`Divergências com o ${name}`}>
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
        <header className="border-b border-slate-200 p-5">
          <h2 className="text-lg font-semibold">O seu {name} tem informações que não estão no currículo base</h2>
          {job.partial?.length > 0 && <p className="mb-1 text-sm text-amber-700">Não consegui ler agora: {job.partial.join(', ')}. Use “Comparar com meu currículo” no cartão do {name} mais tarde para ver o resto.</p>}
          <p className="text-sm text-slate-500">Marque o que você quer trazer para o currículo base. Ele é a fonte usada para ajustar as outras plataformas. O que você não marcar não será perguntado de novo.</p>
        </header>
        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          {groups.map(([k, list]) => (
            <section key={k}>
              <h3 className="mb-2 font-semibold text-slate-700">{KIND[k]}</h3>
              <ul className="space-y-2">
                {list.map((i) => {
                  const [head, ...rest] = itemLines(i)
                  return (
                    <li key={i.id}>
                      <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                        <input type="checkbox" className="mt-1 h-4 w-4 accent-slate-900" checked={job.sel.has(i.id)} onChange={() => toggle(i.id)} />
                        <span className="min-w-0">
                          <span className={`mr-2 rounded px-1.5 py-0.5 text-xs font-medium ${i.status === 'novo' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                            {i.status === 'novo' ? 'Não está no currículo' : `Diferente: ${i.diffs.join(' e ')}`}
                          </span>
                          <span className="font-medium">{head}</span>
                          {rest[0] && <span className="block text-slate-500">{rest[0]}</span>}
                          {i.status === 'diferente' && i.resumeText && <span className="block text-xs text-slate-400">No currículo: “…{i.resumeText.trim()}…” — se marcar, passa a valer a versão do {name}.</span>}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 p-4">
          <button onClick={() => setJob((j) => ({ ...j, sel: new Set(j.items.map((x) => x.id)) }))} className="text-sm text-sky-700 underline">Marcar todos</button>
          <div className="flex gap-2">
            <button onClick={close} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium">Agora não</button>
            <button onClick={save} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white">Adicionar {job.sel.size || ''} ao currículo base</button>
          </div>
        </footer>
      </div>
    </div>
  )
}
