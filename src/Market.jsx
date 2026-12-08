import { Fragment, useMemo, useState } from 'react'
import { Play, Plus } from 'lucide-react'
import { supabase, useStored } from './supabase'
import { summarize, chanceScore, brl } from './market'
import { focusRole } from './linkedinAdvice'
import { sameTitle } from './cathoPlan'
import { exclusionList, excludedBy } from './exclusions'
import { acceptedModes, allModes, modeLabel } from './workModes'
import { QUEUE_KEY, queueItem } from './ApplyQueue'
import { dedupeKey } from './queue'
import InstallExtension from './InstallExtension'
import { isMobileApp } from './isMobileApp'
import { cleanText } from './text'

const fmt = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) } catch { return '' } }
const ERR = {
  ia_nao_configurada: 'A IA não está ativa no site.', login_necessario: 'Sua sessão expirou. Saia e entre de novo.',
  curriculo_vazio: 'Anexe o currículo primeiro.', ia_falhou: 'A IA não respondeu agora (pode ser o limite diário gratuito). Tente mais tarde.',
  sem_termos: 'Nenhum cargo com termo de busca válido para consultar a Gupy.',
}

async function callMarket(body) {
  const { data } = await supabase.auth.getSession()
  const res = await fetch('/api/market', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token || ''}` },
    body: JSON.stringify(body),
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(ERR[out.error] || out.message || 'Falha na análise.')
  return out
}

// Junta os resultados de vários termos do mesmo cargo (ex.: "Especialista em DevOps" e "DevOps Engineer").
// Gupy: une as vagas sem repetir; Catho: maior total (a busca dela já junta sinônimos).
function mergeRole(cargo, summaries) {
  const s = summaries.filter(Boolean)
  const urls = new Set(s.flatMap((x) => x.gupyUrls || []))
  const gupyErr = s.length && s.every((x) => x.gupyTotal == null)
  const gupyTotal = gupyErr ? null : urls.size
  const cathoVals = s.map((x) => x.cathoTotal).filter((v) => v != null)
  const cathoTotal = cathoVals.length ? Math.max(...cathoVals) : null
  const salaries = s.filter((x) => x.salary.n).sort((a, b) => b.salary.n - a.salary.n)
  const wp = s.reduce((a, x) => { for (const k in x.gupyWp || {}) a[k] = (a[k] || 0) + x.gupyWp[k]; return a }, {})
  const wpTotal = (wp.remote || 0) + (wp.hybrid || 0) + (wp['on-site'] || 0)
  const seen = new Set()
  return {
    cargo,
    gupyTotal,
    gupyMore: s.some((x) => x.gupyMore),
    cathoTotal,
    openings: (gupyTotal || 0) + (cathoTotal || 0),
    salary: salaries.length ? salaries[0].salary : { n: 0, sample: s.reduce((a, x) => a + (x.salary.sample || 0), 0) },
    workplace: wpTotal ? { remote: Math.round(((wp.remote || 0) / wpTotal) * 100), hybrid: Math.round(((wp.hybrid || 0) / wpTotal) * 100), onsite: Math.round(((wp['on-site'] || 0) / wpTotal) * 100), n: wpTotal } : null,
    cities: s[0]?.cities || [],
    companies: s[0]?.companies || [],
    titles: [...new Set(s.flatMap((x) => x.titles))].slice(0, 12),
    recent: s.flatMap((x) => x.recent).filter((j) => (seen.has(j.url) ? false : seen.add(j.url))).slice(0, 8),
    errors: s.flatMap((x) => x.errors),
    terms: s.map((x) => x.term),
  }
}

export default function Market({ ext, prefs, setPrefs, skills, resume, goTo }) {
  const [state, setState] = useStored('er.market', { roles: [], data: {}, fit: {}, at: null, sources: null })
  const [sel, setSel] = useState(() => new Set(String(prefs.roles || '').split(',').map((s) => s.trim()).filter(Boolean)))
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [newRole, setNewRole] = useState('')
  const [open, setOpen] = useState(null)
  const focus = focusRole(prefs)
  const excluded = exclusionList(prefs, resume).all
  const modes = acceptedModes(prefs)
  const [queue, setQueue] = useStored(QUEUE_KEY, [])
  const enqueue = (j) => setQueue((q) => {
    const it = queueItem({ ...j, title: j.name, modes: allModes(modes) ? [] : modes })
    return q.some((x) => dedupeKey(x) === dedupeKey(it)) ? q : [it, ...q]
  })

  const suggest = async () => {
    setErr(''); setBusy('Lendo seu currículo e sugerindo cargos…')
    try {
      const out = await callMarket({ mode: 'roles', resume, focus, skills: skills.confirmed, interests: prefs.interests || '' })
      const roles = out.cargos.map((c) => ({ ...c, termos: c.termos.length ? c.termos : [c.cargo] }))
      if (focus) {
        const i = roles.findIndex((r) => sameTitle(r.cargo, focus))
        if (i >= 0) roles.unshift({ ...roles.splice(i, 1)[0], cargo: focus }) // mantém o nome que você usa
        else roles.unshift({ cargo: focus, termos: [focus], motivo: 'Sua vaga de foco atual', senioridade: '', tipo: 'enquadrado' })
      }
      // Interesse que é um cargo ("Forward Deployed Engineer") entra sempre na lista para ampliar.
      const ROLE_WORD = /engineer|engenheir|developer|desenvolvedor|analista|analyst|arquitet|architect|product|owner|manager|gerente|cientista|scientist|especialista|specialist|consultor|designer|lead|l[ií]der/i
      for (const it of String(prefs.interests || '').split(/[,;]/).map((x) => x.trim()).filter((x) => ROLE_WORD.test(x))) {
        if (!roles.some((r) => sameTitle(r.cargo, it))) roles.push({ cargo: it, termos: [it], motivo: 'Interesse seu', senioridade: '', tipo: 'ampliar', evidencias: [] })
      }
      setState({ roles: roles.slice(0, 10), data: {}, fit: {}, at: null, sources: null })
    } catch (e) { setErr(e.message) }
    setBusy('')
  }

  const analyze = async () => {
    setErr('')
    const roles = state.roles
    if (!roles.length) return
    // A extensão busca até 12 termos: 1º termo de cada cargo, depois os 2º termos enquanto couber.
    const terms = [...new Set([...roles.map((r) => r.termos[0]), ...roles.map((r) => r.termos[1])].filter(Boolean))].slice(0, 12)
    let raw
    let sources
    if (ext.installed) {
      // Com a extensão: ela busca Gupy + Catho no navegador, como antes.
      setBusy(`Buscando vagas abertas na Gupy e na Catho (${roles.length} cargos)…`)
      raw = await ext.marketFetch(terms, modes)
      if (!Array.isArray(raw)) { setErr('A extensão não respondeu. Recarregue a página e tente de novo.'); setBusy(''); return }
      sources = { gupy: 'extensao', catho: true }
    } else {
      // Sem a extensão: o servidor busca só a Gupy (a Catho bloqueia o
      // servidor). O formato devolvido é o mesmo da extensão, então o
      // resumo e a aderência abaixo são reaproveitados sem mudanças.
      setBusy(`Buscando vagas abertas na Gupy pelo servidor (${roles.length} cargos)…`)
      try {
        const out = await callMarket({ mode: 'gupy', terms, modes })
        raw = out.results
        if (!Array.isArray(raw)) throw new Error('O servidor não devolveu as vagas.')
      } catch (e) { setErr(e.message); setBusy(''); return }
      sources = { gupy: 'servidor', catho: false }
    }
    const rawByTerm = Object.fromEntries(raw.map((r) => [r.term, r]))
    const data = Object.fromEntries(roles.map((r) => [r.cargo, mergeRole(r.cargo, r.termos.slice(0, 2).filter((t) => terms.includes(t)).map((t) => rawByTerm[t] && summarize(rawByTerm[t], r.cargo, modes)))]))
    setState((s) => ({ ...s, data, sources, at: new Date().toISOString() }))
    setBusy('Calculando sua aderência a cada cargo…')
    try {
      const out = await callMarket({ mode: 'fit', resume, skills: skills.confirmed, roles: roles.map((r) => ({ cargo: r.cargo, titulos: data[r.cargo]?.titles || [] })) })
      setState((s) => ({ ...s, fit: Object.fromEntries(out.cargos.map((c) => [c.cargo, c])) }))
    } catch (e) { setErr(e.message) }
    setBusy('')
  }

  const rows = useMemo(() => state.roles.map((r) => {
    const d = state.data[r.cargo]
    const f = state.fit[r.cargo]
    const ch = d && f?.aderencia != null ? chanceScore(f.aderencia, d.openings) : null
    return { ...r, d, f, ch }
  }).sort((a, b) => (b.ch?.score ?? -1) - (a.ch?.score ?? -1)), [state])

  const analyzed = rows.some((r) => r.d)
  const bestSalary = rows.filter((r) => r.d?.salary?.median).sort((a, b) => b.d.salary.median - a.d.salary.median)[0]
  const mostJobs = rows.filter((r) => r.d).sort((a, b) => b.d.openings - a.d.openings)[0]
  const bestFit = rows.filter((r) => r.f?.aderencia != null).sort((a, b) => b.f.aderencia - a.f.aderencia)[0]

  const toggle = (cargo) => setSel((s) => { const n = new Set(s); n.has(cargo) ? n.delete(cargo) : n.add(cargo); return n })
  const apply = () => {
    const ordered = rows.map((r) => r.cargo).filter((c) => sel.has(c))
    const extra = [...sel].filter((c) => !ordered.includes(c))
    let list = [...ordered, ...extra]
    // A vaga principal só muda se você desmarcar a atual (aí vale a de maior chance).
    if (focus && list.includes(focus)) list = [focus, ...list.filter((c) => c !== focus)]
    setPrefs((p) => ({ ...p, roles: list.join(', '), marketRoles: state.roles.map((r) => r.cargo) }))
    goTo('Configurações')
  }

  const removeRole = (cargo) => setState((s) => ({ ...s, roles: s.roles.filter((r) => r.cargo !== cargo) }))
  const addRole = () => {
    const c = newRole.trim()
    if (!c || state.roles.some((r) => r.cargo.toLowerCase() === c.toLowerCase())) return
    setState((s) => ({ ...s, roles: [...s.roles, { cargo: c, termos: [c], motivo: 'Adicionado por você', senioridade: '', tipo: 'ampliar' }] }))
    setNewRole('')
  }

  const Bar = ({ value, tone }) => (
    <div className="flex items-center gap-2">
      <div className="h-2 w-20 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${tone}`} style={{ width: `${value}%` }} /></div>
      <span className="w-9 text-right tabular-nums">{value}%</span>
    </div>
  )

  return (
    <div className="space-y-6">
      {!ext.installed && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 shadow-sm">
          <h3 className="font-semibold">Sem a extensão, a busca roda pelo servidor</h3>
          <p className="mt-1">A Gupy é consultada direto pelo servidor, sem instalar nada — os números e as vagas abaixo são só da Gupy. A Catho só aparece com a extensão instalada no Chrome do computador, porque ela bloqueia consultas vindas do servidor.</p>
          {!isMobileApp() && <div className="mt-3"><InstallExtension /></div>}
        </div>
      )}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Mercado para o seu currículo</h2>
            <p className="text-sm text-slate-500">{ext.installed
              ? 'Vagas abertas hoje na Gupy e na Catho, salários divulgados pelas empresas e a sua aderência a cada cargo.'
              : 'Vagas abertas hoje na Gupy (buscadas pelo servidor) e a sua aderência a cada cargo. A Catho só aparece com a extensão instalada.'}</p>
            {!allModes(modes) && <p className="mt-1 text-xs font-medium text-sky-700">Só vagas {modeLabel(modes).toLowerCase()} (Configurações). A busca na Gupy e na Catho já é feita com esse filtro.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <button disabled={!!busy} onClick={suggest} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-50">
              {state.roles.length ? 'Sugerir cargos de novo' : 'Sugerir cargos pelo meu currículo'}
            </button>
            <button disabled={!!busy || !state.roles.length} onClick={analyze} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
              {analyzed ? 'Atualizar análise' : 'Buscar vagas e analisar'}
            </button>
          </div>
        </div>

        <label className="mt-4 block text-sm">
          <span className="mb-1 block font-medium text-slate-600">Interesses para ampliar (opcional)</span>
          <input value={prefs.interests || ''} onChange={(e) => setPrefs((p) => ({ ...p, interests: e.target.value }))}
            placeholder="Ex.: IA generativa, Forward Deployed Engineer, produto técnico"
            className="w-full max-w-xl rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-slate-900" />
          <span className="mt-1 block text-xs text-slate-400">Além dos cargos em que você já se enquadra, a IA sugere cargos próximos que o currículo sustenta em parte, com as evidências.</span>
        </label>
        {state.roles.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {state.roles.map((r) => (
              <span key={r.cargo} title={r.motivo} className={`flex items-center gap-1 rounded-full border py-1 pl-3 pr-1 text-sm ${r.tipo === 'ampliar' ? 'border-violet-200 bg-violet-50' : 'border-slate-200 bg-slate-50'}`}>
                {r.cargo}{r.tipo === 'ampliar' && <span className="text-xs font-medium text-violet-700"> · ampliar</span>}
                <button onClick={() => removeRole(r.cargo)} aria-label={`Tirar ${r.cargo}`} className="grid h-6 w-6 place-items-center rounded-full text-slate-400 hover:bg-slate-200">×</button>
              </span>
            ))}
            <input value={newRole} onChange={(e) => setNewRole(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addRole()}
              placeholder="Adicionar cargo" className="w-44 rounded-full border border-slate-300 px-3 py-1 text-sm outline-none focus:border-slate-900" />
          </div>
        )}
        {busy && <p className="mt-3 text-sm text-sky-700">{busy}</p>}
        {err && <p className="mt-3 text-sm text-red-700">{err}</p>}
      </section>

      {analyzed && (
        <>
          {state.sources && (
            <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500 shadow-sm">
              Fontes consultadas: Gupy {state.sources.gupy === 'servidor' ? '(via servidor)' : '(via extensão)'}
              {state.sources.catho ? ' · Catho (via extensão)' : ' · Catho não consultada — instale a extensão para incluir a Catho.'}
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            {[['Maior aderência', bestFit, bestFit && `${bestFit.f.aderencia}%`],
              ['Mais vagas abertas', mostJobs, mostJobs && `${mostJobs.d.openings.toLocaleString('pt-BR')} vagas`],
              ['Melhor salário (mediana)', bestSalary, bestSalary && brl(bestSalary.d.salary.median)]].map(([label, r, v]) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="text-sm text-slate-500">{label}</div>
                <div className="mt-1 text-2xl font-bold">{v || '—'}</div>
                <div className="text-sm text-slate-600">{r?.cargo || 'sem dados'}</div>
              </div>
            ))}
          </div>

          <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="stack w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>{['', 'Cargo', 'Vagas abertas', 'Salário (mediana · faixa)', 'Modalidade', 'Sua aderência', 'Chances'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.cargo}>
                    <tr className="border-t border-slate-100 align-top">
                      <td className="px-4 py-3"><input type="checkbox" aria-label={`Selecionar ${r.cargo}`} className="h-4 w-4 accent-slate-900" checked={sel.has(r.cargo)} onChange={() => toggle(r.cargo)} /></td>
                      <td className="px-4 py-3">
                        <button onClick={() => setOpen(open === r.cargo ? null : r.cargo)} className="text-left font-semibold text-slate-800 hover:underline">{r.cargo}</button>
                        <div className="text-xs text-slate-400">{r.tipo === 'ampliar' && <span className="mr-1 rounded bg-violet-100 px-1.5 py-0.5 font-medium text-violet-700">Ampliar</span>}{r.senioridade}</div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {r.d ? <>{r.d.openings.toLocaleString('pt-BR')}{r.d.gupyMore ? '+' : ''}<div className="text-xs text-slate-400">Gupy {r.d.gupyTotal ?? '—'}{r.d.gupyMore ? '+' : ''} · Catho {r.d.cathoTotal ?? '—'}</div></> : '—'}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {r.d?.salary?.n ? <>{brl(r.d.salary.median)}<div className="text-xs text-slate-400">{brl(r.d.salary.min)} – {brl(r.d.salary.max)} · {r.d.salary.n} de {r.d.salary.sample} vagas divulgam</div></>
                          : <span className="text-slate-400">{r.d ? 'nenhuma vaga divulgou' : '—'}</span>}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {r.d?.workplace ? <>Remoto {r.d.workplace.remote}% · Híbrido {r.d.workplace.hybrid}% · Presencial {r.d.workplace.onsite}%</> : '—'}
                      </td>
                      <td className="px-4 py-3">{r.f?.aderencia != null ? <Bar value={r.f.aderencia} tone="bg-sky-600" /> : <span className="text-slate-400">{r.d ? 'sem análise' : '—'}</span>}</td>
                      <td className="px-4 py-3">
                        {r.ch ? <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${r.ch.label === 'Alta' ? 'bg-emerald-100 text-emerald-800' : r.ch.label === 'Média' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>{r.ch.label} · {r.ch.score}</span> : '—'}
                      </td>
                    </tr>
                    {open === r.cargo && (
                      <tr key={`${r.cargo}-d`} className="bg-slate-50/60">
                        <td colSpan={7} className="px-4 py-4">
                          <div className="grid gap-4 text-sm md:grid-cols-3">
                            <div>
                              <h4 className="mb-1 font-semibold">Por que</h4>
                              <p className="text-slate-600">{r.f?.motivo || r.motivo || '—'}</p>
                              {r.evidencias?.length > 0 && <p className="mt-2"><strong className="text-violet-700">No seu currículo:</strong> {r.evidencias.join(', ')}</p>}
                              {r.f?.fortes?.length > 0 && <p className="mt-2"><strong className="text-emerald-700">Pontos fortes:</strong> {r.f.fortes.join(', ')}</p>}
                              {r.f?.lacunas?.length > 0 && <p className="mt-1"><strong className="text-amber-700">Costumam pedir e não está no currículo:</strong> {r.f.lacunas.join(', ')}</p>}
                            </div>
                            <div>
                              <h4 className="mb-1 font-semibold">Onde estão as vagas</h4>
                              <p className="text-slate-600">{r.d?.cities?.map((c) => `${c.k} (${c.v})`).join(', ') || '—'}</p>
                              <h4 className="mb-1 mt-3 font-semibold">Empresas contratando</h4>
                              <p className="text-slate-600">{r.d?.companies?.map((c) => c.k).join(', ') || '—'}</p>
                            </div>
                            <div>
                              <h4 className="mb-1 font-semibold">Vagas abertas agora</h4>
                              <p className="mb-2 text-xs text-slate-500">Adicionar à fila não envia nada ainda — o envio dos currículos começa na aba Candidaturas, no botão “Enviar currículos”.</p>
                              <button onClick={() => goTo('Candidaturas')} className="mb-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white">
                                <Play className="h-3.5 w-3.5" aria-hidden="true" />Ver fila e enviar currículos
                              </button>
                              <ul className="space-y-1">
                                {(r.d?.recent || []).map((j) => (
                                  <li key={j.url} className={excludedBy(j.company, excluded) ? 'opacity-50' : ''}><a href={j.url} target="_blank" rel="noreferrer" className="text-sky-700 hover:underline">{cleanText(j.name)}</a>
                                    {excludedBy(j.company, excluded) && <span className="ml-1 rounded bg-slate-200 px-1 text-xs text-slate-600">não candidatar: {excludedBy(j.company, excluded)}</span>}
                                    {!excludedBy(j.company, excluded) && (j.source === 'Catho' || j.source === 'Gupy') && (queue.some((x) => dedupeKey(x) === dedupeKey(queueItem({ ...j, title: j.name })))
                                      ? <span className="ml-1 text-xs text-emerald-700">na fila</span>
                                      : <button onClick={() => enqueue(j)} title="Só adiciona esta vaga à fila — ainda não envia o currículo" className="ml-1 inline-flex items-center gap-1 rounded border border-slate-300 px-1.5 py-0.5 text-xs text-slate-700 hover:bg-slate-100"><Plus className="h-3 w-3" aria-hidden="true" />Adicionar à fila</button>)}
                                    <span className="text-xs text-slate-400"> · {j.source}{j.company ? ` · ${cleanText(j.company)}` : ' · empresa não informada na vaga'}{j.place ? ` · ${j.place}` : ''}{j.salaryText ? ` · ${j.salaryText}` : ''}</span></li>
                                ))}
                              </ul>
                            </div>
                          </div>
                          {r.d?.errors?.length > 0 && <p className="mt-2 text-xs text-red-600">{r.d.errors.join(' · ')}</p>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs text-slate-500">
              Dados de {fmt(state.at)}: vagas abertas {state.sources?.catho ? 'na Gupy e na Catho' : 'na Gupy (via servidor)'} cujo título contém o cargo (vagas de outras áreas que só citam as palavras são descartadas).{state.sources?.catho ? ' Salário só das vagas da Catho que divulgam valor.' : ' Sem a Catho, não há salário divulgado — só a Catho divulga valores nas vagas.'}
              Aderência estimada pela IA a partir do seu currículo. Chances = 70% aderência + 30% volume de vagas — é uma estimativa para priorizar, não garantia. “Ampliar” = cargo próximo que o currículo sustenta em parte.
            </p>
            <button disabled={!sel.size} onClick={apply} className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
              Aplicar {sel.size ? `${sel.size} cargo(s)` : ''} nas Configurações
            </button>
          </div>
        </>
      )}
    </div>
  )
}
