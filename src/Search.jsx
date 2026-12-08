import { useEffect, useState } from 'react'
import { getLocal, setLocal, pushRemote } from './supabase'
import { MUSE_SEARCH_KEY, markMuseSearchOpened } from './queue'

const enc = encodeURIComponent
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// Links de busca por plataforma (formatos conferidos no navegador em 01/12/2026).
// Localidade/modalidade só são aplicadas onde o site aceita pela URL; nos demais, filtre na própria página.
// Glassdoor: /Job/<cargo-slug>-jobs-SRCH_KO0,<tamanho-do-slug>.htm (formato público do site).
export function searchLinks(term, f) {
  const loc = f.city || ''
  const li = new URLSearchParams({ keywords: term })
  if (loc && f.mode !== 'remoto') li.set('location', loc)
  if (f.mode === 'remoto') { li.set('f_WT', '2'); li.set('location', 'Brasil') }
  if (f.mode === 'hibrido') li.set('f_WT', '3')
  if (f.mode === 'presencial') li.set('f_WT', '1')
  if (f.easyApply) li.set('f_AL', 'true')
  const gd = slug(term)
  return [
    { id: 'linkedin', name: 'LinkedIn', url: `https://www.linkedin.com/jobs/search/?${li}` },
    { id: 'catho', name: 'Catho', url: `https://www.catho.com.br/vagas/?q=${enc(term)}` },
    { id: 'gupy', name: 'Gupy', url: `https://portal.gupy.io/job-search/term=${enc(term)}` },
    { id: 'indeed', name: 'Indeed', url: `https://br.indeed.com/jobs?q=${enc(term)}&l=${enc(f.mode === 'remoto' ? 'Remoto' : loc)}` },
    { id: 'solides', name: 'Sólides', url: `https://vagas.solides.com.br/vagas/todos/${slug(term)}` },
    { id: 'glassdoor', name: 'Glassdoor', url: `https://www.glassdoor.com.br/Job/${gd}-jobs-SRCH_KO0,${gd.length}.htm` },
  ]
}

function rolesPrompt(resume) {
  return `Analise o currículo abaixo e identifique os 2 ou 3 cargos/áreas com MAIOR aderência para esta pessoa no mercado brasileiro.
Baseie-se só no que está escrito. Não invente experiências. Estime a aderência (0-100) pelo conjunto do histórico, não por um item isolado.
Para cada cargo, dê de 3 a 6 termos de busca (sinônimos e nomes diferentes da mesma função, ex.: "SDR", "BDR", "Pré-vendas").

CURRÍCULO:
"""${resume}"""

Responda APENAS com JSON:
{"cargos":[{"cargo":"","senioridade":"","aderencia":0,"motivo":"","termos":[""]}]}`
}

