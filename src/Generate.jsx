import { useEffect, useState } from 'react'
import { listFocus, generateFocus } from './kitApi'
import { museSearchTerms, BUSCAR_VAGAS_PEDIDO_KEY } from './queue'
import { setLocal } from './supabase'
import JobKit from './JobKit'
import { tailor } from './tailor'
import { buildKitPdf } from '../lib/pdf.js'

// Gera o conteúdo de cada plataforma a partir do currículo base.
// Na página publicada usa a capacidade "sample" (pede ao Claude). Rodando no localhost ela não existe.
export const FIELDS = {
  linkedin: { name: 'LinkedIn', keys: { headline: 'Título (headline)', sobre: 'Sobre', competencias: 'Competências' } },
  catho: { name: 'Catho', keys: { objetivo: 'Objetivo profissional', resumo: 'Resumo profissional', competencias: 'Conhecimentos' } },
  gupy: { name: 'Gupy', keys: { resumo: 'Sobre você', competencias: 'Habilidades' } },
  indeed: { name: 'Indeed', keys: { titulo: 'Título do currículo', resumo: 'Resumo', competencias: 'Competências' } },
  solides: { name: 'Sólides', keys: { resumo: 'Resumo profissional', competencias: 'Competências' } },
}

function buildPrompt(resume, prefs, confirmed) {
  return `Você adapta perfis de candidato para LinkedIn, Catho, Gupy, Indeed e Sólides, em português do Brasil.

REGRAS OBRIGATÓRIAS:
- Use SOMENTE fatos do CURRÍCULO e das HABILIDADES CONFIRMADAS. Não invente cargos, datas, números, empresas, certificações ou habilidades.
- Se você achar que uma habilidade ajudaria mas ela NÃO está explícita no currículo nem nas confirmadas, NÃO a use nos textos: coloque-a em "sugestoes_pendentes".
- Não use "Open to Work", "aberto a oportunidades", "disponibilidade imediata" ou qualquer linguagem de urgência.
- Foco nos cargos-alvo: ${prefs.roles || '(não informado)'}.
- Limites: headline do LinkedIn até 220 caracteres; títulos até 80; textos "sobre/resumo" entre 400 e 1200 caracteres; competências: lista de até 15 itens.

CURRÍCULO:
"""${resume}"""

HABILIDADES CONFIRMADAS: ${confirmed.join(', ') || '(nenhuma além do currículo)'}

Responda APENAS com JSON neste formato:
{"linkedin":{"headline":"","sobre":"","competencias":[]},
"catho":{"objetivo":"","resumo":"","competencias":[]},
"gupy":{"resumo":"","competencias":[]},
"indeed":{"titulo":"","resumo":"","competencias":[]},
"solides":{"resumo":"","competencias":[]},
"sugestoes_pendentes":[]}`
}

function CopyBtn({ text }) {
  const [ok, setOk] = useState(false)
  return (
    <button
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1200) } catch { /* sem clipboard */ }
      }}
      className="rounded border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-50"
    >
      {ok ? 'Copiado' : 'Copiar'}
    </button>
  )
}

