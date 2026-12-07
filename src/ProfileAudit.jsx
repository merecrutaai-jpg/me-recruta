import { useState } from 'react'
import { supabase, useStored } from './supabase'
import { PLATFORMS } from './platforms'
import { adaptationFor } from './adaptation'
import { structure, hash } from './CathoPanel'
import { focusRole } from './linkedinAdvice'
import { acceptedModes } from './workModes'
import { parseSolides, buildSolidesPlan } from './solidesPlan'

// Análise de perfil por plataforma: o Me Recruta lê o perfil (só leitura), compara com o currículo
// base e monta um plano de correção. Nada muda nos sites sem a pessoa aprovar item a item.
export const AUDIT_PLATFORMS = [
  { id: 'linkedin', name: 'LinkedIn', home: 'https://www.linkedin.com/in/me/' },
  { id: 'catho', name: 'Catho', home: 'https://www.catho.com.br/curriculo/' },
  { id: 'indeed', name: 'Indeed', home: 'https://profile.indeed.com/' },
  { id: 'gupy', name: 'Gupy', home: 'https://portal.gupy.io/candidate/curriculum' },
  { id: 'solides', name: 'Sólides', home: 'https://perfil.vagas.solides.com.br/' },
]

// Onde a pessoa corrige cada tipo de campo em cada site.
export function editUrl(platform, campo, cathoId) {
  const c = String(campo || '').toLowerCase()
  if (platform === 'linkedin') {
    if (/t[ií]tulo|headline|localiza|cidade|nome/.test(c)) return 'https://www.linkedin.com/in/me/edit/intro/'
    if (/experi/.test(c)) return 'https://www.linkedin.com/in/me/details/experience/'
    if (/forma|educa/.test(c)) return 'https://www.linkedin.com/in/me/details/education/'
    if (/curso|certifica/.test(c)) return 'https://www.linkedin.com/in/me/details/certifications/'
    if (/idioma/.test(c)) return 'https://www.linkedin.com/in/me/details/languages/'
    if (/compet|habilid|skill/.test(c)) return 'https://www.linkedin.com/in/me/details/skills/'
    return 'https://www.linkedin.com/in/me/'
  }
  if (platform === 'catho' && cathoId) {
    const base = `https://www.catho.com.br/curriculo/${cathoId}`
    if (/objetivo|t[ií]tulo|cargo de interesse|sal[aá]ri/.test(c)) return `${base}/objetivo-profissional`
    if (/experi/.test(c)) return `${base}/experiencia-profissional`
    if (/forma|educa|curso/.test(c)) return `${base}/formacao`
    if (/idioma/.test(c)) return `${base}/idiomas`
    return base
  }
  return AUDIT_PLATFORMS.find((p) => p.id === platform)?.home
}

const TIPO = { incoerente: 'Incoerente', desatualizado: 'Desatualizado', faltando: 'Faltando', posicionamento: 'Posicionamento', remover: 'Remover' }
const PRI = { alta: 'bg-rose-100 text-rose-800', media: 'bg-amber-100 text-amber-800', baixa: 'bg-slate-100 text-slate-700' }
const keyOf = (it) => `${it.campo}|${it.sugerido || it.atual}`.toLowerCase()

