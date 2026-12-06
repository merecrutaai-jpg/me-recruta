import { useMemo, useState } from 'react'
import { supabase, useStored } from './supabase'
import { focusRole } from './linkedinAdvice'

const fmt = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) } catch { return '' } }
const key = (s) => String(s || '').toLowerCase()

const ERRORS = {
  ia_nao_configurada: 'A IA ainda não foi ativada no site (Cloudflare → projeto me-recruta → Bindings → Workers AI).',
  login_necessario: 'Sua sessão expirou. Saia e entre de novo.',
  curriculo_vazio: 'Anexe o currículo antes de analisar.',
  lista_vazia: 'Não consegui ler suas competências do LinkedIn.',
  ia_falhou: 'A IA não respondeu agora (pode ser o limite diário gratuito). Tente mais tarde.',
}

// Análise e ajuste das competências do LinkedIn. Nada é aplicado sem a confirmação da pessoa.
export default function SkillsPanel({ ext, prefs, skills, setSkills, resume, snap }) {
  const [plan, setPlan] = useStored('er.skillsPlan', null)
  const [sel, setSel] = useStored('er.skillsSel', {})
  const [notes, setNotes] = useState('')
  const [step, setStep] = useState('idle') // idle | reading | analyzing | confirm
  const [err, setErr] = useState('')
  const [showKeep, setShowKeep] = useState(false)
  const focus = focusRole(prefs)
  const list = snap?.skillsList || []
  const job = ext.skillsJob

  const analyze = async (withNotes = '') => {
    setErr('')
    if (!supabase) { setErr('A análise com IA funciona no site publicado (me-recruta.pages.dev).'); return }
    let current = list
    if (!current.length || !withNotes) {
      setStep('reading')
      const r = await ext.readSkills()
      if (!r?.skills?.length) { setStep('idle'); setErr('Não consegui ler a lista de competências. Confirme que está logada no LinkedIn e tente de novo.'); return }
      current = r.skills
      await ext.refresh()
    }
    setStep('analyzing')
    const { data } = await supabase.auth.getSession()
    try {
      const res = await fetch('/api/skills', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token || ''}` },
        body: JSON.stringify({ resume, experience: snap?.experience || '', focus, linkedinSkills: current.map((s) => s.name), confirmed: skills.confirmed, notes: withNotes }),
      })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(ERRORS[out.error] || out.message || 'Falha na análise.')
      const next = { ...out, at: new Date().toISOString(), focus, notes: withNotes }
      setPlan(next)
      const s = {}
      next.remover.forEach((x) => { s[`r:${key(x.nome)}`] = true })
      next.adicionar.forEach((x) => { s[`a:${key(x.nome)}`] = true })
      setSel(s)
      setStep('idle')
    } catch (e) { setErr(e.message); setStep('idle') }
  }

  const toggle = (k) => setSel((s) => ({ ...s, [k]: !s[k] }))
  const chosen = useMemo(() => {
    if (!plan) return { remove: [], add: [], confirm: [] }
    const extraRemove = (plan.manter || []).filter((x) => sel[`r:${key(x.nome)}`])
    return {
      remove: [...plan.remover, ...extraRemove].filter((x) => sel[`r:${key(x.nome)}`]),
      add: plan.adicionar.filter((x) => sel[`a:${key(x.nome)}`]),
      confirm: plan.confirmar.filter((x) => sel[`c:${key(x.nome)}`]),
    }
  }, [plan, sel])
  const total = list.length - chosen.remove.length + chosen.add.length + chosen.confirm.length
  const overLimit = total > 100

  const apply = async () => {
    const editUrl = (name) => list.find((s) => key(s.name) === key(name))?.editUrl
    const payload = {
      remove: chosen.remove.map((x) => ({ name: x.nome, editUrl: editUrl(x.nome) })).filter((x) => x.editUrl),
      add: [...chosen.add, ...chosen.confirm].map((x) => ({ name: x.nome, roles: x.cargos || [] })),
    }
    if (chosen.confirm.length) {
      const known = new Set([...skills.confirmed].map(key))
      setSkills((s) => ({ ...s, confirmed: [...s.confirmed, ...chosen.confirm.map((x) => x.nome).filter((n) => !known.has(key(n)))] }))
    }
    const r = await ext.applySkills(payload)
    if (r?.error) setErr(r.error)
    setStep('idle')
  }

  const Row = ({ k, item, tone }) => (
    <li className="flex items-start gap-2 py-1.5">
      <input type="checkbox" className="mt-1 h-4 w-4 accent-slate-900" checked={!!sel[k]} onChange={() => toggle(k)} aria-label={item.nome} />
      <div className="min-w-0">
        <span className={`font-medium ${tone}`}>{item.nome}</span>
        {item.motivo && <span className="text-slate-500"> — {item.motivo}</span>}
        {item.cargos?.length > 0 && <div className="text-xs text-slate-400">Usada em: {item.cargos.join('; ')}</div>}
      </div>
    </li>
  )

  if (job?.running) {
    return (
      <section className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-4">
        <h3 className="font-semibold text-slate-800">Ajustando competências no LinkedIn…</h3>
        <div className="h-2 rounded-full bg-sky-100"><div className="h-2 rounded-full bg-sky-600" style={{ width: `${Math.round((job.done / Math.max(1, job.total)) * 100)}%` }} /></div>
        <p className="text-slate-600">{job.done} de {job.total}. {job.current}</p>
        <p className="text-xs text-slate-500">Uma aba do LinkedIn trabalha em segundo plano, com pausas entre cada mudança. Não feche o navegador.</p>
      </section>
    )
  }

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-slate-800">Competências: o que deve estar no LinkedIn</h3>
        <button disabled={step !== 'idle'} onClick={() => analyze('')}
          className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white disabled:opacity-50">
          {step === 'reading' ? 'Lendo suas competências…' : step === 'analyzing' ? 'Analisando com IA (até 1 min)…' : plan ? 'Analisar de novo' : 'Analisar competências'}
        </button>
      </div>
      <p className="text-xs text-slate-500">
        A IA compara suas {list.length || ''} competências do LinkedIn com o currículo, os cargos atuais e antigos e a vaga de foco{focus ? ` (“${focus}”)` : ''}. Só sugere adicionar o que está no currículo.
      </p>

      {job?.finishedAt && job.results?.length > 0 && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-slate-700">
          <strong>Último ajuste ({fmt(job.finishedAt)}):</strong> {job.results.filter((r) => r.ok).length} de {job.results.length} mudanças feitas.
          {job.results.some((r) => !r.ok) && (
            <ul className="mt-1 list-disc pl-5 text-red-700">{job.results.filter((r) => !r.ok).map((r) => <li key={r.kind + r.name}>{r.kind === 'remove' ? 'Remover' : 'Adicionar'} “{r.name}”: {r.error}</li>)}</ul>
          )}
        </div>
      )}

      {err && <p className="text-red-700">{err}</p>}

      {plan && step !== 'confirm' && (
        <div className="space-y-4">
          <p className="text-xs text-slate-400">Análise de {fmt(plan.at)} · modelo {String(plan.model || '').split('/').pop()}{plan.focus ? ` · vaga de foco “${plan.focus}”` : ''}</p>
          {plan.resumo && <p className="rounded-lg bg-slate-50 p-3 text-slate-700">{plan.resumo}</p>}

          {plan.destaque?.length > 0 && (
            <div><h4 className="mb-1 font-semibold text-slate-700">Para fixar no topo</h4>
              <div className="flex flex-wrap gap-1.5">{plan.destaque.map((d) => <span key={d} className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-800">{d}</span>)}</div></div>
          )}

          <div><h4 className="font-semibold text-slate-700">Remover ({plan.remover.length})</h4>
            {plan.remover.length ? <ul>{plan.remover.map((x) => <Row key={x.nome} k={`r:${key(x.nome)}`} item={x} tone="text-red-700" />)}</ul> : <p className="text-slate-400">Nada a remover.</p>}</div>

          <div><h4 className="font-semibold text-slate-700">Adicionar, do seu currículo ({plan.adicionar.length})</h4>
            {plan.adicionar.length ? <ul>{plan.adicionar.map((x) => <Row key={x.nome} k={`a:${key(x.nome)}`} item={x} tone="text-emerald-700" />)}</ul> : <p className="text-slate-400">Nada novo a adicionar.</p>}</div>

          {plan.confirmar.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
              <h4 className="font-semibold text-amber-900">Precisa da sua confirmação ({plan.confirmar.length})</h4>
              <p className="text-xs text-amber-800">Não estão no currículo. Só marque se você realmente tem essa competência — ela passa para as suas habilidades confirmadas.</p>
              <ul>{plan.confirmar.map((x) => <Row key={x.nome} k={`c:${key(x.nome)}`} item={x} tone="text-amber-900" />)}</ul>
            </div>
          )}

          <div>
            <button onClick={() => setShowKeep((v) => !v)} className="font-semibold text-slate-700 underline">Manter ({plan.manter.length}) {showKeep ? '▲' : '▼'}</button>
            {showKeep && (
              <ul className="mt-1 max-h-64 overflow-y-auto">
                {plan.manter.map((x) => (
                  <li key={x.nome} className="flex items-center justify-between gap-2 py-1">
                    <span>{x.nome}{x.motivo && <span className="text-slate-500"> — {x.motivo}</span>}</span>
                    <label className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
                      <input type="checkbox" className="accent-red-700" checked={!!sel[`r:${key(x.nome)}`]} onChange={() => toggle(`r:${key(x.nome)}`)} /> remover
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">O que você quer diferente?</span>
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: mantenha Delphi, quero focar em Product Owner, não remova competências de dados…"
              className="w-full rounded-lg border border-slate-300 p-2 outline-none focus:border-slate-900" />
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button disabled={!notes.trim() || step !== 'idle'} onClick={() => analyze(notes)}
              className="rounded-lg border border-slate-300 px-3 py-2 font-medium disabled:opacity-50">Refazer com minhas observações</button>
            <button disabled={overLimit || (!chosen.remove.length && !chosen.add.length && !chosen.confirm.length)} onClick={() => setStep('confirm')}
              className="rounded-lg bg-sky-700 px-3 py-2 font-medium text-white disabled:opacity-50">Ajustar no LinkedIn…</button>
            <span className={`text-xs ${overLimit ? 'text-red-700' : 'text-slate-500'}`}>Ficará com {total} de 100{overLimit ? ' — remova mais para caber' : ''}</span>
          </div>
        </div>
      )}

      {plan && step === 'confirm' && (
        <div className="space-y-3 rounded-lg border border-sky-300 bg-sky-50 p-4">
          <h4 className="font-semibold text-slate-800">Pode ser assim?</h4>
          {chosen.remove.length > 0 && <p><strong className="text-red-700">Remover ({chosen.remove.length}):</strong> {chosen.remove.map((x) => x.nome).join(', ')}</p>}
          {(chosen.add.length + chosen.confirm.length) > 0 && <p><strong className="text-emerald-700">Adicionar ({chosen.add.length + chosen.confirm.length}):</strong> {[...chosen.add, ...chosen.confirm].map((x) => x.nome).join(', ')}</p>}
          <p className="text-xs text-slate-600">A extensão faz uma mudança por vez no seu LinkedIn, com pausas. Competências removidas perdem as recomendações (endossos) que tinham; se precisar, dá para adicionar de novo depois.</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={apply} className="rounded-lg bg-sky-700 px-4 py-2 font-medium text-white">Sim, aplicar no LinkedIn</button>
            <button onClick={() => setStep('idle')} className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium">Voltar e mudar</button>
          </div>
        </div>
      )}
    </section>
  )
}