export default function Generate({ resume, prefs, skills, setSkills, result, setResult, goTo, onSearchRole }) {
  const [sample, setSample] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  // Currículos por vaga de foco (08/12/2026): um kit por cargo de foco em
  // Configurações, listado aqui — se já existir, aparece em vez de gerar
  // outro (o servidor devolve o cache sem regenerar). Não depende da ponte
  // window.claude: a geração é no servidor (Workers AI/Gemini).
  const roles = museSearchTerms(prefs)
  const [focusItems, setFocusItems] = useState([])
  const [focusLoaded, setFocusLoaded] = useState(false)
  const [focusBusy, setFocusBusy] = useState('')
  const [focusErr, setFocusErr] = useState('')
  const [focusOpen, setFocusOpen] = useState(null)

  useEffect(() => {
    let alive = true
    listFocus().then((r) => {
      if (!alive) return
      if (r.ok) setFocusItems(Array.isArray(r.items) ? r.items : [])
      else if (r.error === 'tabelas_nao_aplicadas') setFocusErr('Os currículos de foco precisam das tabelas da Fase 1, ainda não aplicadas no Supabase.')
    }).catch(() => { /* sem rede: os cargos mostram "ainda não gerado" */ })
      .finally(() => { if (alive) setFocusLoaded(true) })
    return () => { alive = false }
  }, [])

  // Buscar vagas (12/2026): ao lado de cada cargo com currículo criado, o
  // botão leva a Candidaturas e pede a busca só daquele cargo. onSearchRole
  // é opcional (para testes); sem ela, escreve o pedido (mesma chave que
  // Candidaturas lê) e navega com goTo. Sem goTo, o botão não aparece.
  const searchRole = onSearchRole || ((role) => {
    setLocal(BUSCAR_VAGAS_PEDIDO_KEY, { role, at: new Date().toISOString() })
    goTo?.('Candidaturas')
  })

  const generateFocusKit = async (role) => {
    if (!resume.trim()) { setFocusErr('Cole seu currículo na aba "Currículo base" primeiro.'); return }
    setFocusErr(''); setFocusBusy(role)
    const r = await generateFocus({ role, resume, prefs, answerBank: prefs.answerBank || {} })
    setFocusBusy('')
    if (!r.ok) { setFocusErr(r.message || r.error || 'Não consegui gerar agora.'); return }
    const item = {
      role, job_id: r.job?.id || null, source_url_normalized: r.job?.source_url_normalized || '',
      description: r.job?.description || '', has_kit: true,
      match_score: r.match_score ?? null, pdf_url: r.pdf_url || null, pdf_missing: !r.pdf_url,
      kit: r.kit || null, created_at: r.kit?.created_at || new Date().toISOString(),
    }
    setFocusItems((xs) => {
      const i = xs.findIndex((x) => x.role === role)
      return i >= 0 ? xs.map((x, j) => (j === i ? item : x)) : [...xs, item]
    })
  }

  // PDF local do currículo de foco (quando o PDF do servidor não ficou
  // guardado — bucket "kits" ainda não configurado): mesmo conteúdo do kit
  // do servidor (tailor + buildKitPdf), gerado no navegador.
  const downloadLocalFocusPdf = () => {
    const item = focusOpen
    if (!item) return
    const doc = tailor(resume, `${item.role}\n${item.description || ''}`)
    const bytes = buildKitPdf(doc, { jobTitle: item.role })
    const blob = new Blob([bytes], { type: 'application/pdf' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `curriculo-${item.role.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'foco'}.pdf`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  useEffect(() => {
    let alive = true
    const c = window.claude
    if (!c?.use) { setSample(null); return }
    c.use('sample').then((s) => alive && setSample(s)).catch(() => alive && setSample(null))
    return () => { alive = false }
  }, [])

  const run = async () => {
    if (!resume.trim()) { setErr('Cole seu currículo na aba "Currículo base" primeiro.'); return }
    setErr(''); setBusy(true)
    try {
      const out = await sample.json(buildPrompt(resume, prefs, skills.confirmed), { modelTier: 'complex' })
      setResult(out)
      const sug = Array.isArray(out?.sugestoes_pendentes) ? out.sugestoes_pendentes.map(String) : []
      if (sug.length) {
        setSkills((s) => {
          const known = new Set([...s.confirmed, ...s.pending].map((x) => x.toLowerCase()))
          return { ...s, pending: [...s.pending, ...sug.filter((x) => !known.has(x.toLowerCase()))] }
        })
      }
    } catch (e) {
      setErr(e?.code === 'rate_limited' ? 'Muitas tentativas. Aguarde um pouco.' : e?.code === 'not_granted' ? 'Permissão negada.' : 'Não foi possível gerar agora.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex-1 text-sm text-slate-600">
          Gera título, resumo e competências de cada plataforma a partir do <strong>Currículo base</strong>, só com fatos que
          estão nele. Habilidades sugeridas que não estão no currículo vão para <strong>Habilidades → Pendentes</strong>.
        </div>
        {sample === null ? (
          <span className="text-sm text-amber-700">Geração automática ainda não disponível nesta versão.</span>
        ) : (
          <button onClick={run} disabled={busy || sample === undefined}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            {busy ? 'Gerando…' : 'Gerar perfis das 5 plataformas'}
          </button>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold">Currículos por vaga de foco</h2>
        <p className="mt-1 text-sm text-slate-600">
          Um currículo adaptado (kit) para cada cargo de foco em Configurações, só com fatos do seu Currículo base — nada
          inventado. Se o currículo já existe para o cargo, ele aparece aqui em vez de gerar outro.
        </p>
        {roles.length === 0 ? (
          <p className="mt-3 text-sm text-amber-700">Nenhum cargo de foco em Configurações — marque os cargos para gerar os currículos.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {roles.map((role) => {
              const item = focusItems.find((x) => x.role === role)
              const busy = focusBusy === role
              return (
                <li key={role} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                  <span className="font-medium">{role}</span>
                  <span className="text-xs text-slate-500">
                    {item?.has_kit
                      ? `currículo pronto${item.match_score != null ? ` · aderência ${item.match_score}%` : ''}`
                      : 'ainda não gerado'}
                  </span>
                  <span className="ml-auto flex flex-wrap items-center gap-2">
                    {item?.has_kit ? (
                      <>
                        {item.pdf_url && (
                          <a href={item.pdf_url} target="_blank" rel="noreferrer" className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white">
                            Baixar PDF
                          </a>
                        )}
                        <button onClick={() => setFocusOpen(item)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                          Abrir
                        </button>
                        <button onClick={() => generateFocusKit(role)} disabled={busy || !resume.trim()} title={resume.trim() ? 'Gera de novo só se o Currículo base mudou — senão devolve o currículo guardado' : 'Cole seu currículo na aba "Currículo base" primeiro.'} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                          {busy ? 'Gerando…' : 'Atualizar'}
                        </button>
                        {goTo && (
                          <button onClick={() => searchRole(role)} title={`Buscar vagas novas de ${role} e iniciar uma nova fila em Candidaturas`} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white">
                            Buscar vagas
                          </button>
                        )}
                      </>
                    ) : (
                      <button onClick={() => generateFocusKit(role)} disabled={busy || !resume.trim()} title={resume.trim() ? `Gerar o currículo de ${role}` : 'Cole seu currículo na aba "Currículo base" primeiro.'} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
                        {busy ? 'Gerando…' : 'Gerar currículo'}
                      </button>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
        {focusErr && <p className="mt-2 text-sm text-red-600">{focusErr}</p>}
        {!focusLoaded && roles.length > 0 && <p className="mt-2 text-xs text-slate-400">Carregando currículos de foco…</p>}
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}

      {result && (
        <div className="grid gap-6 lg:grid-cols-2">
          {Object.entries(FIELDS).map(([id, cfg]) => (
            <section key={id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 font-semibold">{cfg.name}</h2>
              <div className="space-y-4">
                {Object.entries(cfg.keys).map(([k, label]) => {
                  const v = result?.[id]?.[k]
                  const text = Array.isArray(v) ? v.map(String).join(', ') : String(v ?? '')
                  return (
                    <div key={k}>
                      <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate-500">
                        <span>{label} <span className="text-slate-400">({text.length} car.)</span></span>
                        <CopyBtn text={text} />
                      </div>
                      <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm">{text || '—'}</p>
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      )}
      {focusOpen && (
        <JobKit
          job={{ id: focusOpen.job_id, title: focusOpen.role, company: '', url: null }}
          kit={{ ...(focusOpen.kit || {}), match_score: focusOpen.match_score ?? focusOpen.kit?.match_score ?? null, pdf_url: focusOpen.pdf_url || null }}
          loading={false}
          error=""
          localPdfHint="O PDF do servidor não ficou guardado (bucket “kits” ainda não configurado). O botão acima gera o PDF no seu navegador, com o mesmo conteúdo."
          onClose={() => setFocusOpen(null)}
          onDownloadLocal={downloadLocalFocusPdf}
        />
      )}
    </div>
  )
}