async function postAudit(body) {
  const { data } = await supabase.auth.getSession()
  const res = await fetch('/api/audit', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token || ''}` }, body: JSON.stringify(body) })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error === 'login_necessario' ? 'Sessão expirada: saia e entre de novo.' : out.error === 'perfil_vazio' ? 'Não encontrei texto no perfil.' : out.error === 'curriculo_vazio' ? 'Cadastre o currículo base primeiro.' : 'Falha na análise.')
  return out
}

export default function ProfileAudit({ ext, prefs, resume }) {
  const [audit, setAudit] = useStored('er.audit', {})
  const [checks] = useStored('er.checks', {})
  const [cache, setCache] = useStored('er.resumeStructure', null)
  const [busy, setBusy] = useState({})
  const [err, setErr] = useState({})
  const [copied, setCopied] = useState('')
  const cathoId = ext.snapshots?.catho?.resume?.id

  const analyze = async (p) => {
    setErr((e) => ({ ...e, [p]: '' }))
    try {
      if (!ext.installed) throw new Error('Instale a extensão Me Recruta Copiloto para ler os perfis.')
      if (!resume?.trim()) throw new Error('Cadastre o currículo base primeiro (aba Currículo base).')
      setBusy((b) => ({ ...b, [p]: 'Lendo seu perfil…' }))
      const page = await ext.profileText(p)
      if (!page?.text) {
        if (page?.needsLogin) throw Object.assign(new Error(`Entre na sua conta ${AUDIT_PLATFORMS.find((x) => x.id === p).name} no navegador e analise de novo. Se o site pedir para criar uma conta nova, não crie: me avise antes.`), { login: true })
        throw new Error(page?.error || 'Não consegui ler o perfil (a extensão não respondeu).')
      }
      let s = cache?.hash === hash(resume) ? cache.data : null
      if (!s) { setBusy((b) => ({ ...b, [p]: 'Organizando seu currículo base…' })); s = await structure(resume); setCache({ hash: hash(resume), data: s }) }
      setBusy((b) => ({ ...b, [p]: 'Comparando com o currículo base…' }))
      const out = await postAudit({
        platform: p, profile: page.text, resume, structure: s, linkedin: audit.linkedin?.profileText || '',
        prefs: { roles: [focusRole(prefs), prefs.roles].filter(Boolean).join(', '), city: prefs.city, workModes: acceptedModes(prefs) },
      })
      setAudit((a) => {
        const prev = a[p]?.items || []
        const items = out.items.map((it) => {
          const old = prev.find((o) => keyOf(o) === keyOf(it))
          return { ...it, status: old?.status === 'ignorado' ? 'ignorado' : old?.status === 'feito' ? 'refazer' : old?.status || 'pendente' }
        })
        // Itens feitos que sumiram da análise = correção conferida.
        const verified = prev.filter((o) => o.status === 'feito' && !out.items.some((it) => keyOf(it) === keyOf(o))).map((o) => ({ ...o, status: 'conferido' }))
        const solPlan = p === 'solides' ? buildSolidesPlan(s, parseSolides(page.text), resume) : undefined
        return { ...a, [p]: { at: new Date().toISOString(), score: out.score, resumo: out.resumo, aiError: out.aiError, items: [...items, ...verified], profileText: p === 'linkedin' ? page.text.slice(0, 6000) : undefined, solPlan } }
      })
    } catch (e) {
      setErr((x) => ({ ...x, [p]: e.message }))
    } finally { setBusy((b) => ({ ...b, [p]: '' })) }
  }

  const setStatus = (p, id, status) => setAudit((a) => ({ ...a, [p]: { ...a[p], items: a[p].items.map((it) => (it.id === id ? { ...it, status } : it)) } }))
  const copy = async (t, id) => { try { await navigator.clipboard.writeText(t); setCopied(id); setTimeout(() => setCopied(''), 1500) } catch { /* */ } }
  const downloadPdf = async () => {
    const { basePdf } = await import('./cvPdf')
    const f = basePdf(resume)
    const a = document.createElement('a'); a.href = f.dataUrl; a.download = f.name; a.click()
  }
  // Indeed: cargos desejados = os cargos das suas Configurações; trabalho remoto e salário só com o que você configurou.
  const targetRoles = String(prefs.roles || '').split(',').map((r) => r.trim()).filter(Boolean).slice(0, 10)
  const indeedStep = (it) => {
    const c = `${it.campo} ${it.atual}`.toLowerCase()
    if (/cargo|t[ií]tulo/.test(c) && targetRoles.length) return { action: 'titles', data: { titles: targetRoles } }
    if (/remot|modalidade|desloc/.test(c) && acceptedModes(prefs).length === 1) return { action: 'remote', data: { mode: acceptedModes(prefs)[0] === 'remoto' ? 'remoto' : 'presencial' } }
    if (/sal[aá]ri/.test(c) && +String(prefs.salMin || '').replace(/\D/g, '')) return { action: 'salary', data: { value: prefs.salMin } }
    return null
  }
  const indeedApply = async (it) => {
    const st = indeedStep(it)
    setBusy((b) => ({ ...b, indeed: 'Ajustando no Indeed…' })); setErr((x) => ({ ...x, indeed: '' }))
    try {
      const r = await ext.indeedProfileApply([st])
      if (!r?.ok) throw new Error(r?.results?.[0]?.error || 'O Indeed não confirmou a alteração.')
      setStatus('indeed', it.id, 'feito')
    } catch (e) { setErr((x) => ({ ...x, indeed: e.message })) } finally { setBusy((b) => ({ ...b, indeed: '' })) }
  }
  const cathoGoal = async (p, it) => {
    if (!cathoId) return setErr((x) => ({ ...x, [p]: 'Leia o currículo da Catho antes (botão Analisar).' }))
    await ext.cathoApply([{ label: `Objetivo → “${it.sugerido}”`, url: `https://www.catho.com.br/curriculo/${cathoId}/objetivo-profissional`, msg: { type: 'catho:goal', data: { goal: it.sugerido } } }])
    setStatus(p, it.id, 'feito')
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm">
        <p><strong>Como funciona:</strong> o Me Recruta lê seu perfil em cada plataforma (só leitura), compara com o currículo base e com o cargo que você busca, e lista o que está incoerente, desatualizado ou mal posicionado. Você aprova item a item; só os aprovados entram no plano. Sugestões nunca trazem habilidade, número ou experiência que não esteja no seu currículo — quando a IA citar algo assim, o item pede sua confirmação antes.</p>
      </div>
      {AUDIT_PLATFORMS.map((p) => {
        const a = audit[p.id]
        const items = a?.items || []
        // Mesmo % do Painel e do Plano: nota da análise quando existe,
        // senão o avanço do checklist (ver src/adaptation.js).
        const adapt = adaptationFor(PLATFORMS.find((x) => x.id === p.id) || { id: p.id, steps: [] }, checks, audit)
        const open = items.filter((i) => i.status === 'pendente' || i.status === 'refazer')
        const plan = items.filter((i) => i.status === 'aprovado' || i.status === 'feito' || i.status === 'conferido')
        return (
          <section key={p.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">{p.name}</h2>
                <p className="text-xs text-slate-500">{a ? `Analisado em ${new Date(a.at).toLocaleString('pt-BR')}` : 'Ainda não analisado'}</p>
                <p className="text-xs text-slate-500" title={adapt.detail}>Adaptação: {adapt.percent}% ({adapt.source}) — mesmo número do Painel e do Plano</p>
              </div>
              <div className="flex items-center gap-3">
                {a && <span className={`rounded-full px-3 py-1 text-sm font-semibold ${a.score >= 80 ? 'bg-emerald-100 text-emerald-800' : a.score >= 55 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'}`}>{a.score}/100</span>}
                <button disabled={!!busy[p.id]} onClick={() => analyze(p.id)} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50">{busy[p.id] || (a ? 'Analisar de novo' : 'Analisar perfil')}</button>
              </div>
            </div>
            {err[p.id] && <p className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{err[p.id]} <a className="underline" href={p.home} target="_blank" rel="noreferrer">Abrir {p.name}</a></p>}
            {a?.resumo && <p className="mt-3 text-sm text-slate-700">{a.resumo}</p>}
            {p.id === 'solides' && a?.solPlan && <SolidesPlan plan={a.solPlan} busy={busy.solides} onApply={async (steps) => {
              setBusy((b) => ({ ...b, solides: 'Atualizando a Sólides…' })); setErr((x) => ({ ...x, solides: '' }))
              try {
                const r = await ext.solidesApply(steps)
                if (r?.needsLogin) throw new Error('Entre na sua conta Sólides no navegador e tente de novo.')
                const bad = (r?.results || []).filter((x) => !x.ok)
                if (bad.length) setErr((x) => ({ ...x, solides: `Não consegui: ${bad.map((b) => b.error || b.action).join('; ')}` }))
              } catch (e) { setErr((x) => ({ ...x, solides: e.message })) }
              setBusy((b) => ({ ...b, solides: '' }))
              analyze('solides')
            }} />}
            {a?.aiError && <p className="mt-2 text-xs text-amber-700">A IA não respondeu agora; mostrei só as checagens automáticas. Tente de novo mais tarde para a análise completa.</p>}
            {a && !items.length && <p className="mt-3 text-sm text-emerald-700">Nenhum problema encontrado.</p>}

            {open.length > 0 && <h3 className="mt-4 text-sm font-semibold">Para revisar ({open.length})</h3>}
            <ul className="mt-2 space-y-3">
              {open.map((it) => <Item key={it.id} it={it}>
                <button onClick={() => setStatus(p.id, it.id, 'aprovado')} disabled={!!it.confirmar && !it._ok} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs text-white disabled:opacity-40">Aprovar</button>
                <button onClick={() => setStatus(p.id, it.id, 'ignorado')} className="rounded-lg border border-slate-300 px-3 py-1 text-xs">Ignorar</button>
                {it.confirmar && <label className="flex items-center gap-1 text-xs text-amber-800"><input type="checkbox" checked={!!it._ok} onChange={(e) => setAudit((x) => ({ ...x, [p.id]: { ...x[p.id], items: x[p.id].items.map((y) => (y.id === it.id ? { ...y, _ok: e.target.checked } : y)) } }))} /> Confirmo que {it.confirmar.join(', ')} é verdade sobre mim</label>}
              </Item>)}
            </ul>

            {plan.length > 0 && <>
              <h3 className="mt-5 text-sm font-semibold">Plano aprovado para o {p.name}</h3>
              <ol className="mt-2 space-y-3">
                {plan.map((it, n) => <Item key={it.id} it={it} n={n + 1}>
                  {it.status === 'conferido' ? <span className="text-xs font-medium text-emerald-700">✓ Conferido na última análise</span> : it.status === 'feito' ? <>
                    <span className="text-xs text-slate-600">Feito — clique em “Analisar de novo” para conferir.</span>
                    <button onClick={() => setStatus(p.id, it.id, 'aprovado')} className="text-xs underline">desfazer</button>
                  </> : <>
                    <a href={editUrl(p.id, it.campo, cathoId)} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-300 px-3 py-1 text-xs">Abrir onde corrigir</a>
                    {it.sugerido && <button onClick={() => copy(it.sugerido, it.id)} className="rounded-lg border border-slate-300 px-3 py-1 text-xs">{copied === it.id ? 'Copiado!' : 'Copiar texto sugerido'}</button>}
                    {p.id === 'catho' && /objetivo|cargo/i.test(it.campo) && it.sugerido && <button onClick={() => cathoGoal(p.id, it)} className="rounded-lg bg-sky-700 px-3 py-1 text-xs text-white">Aplicar na Catho por mim</button>}
                    {p.id === 'indeed' && indeedStep(it) && <button disabled={!!busy.indeed} onClick={() => indeedApply(it)} className="rounded-lg bg-sky-700 px-3 py-1 text-xs text-white disabled:opacity-50">Aplicar no Indeed por mim</button>}
                    {p.id === 'indeed' && <button onClick={downloadPdf} className="rounded-lg border border-slate-300 px-3 py-1 text-xs">Baixar PDF do currículo base</button>}
                    <button onClick={() => setStatus(p.id, it.id, 'feito')} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs text-white">Marcar como feito</button>
                    <button onClick={() => setStatus(p.id, it.id, 'pendente')} className="text-xs underline">voltar para revisão</button>
                  </>}
                </Item>)}
              </ol>
              {p.id === 'indeed' && <p className="mt-2 text-xs text-slate-500">No Indeed, o perfil vem do currículo enviado em PDF: o jeito mais simples de aplicar várias correções é trocar o arquivo pelo PDF atualizado do Me Recruta.</p>}
            </>}
            {items.some((i) => i.status === 'ignorado') && <p className="mt-3 text-xs text-slate-500">{items.filter((i) => i.status === 'ignorado').length} item(ns) ignorado(s). <button className="underline" onClick={() => setAudit((x) => ({ ...x, [p.id]: { ...x[p.id], items: x[p.id].items.map((y) => (y.status === 'ignorado' ? { ...y, status: 'pendente' } : y)) } }))}>Mostrar de novo</button></p>}
          </section>
        )
      })}
    </div>
  )
}

