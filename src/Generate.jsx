import { useEffect, useState } from 'react'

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

export default function Generate({ resume, prefs, skills, setSkills, result, setResult }) {
  const [sample, setSample] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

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
    </div>
  )
}
