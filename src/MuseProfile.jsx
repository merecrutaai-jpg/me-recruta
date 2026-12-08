import {
  MUSE_PROFILE_PLATFORMS, MUSE_PROFILE_STATUSES, museProfileItems,
  setMuseProfileItem, setMuseProfileSummary, clearMuseProfile, museProfileCounts,
} from './queue'
import { PLATFORMS } from './platforms'

// Análise de perfil no Modo Muse (celular sem extensão, 08/12/2026): o Muse
// abre o perfil em cada plataforma no navegador, compara com o currículo
// base e registra aqui o que melhorar. O app só exibe e registra — a
// análise em si é feita pelo agente navegando (a análise automática da aba
// "Plano por plataforma" precisa da extensão). Nada aqui envia currículo
// nem toca na fila: é só o registro da análise, em `er.museProfile`.
export default function MuseProfile({ museProfile, setMuseProfile, prefs }) {
  const counts = museProfileCounts(museProfile)
  // LinkedIn: usa a URL do próprio perfil cadastrada em Configurações,
  // quando existir; senão, a página do perfil logado (/in/me/).
  const profileHome = (p) => (p.id === 'linkedin' && prefs?.linkedinUrl ? String(prefs.linkedinUrl) : p.home)
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <h3 className="text-sm font-medium">Análise de perfil com a ajuda do Muse</h3>
      <p className="mt-1 text-xs text-slate-500">O Muse abre seu perfil em cada plataforma no navegador, compara com o currículo base e registra aqui o que melhorar — foto, título, resumo, experiência, habilidades e o resto do checklist. A análise é feita navegando; o app só exibe e guarda o registro. Para corrigir, abra o perfil no site e ajuste por lá (ou peça ao Muse na próxima rodada).</p>
      {counts.analyzed > 0 && <p className="mt-2 text-xs text-slate-500">{counts.analyzed} de 6 perfis analisados · {counts.melhorar} item(ns) para melhorar · {counts.falta} faltando · {counts.ok} certo(s)</p>}
      <ul className="mt-3 space-y-3">
        {MUSE_PROFILE_PLATFORMS.map((p) => {
          const name = PLATFORMS.find((x) => x.id === p.id)?.name || p.id
          const entry = museProfile?.[p.id] || null
          const items = entry?.items || []
          const itemOf = (id) => items.find((x) => x.id === id) || {}
          const setItem = (itemId, status, note) => setMuseProfile((pr) => setMuseProfileItem(pr, p.id, itemId, status, note))
          return (
            <li key={p.id} className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-medium">{name}</span>
                  <span className="ml-2 text-xs text-slate-500">{entry?.updatedAt ? `Analisado em ${new Date(entry.updatedAt).toLocaleString('pt-BR')}` : 'Ainda não analisado'}</span>
                </div>
                <span className="flex items-center gap-2">
                  <a href={profileHome(p)} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">Abrir perfil</a>
                  {entry && <button onClick={() => setMuseProfile((pr) => clearMuseProfile(pr, p.id))} className="text-xs text-slate-400 hover:text-red-600">Limpar análise</button>}
                </span>
              </div>
              <ul className="mt-2 space-y-2">
                {museProfileItems(p.id).map((item) => {
                  const cur = itemOf(item.id)
                  return (
                    <li key={item.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1">{item.label}</span>
                      {cur.status && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${MUSE_PROFILE_STATUSES[cur.status]?.tone || ''}`}>{MUSE_PROFILE_STATUSES[cur.status]?.label || cur.status}</span>}
                      <select value={cur.status || ''} onChange={(e) => setItem(item.id, e.target.value, cur.note || '')} className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-slate-900" aria-label={`${item.label} — status`}>
                        <option value="">Não analisado</option>
                        <option value="ok">OK</option>
                        <option value="melhorar">Melhorar</option>
                        <option value="falta">Faltando</option>
                      </select>
                      <input value={cur.note || ''} onChange={(e) => setItem(item.id, cur.status || '', e.target.value)} placeholder="Nota — o que melhorar" className="w-64 rounded border border-slate-300 px-2 py-1 text-xs outline-none focus:border-slate-900" aria-label={`${item.label} — nota`} />
                    </li>
                  )
                })}
              </ul>
              <label className="mt-2 block text-xs text-slate-500">Resumo da análise
                <textarea value={entry?.resumo || ''} onChange={(e) => setMuseProfile((pr) => setMuseProfileSummary(pr, p.id, e.target.value))} rows={2} placeholder="Resumo do que melhorar neste perfil" className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1 text-sm outline-none focus:border-slate-900" />
              </label>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
