import { useEffect, useState } from 'react'
import { linkedinAdvice, focusRole } from './linkedinAdvice'
import SkillsPanel from './SkillsPanel'
import CathoPanel from './CathoPanel'
import { RECONCILE_PLATFORMS } from './ReconcilePanel'
import { confirmLogin, clearLoginConfirm } from './loginConfirm'

const LEVEL = {
  atencao: { label: 'Atenção', cls: 'border-red-200 bg-red-50', dot: 'bg-red-500' },
  melhorar: { label: 'Melhorar', cls: 'border-amber-200 bg-amber-50', dot: 'bg-amber-500' },
  ok: { label: 'OK', cls: 'border-emerald-200 bg-emerald-50', dot: 'bg-emerald-500' },
}

const fmt = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) } catch { return '' } }

// Painel lateral do card: o que melhorar no perfil daquela plataforma, focado na vaga de foco.
export default function PlatformDetail({ platform, status, ext, prefs, setPrefs, skills, setSkills, resume, onClose, goTo }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const focus = focusRole(prefs)
  const snap = ext.snapshots?.[platform.id]

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const readProfile = async () => {
    setBusy(true); setMsg('')
    const r = await ext.fetchProfile(platform.id)
    setBusy(false)
    if (!r || r.error === 'timeout') setMsg('Não consegui ler o perfil a tempo. Abra seu perfil no LinkedIn (Eu → Ver perfil); a extensão lê sozinha ao carregar.')
    else if (r.error === 'not_logged') setMsg('Entre no LinkedIn primeiro (botão “Abrir login”).')
    else await ext.refresh()
  }

  const advice = platform.id === 'linkedin' && snap ? linkedinAdvice(snap, { prefs, skills, resume }) : null

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label={`${platform.name}: o que melhorar`}
        className="flex h-full w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
          <div>
            <h2 className="text-lg font-bold">{platform.name}: o que melhorar</h2>
            <p className="text-sm text-slate-500">
              Vaga de foco: {focus ? <strong className="text-slate-800">{focus}</strong> : <button onClick={() => goTo('Configurações')} className="font-medium text-sky-700 underline">definir nas Configurações</button>}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {status.manual ? `Logado (confirmado por você) · ${status.when}`
                : !ext.installed ? 'Extensão não instalada'
                : status.known ? (status.logged ? `Logado${status.account ? ` como ${status.account}` : ''} · ${status.when}` : 'Não logado')
                : 'Login ainda não verificado'}
            </p>
            {!status.known && (
              <button type="button" onClick={() => setPrefs((prev) => confirmLogin(prev, platform.id))}
                title="O Painel não detecta o login nesta plataforma: confirme você mesma que já entrou no site"
                className="mt-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                Já estou logada no {platform.name}
              </button>
            )}
            {status.manual && (
              <button type="button" onClick={() => setPrefs((prev) => clearLoginConfirm(prev, platform.id))}
                className="mt-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-500 hover:bg-slate-50">
                Remover confirmação
              </button>
            )}
          </div>
          <button onClick={onClose} aria-label="Fechar" className="grid h-9 w-9 place-items-center rounded-lg text-xl text-slate-500 hover:bg-slate-100">×</button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          {RECONCILE_PLATFORMS[platform.id] && ext.installed && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <span className="text-slate-600">Tem algo no {platform.name} (experiência, formação, curso, idioma) que falta no currículo base?</span>
              <button onClick={() => window.dispatchEvent(new CustomEvent('mr:reconcile', { detail: platform.id }))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium">Comparar com meu currículo</button>
            </div>
          )}
          {platform.id === 'catho' && ext.installed ? (
            <CathoPanel ext={ext} prefs={prefs} setPrefs={setPrefs} skills={skills} resume={resume} />
          ) : platform.id !== 'linkedin' ? (
            <>
              <p className="text-slate-600">A análise automática do perfil começa pelo LinkedIn. Para o {platform.name}, siga o checklist:</p>
              <ul className="list-disc space-y-1 pl-5 text-slate-700">{platform.steps.map((s) => <li key={s}>{s}</li>)}</ul>
              <button onClick={() => goTo('Plano por plataforma')} className="text-sky-700 underline">Abrir checklist completo</button>
            </>
          ) : !ext.installed ? (
            <p className="text-slate-600">Instale a extensão (aviso no topo da página, acima do painel, ou o cartão “Instale a extensão” no Painel) para ler seu perfil do LinkedIn e comparar com a vaga de foco.</p>
          ) : !snap ? (
            <div className="space-y-3">
              <p className="text-slate-600">Ainda não li seu perfil do LinkedIn. A extensão abre o seu perfil em segundo plano, lê título, “Sobre”, experiências e competências, e fecha a aba. Nada é alterado.</p>
              <button disabled={busy || (status.known && !status.logged)} onClick={readProfile}
                className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white disabled:opacity-50">{busy ? 'Lendo seu perfil…' : 'Ler meu perfil agora'}</button>
              {status.known && !status.logged && <p className="text-amber-700">Entre no LinkedIn primeiro.</p>}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3">
                <span className="text-slate-600">Perfil lido em {fmt(snap.capturedAt)}{snap.name ? ` · ${snap.name}` : ''}</span>
                <span className="flex gap-2">
                  <button disabled={busy} onClick={readProfile} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium disabled:opacity-50">{busy ? 'Lendo…' : 'Ler de novo'}</button>
                  {/^https:\/\/www\.linkedin\.com\//.test(snap.url) && <a href={snap.url} target="_blank" rel="noreferrer" className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white">Abrir meu perfil</a>}
                </span>
              </div>
              {!focus && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">Defina a vaga de foco nas Configurações para a análise comparar o perfil com ela.</p>}
              <ul className="space-y-2">
                {advice.items.map((it) => (
                  <li key={it.title} className={`rounded-lg border p-3 ${LEVEL[it.level].cls}`}>
                    <div className="flex items-center gap-2 font-semibold text-slate-800">
                      <span className={`h-2 w-2 rounded-full ${LEVEL[it.level].dot}`} />{it.title}
                      <span className="ml-auto text-xs font-medium text-slate-500">{LEVEL[it.level].label}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-slate-700">{it.detail}</p>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-slate-400">As sugestões usam só o que está no seu currículo e nas habilidades confirmadas. Textos prontos para colar ficam na aba “Gerar perfis”.</p>
              <SkillsPanel ext={ext} prefs={prefs} skills={skills} setSkills={setSkills} resume={resume} snap={snap} />
            </>
          )}
          {msg && <p className="text-amber-700">{msg}</p>}
        </div>
      </aside>
    </div>
  )
}
