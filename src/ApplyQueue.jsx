import { useEffect, useMemo, useState } from 'react'
import { supabase, useStored } from './supabase'
import { cleanText } from './text'
import { exclusionList, excludedBy } from './exclusions'
import { acceptedModes, modeLabel } from './workModes'
import AnswerPanel from './AnswerPanel'
import { AUTO_PLATFORMS, autoCfg } from './autoApply'
import { PLATFORMS } from './platforms'
import UsagePanel from './Usage'
import {
  QUEUE_STATUSES, QUEUE_LABEL, QUEUE_TONE,
  normalizeUrl, dedupeKey, migrateQueue, upsertQueueItems, failureReason,
  confirmOutcome, appRecord, queueCounts, paginate, learnAnswer,
} from './queue'

// Fila de candidatura automática. A extensão abre cada vaga em segundo plano, confere empresa e
// modalidade, clica em "Quero me candidatar", recusa ofertas pagas e para em questionário/login.
// Fase 2 — Fila única: os mesmos estados servem ao modo manual e ao modo com extensão;
// a confirmação manual em 1 clique alimenta Candidaturas e o Painel.
export const QUEUE_KEY = 'er.applyQueue'
const PAGE_SIZE = 10
const AUTO = { catho: /^https:\/\/www\.catho\.com\.br\/vagas\/[^/]+\/\d+\/?$/, linkedin: /^https:\/\/www\.linkedin\.com\/jobs\/view\/\d+\/?$/, indeed: /^https:\/\/[a-z]{2,3}\.indeed\.com\/(viewjob|rc\/clk)\?/ }

export function queueItem({ url, title, company, modes, platform }) {
  const u = normalizeUrl(url)
  const plat = platform || (/catho\.com\.br/.test(u) ? 'catho' : /gupy\.io/.test(u) ? 'gupy' : /linkedin\.com/.test(u) ? 'linkedin' : /indeed\.com/.test(u) ? 'indeed' : /solides/.test(u) ? 'solides' : 'outra')
  return { id: u, url: u, title: String(title || '').trim() || u, company: String(company || '').trim(), modes: modes || [], platform: plat, status: 'fila', addedAt: new Date().toISOString() }
}