function Item({ it, n, children }) {
  return (
    <li className="rounded-lg border border-slate-200 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {n && <span className="font-semibold text-slate-500">{n}.</span>}
        <span className="font-medium">{it.campo}</span>
        <span className={`rounded px-2 py-0.5 text-xs ${PRI[it.prioridade] || PRI.media}`}>{TIPO[it.tipo] || it.tipo} · {it.prioridade}</span>
        {it.status === 'refazer' && <span className="rounded bg-rose-100 px-2 py-0.5 text-xs text-rose-800">ainda aparece no perfil</span>}
        <span className="text-xs text-slate-400">fonte: {it.fonte}</span>
      </div>
      <p className="mt-1 text-slate-600">{it.motivo}</p>
      {it.atual && <p className="mt-1"><span className="text-xs text-slate-500">Hoje: </span><span className="line-through decoration-rose-400">{it.atual}</span></p>}
      {it.sugerido && <p className="mt-1"><span className="text-xs text-slate-500">{it.tipo === 'remover' ? '' : 'Sugerido: '}</span><span className="whitespace-pre-wrap text-emerald-800">{it.sugerido}</span></p>}
      {it.evidencia && <p className="mt-1 text-xs text-slate-500">Base no currículo: “{it.evidencia}”</p>}
      {it.confirmar && <p className="mt-1 text-xs text-amber-800">Atenção: cita {it.confirmar.join(', ')}, que não encontrei no seu currículo. Só aprove se for verdade.</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">{children}</div>
    </li>
  )
}

// Plano da Sólides: cada passo copia do currículo base; você marca o que pode ser aplicado.
function SolidesPlan({ plan, busy, onApply }) {
  const [sel, setSel] = useState({})
  const all = [...plan.steps, ...plan.ask.filter((x) => x.action)]
  const chosen = all.filter((s) => sel[s.id])
  if (!all.length) return <p className="mt-3 text-sm text-emerald-700">Currículo da Sólides igual ao currículo base{plan.ok.length ? ` (${plan.ok.length} itens conferidos)` : ''}.</p>
  const Row = ({ s, warn }) => (
    <label className="flex cursor-pointer items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={!!sel[s.id]} onChange={(e) => setSel((x) => ({ ...x, [s.id]: e.target.checked }))} />
      <span className={warn ? 'text-amber-800' : ''}>{s.label}{warn && s.action ? ' — marque para excluir da Sólides' : ''}</span>
    </label>
  )
  return (
    <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 p-4">
      <h3 className="text-sm font-semibold">Atualizar a Sólides pelo currículo base</h3>
      <p className="mb-2 text-xs text-slate-600">Nada é aplicado sem você marcar. Os textos são copiados do currículo base.</p>
      <div className="space-y-1">{plan.steps.map((s) => <Row key={s.id} s={s} />)}</div>
      {plan.ask.length > 0 && <><p className="mt-3 text-xs font-medium text-amber-800">Só existem na Sólides (não estão no currículo base):</p><div className="space-y-1">{plan.ask.map((s) => <Row key={s.id} s={s} warn />)}</div></>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={() => setSel(Object.fromEntries(plan.steps.map((s) => [s.id, true])))} className="rounded-lg border border-slate-300 px-3 py-1 text-xs">Marcar todos do currículo base</button>
        <button disabled={!chosen.length || !!busy} onClick={() => onApply(chosen)} className="rounded-lg bg-sky-700 px-3 py-1 text-xs text-white disabled:opacity-50">{busy || `Aplicar ${chosen.length || ''} na Sólides`}</button>
      </div>
    </div>
  )
}
