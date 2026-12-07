import { useEffect, useState } from 'react'
import { supabase, useStored } from './supabase'
import { buildCathoPlan } from './cathoPlan'
import { focusRole } from './linkedinAdvice'

export const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return String(h) }

export async function structure(resume) {
  const { data } = await supabase.auth.getSession()
  const res = await fetch('/api/structure', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token || ''}` },
    body: JSON.stringify({ resume }),
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error === 'ia_falhou' ? 'A IA não respondeu agora (limite diário gratuito?). Tente mais tarde.' : out.error === 'login_necessario' ? 'Sessão expirada: saia e entre de novo.' : 'Falha ao ler o currículo.')
  return out
}

export default function CathoPanel({ ext, prefs, setPrefs, skills, resume }) {
  const [cache, setCache] = useStored('er.resumeStructure', null)
  const [catho, setCatho] = useState(ext.snapshots?.catho?.resume || null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const job = ext.cathoJob
  const auto = !!prefs.cathoAuto
  const removeExtra = !!prefs.cathoRemoveExtra

  // Acompanha o ajuste em andamento.
  useEffect(() => {
    if (!job?.running) return
    const t = setInterval(() => ext.cathoJobGet(), 2000)
    return () => clearInterval(t)
  }, [job?.running]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (job?.after?.id) setCatho(job.after) }, [job?.finishedAt]) // eslint-disable-line react-hooks/exhaustive-deps

  const structured = cache?.hash === hash(resume) ? cache.data : null
  const plan = structured && catho?.id ? buildCathoPlan(structured, catho, { goal: focusRole(prefs), removeExtra, skills: skills.confirmed.filter((s) => !/[()]/.test(s)).slice(0, 40) }) : null

  const compare = async (andApply) => {
    setErr('')
    try {
      let s = structured
      if (!s) { setBusy('Organizando seu currículo base…'); s = await structure(resume); setCache({ hash: hash(resume), data: s }) }
      setBusy('Lendo seu currículo na Catho…')
      const c = await ext.cathoRead()
      if (!c?.id) throw new Error(c?.error === 'faça login na Catho' ? 'Entre na Catho primeiro (botão Abrir login no Painel).' : 'Não consegui ler o currículo na Catho.')
      setCatho(c)
      const p = buildCathoPlan(s, c, { goal: focusRole(prefs), removeExtra, skills: skills.confirmed.filter((x) => !/[()]/.test(x)).slice(0, 40) })
      if (andApply && p.steps.length) await run(p)
    } catch (e) { setErr(e.message) }
    setBusy('')
  }

  const run = async (p = plan) => {
    if (!p?.steps.length) return
    const r = await ext.cathoApply(p.steps)
    if (!r?.ok) setErr(r?.error || 'A extensão não respondeu.')
    await ext.cathoJobGet()
  }

  // Modo automático: ao abrir, compara e ajusta sozinho se houver diferença.
  useEffect(() => { if (auto && ext.installed && resume.trim() && !job?.running) compare(true) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Currículo na Catho × currículo base</h3>
        <button disabled={!!busy || job?.running} onClick={() => compare(false)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium disabled:opacity-50">
          {catho ? 'Comparar de novo' : 'Comparar agora'}
        </button>
      </div>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-slate-900" checked={auto} onChange={(e) => setPrefs((p) => ({ ...p, cathoAuto: e.target.checked }))} />
        <span>Ajustar sozinho: sempre que eu abrir este painel, deixar a Catho igual ao currículo base, sem me perguntar.</span></label>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-slate-900" checked={removeExtra} onChange={(e) => setPrefs((p) => ({ ...p, cathoRemoveExtra: e.target.checked }))} />
        <span>Remover da Catho experiências e formações que não estão no currículo base.</span></label>

      {busy && <p className="text-sky-700">{busy}</p>}
      {err && <p className="text-red-700">{err}</p>}

      {job?.running && <p className="text-sky-700">Ajustando na Catho ({job.done}/{job.total}): {job.current}</p>}
      {job && !job.running && job.results?.length > 0 && (
        <div className="rounded-lg bg-slate-50 p-3">
          <p className="font-medium">Último ajuste ({new Date(job.finishedAt).toLocaleString('pt-BR')}): {job.results.filter((r) => r.ok).length} de {job.total} feitos</p>
          <ul className="mt-1 space-y-0.5">{job.results.map((r, i) => <li key={i} className={r.ok ? 'text-emerald-700' : 'text-red-700'}>{r.ok ? '✓' : '✗'} {r.label}{r.error ? ` — ${r.error}` : ''}</li>)}</ul>
        </div>
      )}

      {plan && !job?.running && (
        <div className="space-y-2">
          {plan.steps.length ? (
            <>
              <p className="font-medium">A Catho está diferente do currículo em {plan.steps.length} ponto(s):</p>
              <ul className="list-disc space-y-0.5 pl-5">{plan.steps.map((s) => <li key={s.label}>{s.label}</li>)}</ul>
              <button onClick={() => run()} className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white">Ajustar na Catho</button>
            </>
          ) : <p className="text-emerald-700">✓ A Catho está de acordo com o currículo base.</p>}
          {plan.keep.length > 0 && <p className="text-amber-700">Mantido (não está no currículo base): {plan.keep.join('; ')}.</p>}
          {plan.dropped.length > 0 && <p className="text-xs text-slate-500">Não consegui confirmar no texto do currículo e deixei de fora: {plan.dropped.join('; ')}.</p>}
          <p className="text-xs text-slate-500">A Catho troca o cargo pelo nome do catálogo dela (às vezes no masculino); o cargo exato vai na primeira linha da descrição. Idiomas e pretensão salarial não estão no currículo base e não são alterados.</p>
        </div>
      )}
    </section>
  )
}