export default function Search({ resume, filters, setFilters, roles, setRoles }) {
  const [sample, setSample] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [shown, setShown] = useState(null)

  useEffect(() => {
    let alive = true
    if (!window.claude?.use) { setSample(null); return }
    window.claude.use('sample').then((s) => alive && setSample(s)).catch(() => alive && setSample(null))
    return () => { alive = false }
  }, [])

  const analyze = async () => {
    setErr(''); setBusy(true)
    try {
      const out = await sample.json(rolesPrompt(resume), { modelTier: 'complex' })
      const list = Array.isArray(out?.cargos) ? out.cargos.slice(0, 3) : []
      if (!list.length) throw new Error()
      setRoles(list)
      if (!filters.role) setFilters((f) => ({ ...f, role: String(list[0].cargo) }))
    } catch (e) {
      setErr(e?.code === 'rate_limited' ? 'Muitas tentativas. Aguarde um pouco.' : 'Não foi possível analisar agora.')
    } finally { setBusy(false) }
  }

  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  // Abrir uma busca por aqui também marca a plataforma como buscada no Modo
  // Muse (mesma marca do botão "Abrir busca" da fila): antes, só o botão
  // da fila marcava, então o "buscada às" não atualizava quando a busca era
  // aberta por esta aba (bug de 08/12/2026 — Catho/LinkedIn/Indeed com a
  // marca antiga). Grava direto no estado persistido (a fila remonta ao
  // voltar para a aba Candidaturas e lê a marca nova).
  const recordSearchOpened = (platformId) => {
    try {
      const now = new Date().toISOString()
      const current = getLocal(MUSE_SEARCH_KEY, { jobs: [], at: null, terms: [] })
      const next = markMuseSearchOpened(current, platformId, now)
      setLocal(MUSE_SEARCH_KEY, next)
      pushRemote(MUSE_SEARCH_KEY, next)
    } catch { /* sem storage: a marca só não é registrada */ }
  }
  const field = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900'
  const current = roles.find((r) => r.cargo === filters.role)
  const terms = current?.termos?.length ? [current.cargo, ...current.termos.filter((t) => t !== current.cargo)] : filters.role ? [filters.role] : []

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">Busca de vagas</h2>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-medium">Cargos com maior aderência ao seu perfil</h3>
          {sample === null ? (
            <span className="text-xs text-amber-700">Análise automática ainda não disponível nesta versão.</span>
          ) : !resume ? (
            <span className="text-xs text-slate-500">Aguardando o agente ler seu LinkedIn.</span>
          ) : (
            <button onClick={analyze} disabled={busy || sample === undefined}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
              {busy ? 'Analisando…' : roles.length ? 'Analisar de novo' : 'Analisar meu currículo'}
            </button>
          )}
        </div>
        {err && <p className="mb-2 text-sm text-red-600">{err}</p>}
        {roles.length === 0 && <p className="text-sm text-slate-400">Nenhuma análise ainda.</p>}
        <div className="grid gap-3 md:grid-cols-3">
          {roles.map((r) => (
            <button key={r.cargo} onClick={() => setFilters({ ...filters, role: String(r.cargo) })}
              className={`rounded-lg border p-4 text-left transition ${filters.role === r.cargo ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200 hover:border-slate-400'}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{String(r.cargo)}</span>
                <span className="text-sm font-bold text-emerald-600">{Number(r.aderencia) || 0}%</span>
              </div>
              {r.senioridade && <div className="text-xs text-slate-500">{String(r.senioridade)}</div>}
              <p className="mt-2 text-sm text-slate-600">{String(r.motivo || '')}</p>
            </button>
          ))}
        </div>
        {roles.length > 0 && <p className="mt-3 text-xs text-slate-400">Aderência é só uma estimativa para priorizar — não garante ser chamado.</p>}
      </div>

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-6">
        <label className="md:col-span-2 text-sm"><span className="mb-1 block font-medium text-slate-600">Cargo</span>
          <input list="cargos" className={field} value={filters.role} onChange={set('role')} placeholder="Ex.: Inside Sales" />
          <datalist id="cargos">{roles.map((r) => <option key={r.cargo} value={r.cargo} />)}</datalist>
        </label>
        <label className="text-sm"><span className="mb-1 block font-medium text-slate-600">Localidade</span>
          <input className={field} value={filters.city} onChange={set('city')} placeholder="Cidade, UF" /></label>
        <label className="text-sm"><span className="mb-1 block font-medium text-slate-600">Modalidade</span>
          <select className={field} value={filters.mode} onChange={set('mode')}>
            <option value="qualquer">Qualquer</option><option value="presencial">Presencial</option>
            <option value="hibrido">Híbrido</option><option value="remoto">Remoto</option>
          </select></label>
        <label className="text-sm"><span className="mb-1 block font-medium text-slate-600">Salário mín. (R$)</span>
          <input type="number" className={field} value={filters.salMin} onChange={set('salMin')} /></label>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-slate-900" checked={!!filters.easyApply} onChange={set('easyApply')} />
          Só candidatura simplificada (LinkedIn)</label>
        <div className="md:col-span-6">
          <button disabled={!filters.role} title={!filters.role ? 'Digite um cargo acima para ver as buscas.' : 'Mostrar as buscas para este cargo'} onClick={() => setShown({ ...filters, terms })}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40">Mostrar buscas</button>
          {!filters.role && <span className="ml-2 text-xs text-slate-500">Digite um cargo para ver as buscas.</span>}
        </div>
      </div>

      {shown && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="mb-3 text-sm text-slate-500">
            Buscas por {shown.terms.length} termo(s). Localidade e modalidade são aplicadas no LinkedIn e Indeed; salário mínimo e os demais filtros, ajuste na página de cada site.
          </p>
          <div className="space-y-3">
            {shown.terms.map((t) => (
              <div key={t} className="flex flex-wrap items-center gap-2">
                <span className="w-44 shrink-0 text-sm font-medium">{t}</span>
                {searchLinks(t, shown).map((l) => (
                  <a key={l.id} href={l.url} target="_blank" rel="noreferrer" onClick={() => recordSearchOpened(l.id)}
                    className="rounded-full border border-slate-200 px-3 py-1 text-xs hover:border-slate-900">{l.name}</a>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