export default function ApplyQueue({ ext, prefs, setPrefs, apps, setApps, resume, onEditBankAnswer }) {
  const [queueRaw, setQueue] = useStored(QUEUE_KEY, [])
  // Migra estados antigos e elimina duplicatas guardadas (uma única vez por mudança).
  const migrated = useMemo(() => migrateQueue(queueRaw), [queueRaw])
  const queue = migrated.items
  useEffect(() => {
    if (migrated.changed || migrated.removed > 0) setQueue(migrated.items)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [migrated.changed, migrated.removed])
  const [link, setLink] = useState('')
  const [err, setErr] = useState('')
  const [confirm, setConfirm] = useState(null) // itens aguardando o "pode enviar"
  const [answering, setAnswering] = useState(null)
  const [cvBusy, setCvBusy] = useState('')
  const [statusFilter, setStatusFilter] = useState('todos')
  const [platformFilter, setPlatformFilter] = useState('todas')
  const [page, setPage] = useState(1)
  const [skipFor, setSkipFor] = useState(null)
  const [skipReason, setSkipReason] = useState('')
  const [learnedMsg, setLearnedMsg] = useState('')

  // Currículo desta vaga: texto da vaga (lido pela extensão) + currículo base → PDF (sem texto novo).
  const makeCv = async (q, open = true) => {
    setErr(''); setCvBusy(q.id)
    try {
      const jt = await ext.jobText(q.url)
      if (!jt?.text) throw new Error(jt?.error || 'Não consegui ler a vaga.')
      const { jobPdf } = await import('./cvPdf')
      const f = jobPdf(resume, jt.text, q.title)
      await ext.setJobCv(q.url, { name: f.name, type: f.type, dataUrl: f.dataUrl })
      // Currículo desta vaga gerado = kit pronto (Fase 2; o kit completo com PDF
      // e respostas é Fase 1 — aqui o estado marca o que já existe).
      setQueue((x) => x.map((y) => (y.id === q.id ? { ...y, cvHighlights: f.highlights, cvAt: new Date().toISOString(), status: y.status === 'fila' ? 'kit' : y.status } : y)))
      if (open) { const w = window.open(); if (w) w.document.write(`<title>${f.name}</title><iframe src="${f.dataUrl}" style="border:0;position:fixed;inset:0;width:100%;height:100%"></iframe>`) }
    } catch (e) { setErr(e.message) }
    setCvBusy('')
  }
  const job = ext.applyJob
  const excluded = exclusionList(prefs, resume).all
  const sent = apps.filter((a) => a.status && a.status !== 'Aguardando sua confirmação').length
  const needConfirm = prefs.confirmFirst !== false && sent < 3

  // Acompanha a fila em andamento e aplica os resultados.
  useEffect(() => {
    if (!job?.running) return
    const t = setInterval(() => ext.applyJobGet(), 2000)
    return () => clearInterval(t)
  }, [job?.running]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!job?.results?.length) return
    setQueue((q0) => {
      // Vagas enviadas pelo agendamento que ainda não estão na fila entram nela
      // (sem duplicar: mesma URL normalizada + empresa + título).
      const extra = job.results.filter((r) => !q0.some((x) => dedupeKey(x) === dedupeKey(r))).map((r) => ({ ...queueItem({ url: r.url, title: r.title, company: r.company, platform: r.platform }), id: normalizeUrl(r.url), auto: true }))
      return upsertQueueItems(q0, extra)
    })
    setQueue((q) => q.map((it) => {
      const r = job.results.find((x) => x.id === it.id)
      if (!r || it.resultAt === r.at) return it
      // Estados únicos da Fase 2 + motivo de falha específico (nunca genérico).
      const fail = failureReason(r)
      const status = r.ok ? 'enviada' : r.skipped ? 'pulada' : r.needs ? 'voce' : 'nao-enviada'
      const ai = (r.autoAnswers || []).filter((a) => a.resposta).map((a) => `${a.label} → ${a.resposta}`).join(' · ')
      const note = r.ok ? `${r.evidence || ''}${ai ? ` · respostas da IA: ${ai}` : r.answered ? ' (com as suas respostas ao questionário)' : ''}${r.already ? ' (já enviada antes)' : ''}` : fail.message
      return { ...it, status, note, failure: r.ok ? undefined : fail, questions: r.questions?.length ? r.questions : it.questions || [], unknownFormat: !!r.unknownFormat, resultAt: r.at }
    }))
    const ok = job.results.filter((r) => r.ok && !r.already)
    if (ok.length) {
      setApps((a) => {
        const add = ok.filter((r) => !a.some((x) => x.link === r.url)).map((r) => ({
          id: crypto.randomUUID?.() ?? String(Date.now() + Math.random()), platform: r.platform || 'catho', company: cleanText(r.company), role: cleanText(r.title), link: r.url, fit: '', status: 'Enviada', date: new Date(r.at).toLocaleDateString('pt-BR'), auto: true,
        }))
        return add.length ? [...add, ...a] : a
      })
    }
  }, [job?.done, job?.finishedAt]) // eslint-disable-line react-hooks/exhaustive-deps

  // Vagas que o agendamento encontrou enquanto ainda pede confirmação (3 primeiras): entram na fila.
  const [daily, setDaily] = useState(null)
  useEffect(() => {
    if (!ext.installed) return
    ext.dailyStatus().then((d) => {
      setDaily(d)
      const items = d?.found?.items || []
      if (items.length) {
        setQueue((q) => upsertQueueItems(q, items.map((i) => ({ ...queueItem(i), id: normalizeUrl(i.id || i.url), auto: true, note: 'Encontrada pelo envio diário' }))))
        ext.clearAutoFound()
      }
    })
  }, [ext.installed]) // eslint-disable-line react-hooks/exhaustive-deps
  const auto = autoCfg(prefs)
  const todayKey = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
  const todayLog = daily?.log?.[todayKey] || {}

  const add = () => {
    setErr('')
    const it = queueItem({ url: link.trim() })
    if (!/^https:\/\//.test(it.url)) return setErr('Cole o link da vaga.')
    if (queue.some((q) => dedupeKey(q) === dedupeKey(it))) return setErr('Essa vaga já está na fila.')
    setQueue((q) => [it, ...q]); setLink('')
  }
  const pending = queue.filter((q) => (q.status === 'fila' || q.status === 'kit') && AUTO[q.platform])
  const retryable = queue.filter((q) => (q.status === 'nao-enviada' || q.status === 'voce') && AUTO[q.platform] && !q.unknownFormat)

  // Confirmação em 1 clique (Fase 2): alimenta a fila e Candidaturas ao mesmo
  // tempo — a confirmação manual cria o registro que aparece no Painel e no
  // relatório copiável.
  const confirmManual = (q, outcome, note = '') => {
    const updated = confirmOutcome(q, outcome, note)
    setQueue((x) => x.map((y) => (y.id === q.id ? updated : y)))
    if (outcome === 'enviada') {
      const rec = appRecord(updated)
      setApps((a) => (a.some((x) => x.link === rec.link) ? a.map((x) => (x.link === rec.link ? { ...x, status: 'Enviada', date: rec.date } : x)) : [rec, ...a]))
    }
    setSkipFor(null); setSkipReason('')
  }
  const markOpened = (q) => {
    if (q.status === 'fila' || q.status === 'kit') {
      setQueue((x) => x.map((y) => (y.id === q.id ? { ...y, status: 'aberta', openedAt: new Date().toISOString() } : y)))
    }
  }
  // "Aprender resposta": salva as respostas do item no banco, sem reabrir a
  // edição em outra tela. Valida no servidor (POST /api/qa/learn) e grava
  // no banco local mesmo se a rede falhar.
  const learnFromItem = async (q) => {
    setLearnedMsg('')
    const entries = Object.entries(q.answers || {}).filter(([, v]) => String(v || '').trim())
    if (!entries.length) { setLearnedMsg('Nenhuma resposta para salvar neste item.'); return }
    const { data } = await supabase.auth.getSession().catch(() => ({ data: null }))
    const token = data?.session?.access_token || ''
    let saved = 0, skipped = 0
    const learned = {}
    for (const [qid, text] of entries) {
      const label = q.questions?.find((x) => String(x.id) === String(qid))?.label || qid
      const res = learnAnswer(label, text)
      if (!res.ok) { skipped++; continue }
      learned[res.key] = res.answer
      saved++
      if (token) {
        fetch('/api/qa/learn', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ question: res.question, answer: res.answer }) }).catch(() => {})
      }
    }
    if (saved) setPrefs((p) => ({ ...p, answerBank: { ...(p.answerBank || {}), ...learned } }))
    setLearnedMsg(saved ? `${saved} resposta(s) salva(s) no banco de respostas.${skipped ? ` ${skipped} ignorada(s) (dado pessoal ou vazia).` : ''}` : 'Nenhuma resposta pôde ser salva (dado pessoal ou vazia).')
  }
  const start = async (items) => {
    setConfirm(null)
    const blocked = items.filter((i) => excludedBy(i.company, excluded))
    if (blocked.length) setQueue((q) => q.map((x) => (blocked.some((b) => b.id === x.id) ? { ...x, status: 'pulada', skipReason: `não candidatar: ${excludedBy(x.company, excluded)}`, note: `não candidatar: ${excludedBy(x.company, excluded)}` } : x)))
    const go = items.filter((i) => !blocked.includes(i))
    if (!go.length) return
    const r = await ext.applyJobs(go)
    if (!r?.ok) setErr(r?.error || 'A extensão não respondeu. Atualize a extensão (versão 0.9 ou mais nova).')
    await ext.applyJobGet()
  }

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Candidatura automática</h2>
          <p className="text-sm text-slate-500">A extensão abre cada vaga em segundo plano e se candidata com o seu currículo da plataforma. Ela pula empresas da sua lista de exclusão e modalidades fora de “{modeLabel(acceptedModes(prefs))}”, recusa ofertas pagas responde questionários com a IA (só com fatos do seu currículo e das Configurações) e segue até o fim da fila; você pode pausar, continuar ou parar. Hoje funciona na Catho, no LinkedIn (Candidatura simplificada) e no Indeed (candidatura pelo Indeed).</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!job?.running && <button disabled={!ext.installed || !pending.length} title={!ext.installed ? 'O envio automático precisa da extensão instalada. Sem ela, abra a vaga e candidate-se manualmente.' : !pending.length ? 'Nenhuma vaga na fila para as plataformas com envio automático.' : 'Enviar as vagas da fila'}
            onClick={() => (needConfirm ? setConfirm(pending) : start(pending))}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            {`Iniciar envio${pending.length ? ` (${pending.length})` : ''}`}
          </button>}
          {!ext.installed && !job?.running && <span className="text-xs text-slate-500">Envio automático indisponível sem a extensão — abra cada vaga pelo link e candidate-se manualmente.</span>}
          {job?.running && <span className="text-sm text-slate-600">{job.paused ? 'Pausado' : job.ctl === 'pause' ? 'Pausando (termina a vaga atual)' : job.ctl === 'stop' ? 'Parando (termina a vaga atual)' : 'Enviando'} {job.done}/{job.total}</span>}
          {job?.running && !job.paused && job.ctl !== 'pause' && <button onClick={async () => { await ext.applyPause(); ext.applyJobGet() }} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">Pausar</button>}
          {job?.running && (job.paused || job.ctl === 'pause') && <button onClick={async () => { await ext.applyResume(); ext.applyJobGet() }} className="rounded-lg bg-slate-900 px-3 py-2 text-sm text-white">Continuar</button>}
          {job?.running && <button onClick={async () => { await ext.applyStop(); ext.applyJobGet() }} className="rounded-lg border border-rose-300 px-3 py-2 text-sm text-rose-700">Parar</button>}
          {!job?.running && retryable.length > 0 && <button disabled={!ext.installed} title={!ext.installed ? 'O envio automático precisa da extensão instalada.' : 'Tentar de novo as vagas que falharam'} onClick={() => { setQueue((q) => q.map((x) => (retryable.some((r) => r.id === x.id) ? { ...x, status: 'fila', note: 'na fila de novo' } : x))); start(retryable) }}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm">Reiniciar as que falharam ({retryable.length})</button>}
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Envio diário: {auto.enabled ? `ligado a partir das ${auto.hour}h — ` + AUTO_PLATFORMS.filter((p) => p.ready).map((p) => `${p.name} ${auto.platforms[p.id]?.on ? `${todayLog[p.id] || 0}/${auto.platforms[p.id].limit} hoje` : 'pausado'}`).join(' · ') : 'desligado (Configurações)'}
        {daily?.state?.lastAt && ` · última busca: ${new Date(daily.state.lastAt).toLocaleString('pt-BR')}`}
        {auto.enabled && ext.installed && <button onClick={async () => { await ext.dailyRun(); setTimeout(() => ext.applyJobGet(), 3000) }} className="ml-2 text-sky-700 underline">rodar agora</button>}
      </p>
      <div className="flex gap-2">
        <input value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Cole o link de uma vaga da Catho, LinkedIn ou Indeed (ou adicione pela tela Mercado)"
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900" />
        <button onClick={add} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium">Adicionar à fila</button>
      </div>
      {err && <p className="text-sm text-red-700">{err}</p>}
      {job?.running && job.current && <p className="text-sm text-sky-700">Agora: {job.current}</p>}
      {!job?.running && job?.stopped && job?.pending?.length > 0 && <p className="text-sm text-slate-600">Envio parado com {job.pending.length} vaga(s) sem tentar: elas continuam na fila.</p>}
      <UsagePanel queue={queue} apps={apps} prefs={prefs} />
      {(() => {
        const counts = queueCounts(queue)
        const filtered = queue.filter((q) => (statusFilter === 'todos' || q.status === statusFilter) && (platformFilter === 'todas' || q.platform === platformFilter))
        const { pageItems, page: cur, pages, total } = paginate(filtered, page, PAGE_SIZE)
        return (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-slate-500">Filtrar:</span>
              {['todos', ...QUEUE_STATUSES].map((f) => (
                <button key={f} onClick={() => { setStatusFilter(f); setPage(1) }}
                  className={`rounded-full px-3 py-1 ${statusFilter === f ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white'}`}>
                  {f === 'todos' ? `Todas (${queue.length})` : `${QUEUE_LABEL[f]} (${counts[f] || 0})`}
                </button>
              ))}
              <select value={platformFilter} onChange={(e) => { setPlatformFilter(e.target.value); setPage(1) }} className="rounded-full border border-slate-200 bg-white px-3 py-1" aria-label="Filtrar por plataforma">
                <option value="todas">Todas as plataformas</option>
                {PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            {learnedMsg && <p className="text-sm text-emerald-700">{learnedMsg}</p>}
            {queue.length > 0 && (
              <>
                <ul className="divide-y divide-slate-100 text-sm">
                  {pageItems.map((q) => (
                    <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="min-w-0 flex-1">
                        <a href={q.url} target="_blank" rel="noreferrer" onClick={() => markOpened(q)} className="font-medium text-sky-700 hover:underline">{cleanText(q.title)}</a>
                        {q.company ? <span className="text-slate-500"> · {cleanText(q.company)}</span> : <span className="text-slate-400"> · empresa não informada na vaga</span>}
                        {!AUTO[q.platform] && <span className="ml-1 text-xs text-slate-400">(candidatura automática ainda não disponível nesta plataforma)</span>}
                        {q.failure && <span className="block text-xs text-red-700">{q.failure.message}</span>}
                        {q.note && !q.failure && <span className="block text-xs text-slate-500">{q.note}</span>}
                        {q.status === 'pulada' && q.skipReason && <span className="block text-xs text-slate-500">Motivo: {q.skipReason}</span>}
                        {q.confirmedAt && q.status === 'enviada' && <span className="block text-xs text-slate-500">Confirmada em {new Date(q.confirmedAt).toLocaleDateString('pt-BR')}{q.confirmedMode === 'manual' ? ' (manual)' : ' (automática)'}</span>}
                        {q.cvHighlights && <span className="block text-xs text-sky-700">Currículo desta vaga destaca: {q.cvHighlights.join(', ') || 'nenhuma competência citada na vaga'}</span>}
                        {q.questions?.length > 0 && q.status === 'voce' && (
                          <span className="block text-xs text-amber-700">Perguntas: {q.questions.map((x) => cleanText(typeof x === 'string' ? x : x.label)).join(' · ')}
                            {typeof q.questions[0] === 'object' && onEditBankAnswer && <button onClick={() => onEditBankAnswer(q.questions[0].label)} className="ml-2 underline">Editar resposta no banco</button>}
                          </span>
                        )}
                        {skipFor === q.id && (
                          <span className="mt-1 flex flex-wrap items-center gap-2">
                            <input value={skipReason} onChange={(e) => setSkipReason(e.target.value)} placeholder="Motivo (ex.: fora da faixa salarial)" className="w-64 rounded border border-slate-300 px-2 py-1 text-xs outline-none focus:border-slate-900" />
                            <button onClick={() => confirmManual(q, 'pulada', skipReason.trim())} className="rounded border border-slate-300 px-2 py-1 text-xs">Confirmar pulo</button>
                            <button onClick={() => { setSkipFor(null); setSkipReason('') }} className="text-xs text-slate-400">Cancelar</button>
                          </span>
                        )}
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${QUEUE_TONE[q.status] || QUEUE_TONE.fila}`}>{QUEUE_LABEL[q.status] || q.status}</span>
                        <button onClick={() => makeCv(q)} disabled={!ext.installed || cvBusy === q.id} title={!ext.installed ? 'O currículo desta vaga precisa da extensão para ler a vaga. Sem ela, use o PDF do currículo base na aba “Currículo base”.' : 'PDF com o seu currículo base, competências que a vaga cita primeiro'} className="rounded border border-slate-300 px-2 py-0.5 text-xs disabled:opacity-50">{cvBusy === q.id ? 'Gerando…' : 'Currículo desta vaga'}</button>
                        {q.status === 'voce' && q.questions?.length > 0 && typeof q.questions[0] === 'object' && !q.unknownFormat && <button onClick={() => setAnswering(q)} className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">Responder</button>}
                        {q.answers && Object.values(q.answers).some((v) => String(v || '').trim()) && (
                          <button onClick={() => learnFromItem(q)} title="Salvar as respostas deste item no banco de respostas, sem abrir outra tela" className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">Salvar respostas no banco</button>
                        )}
                        {q.status !== 'enviada' && (
                          <>
                            <button onClick={() => confirmManual(q, 'enviada')} title="Confirmar em 1 clique: registra a candidatura em Candidaturas e no Painel" className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">Marquei como enviada</button>
                            <button onClick={() => { setSkipFor(q.id); setSkipReason('') }} className="rounded border border-slate-300 px-2 py-0.5 text-xs">Pulei</button>
                            <button onClick={() => confirmManual(q, 'voce', 'Precisa de ajuda — revise as respostas ou a vaga.')} className="rounded border border-amber-300 px-2 py-0.5 text-xs text-amber-800">Precisa de ajuda</button>
                          </>
                        )}
                        {q.status !== 'fila' && q.status !== 'kit' && q.status !== 'enviada' && <button onClick={() => setQueue((x) => x.map((y) => (y.id === q.id ? { ...y, status: 'fila', note: '', failure: undefined, skipReason: '' } : y)))} className="text-xs text-sky-700">Tentar de novo</button>}
                        <button onClick={() => setQueue((x) => x.filter((y) => y.id !== q.id))} className="text-xs text-slate-400 hover:text-red-600">Tirar</button>
                      </span>
                    </li>
                  ))}
                </ul>
                {total > PAGE_SIZE && (
                  <div className="flex items-center justify-between pt-2 text-sm text-slate-500">
                    <span>Mostrando {pageItems.length} de {total} vaga(s) · página {cur} de {pages}</span>
                    <span className="flex gap-2">
                      <button disabled={cur <= 1} onClick={() => setPage(cur - 1)} className="rounded border border-slate-300 px-3 py-1 disabled:opacity-50">← Anterior</button>
                      <button disabled={cur >= pages} onClick={() => setPage(cur + 1)} className="rounded border border-slate-300 px-3 py-1 disabled:opacity-50">Próxima →</button>
                    </span>
                  </div>
                )}
              </>
            )}
            {queue.length === 0 && <p className="text-sm text-slate-400">A fila está vazia. Cole um link de vaga acima ou adicione vagas pela tela Mercado.</p>}
            {queue.length > 0 && filtered.length === 0 && <p className="text-sm text-slate-400">Nenhuma vaga neste filtro.</p>}
          </>
        )
      })()}

      {answering && (
        <AnswerPanel item={answering} prefs={prefs} setPrefs={setPrefs} resume={resume} onClose={() => setAnswering(null)}
          onSend={(answers) => {
            const it = { ...answering, answers, status: 'fila', note: 'Respostas prontas: enviando…' }
            setQueue((x) => x.map((y) => (y.id === it.id ? it : y))); setAnswering(null)
            // Sem extensão não há envio automático: as respostas ficam prontas
            // no item (e no banco, se marcado) para candidatar manualmente.
            if (!ext.installed) {
              setQueue((x) => x.map((y) => (y.id === it.id ? { ...it, status: 'kit', note: 'Respostas prontas — abra a vaga e candidate-se manualmente.' } : y)))
              return
            }
            start([it])
          }} />
      )}
      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-lg font-semibold">Pode enviar estas candidaturas?</h3>
            <p className="mt-1 text-sm text-slate-500">Nas 3 primeiras candidaturas o sistema pede a sua confirmação. Vai o seu currículo da plataforma (confira em Configurações e no cartão da plataforma).</p>
            <ul className="my-3 space-y-1 text-sm">{confirm.map((c) => <li key={c.id}>• <a href={c.url} target="_blank" rel="noreferrer" className="text-sky-700 underline">{c.title}</a>{c.company ? ` — ${c.company}` : ''}
              <button onClick={() => makeCv(c)} className="ml-2 text-xs text-sky-700 underline">ver currículo desta vaga</button></li>)}</ul>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirm(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium">Agora não</button>
              <button onClick={() => start(confirm)} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white">Pode enviar</button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
