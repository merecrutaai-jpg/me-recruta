import { useEffect, useState } from 'react'
import { useStored } from './supabase'
import { cleanText } from './text'
import { exclusionList, excludedBy } from './exclusions'
import { acceptedModes, modeLabel } from './workModes'
import AnswerPanel from './AnswerPanel'
import { AUTO_PLATFORMS, autoCfg } from './autoApply'

// Fila de candidatura automática. A extensão abre cada vaga em segundo plano, confere empresa e
// modalidade, clica em "Quero me candidatar", recusa ofertas pagas e para em questionário/login.
export const QUEUE_KEY = 'er.applyQueue'
const AUTO = { catho: /^https:\/\/www\.catho\.com\.br\/vagas\/[^/]+\/\d+\/?$/, linkedin: /^https:\/\/www\.linkedin\.com\/jobs\/view\/\d+\/?$/, indeed: /^https:\/\/[a-z]{2,3}\.indeed\.com\/(viewjob|rc\/clk)\?/ }
const LABEL = { fila: 'Na fila', enviada: 'Enviada', ja: 'Já enviada antes', pulada: 'Pulada', voce: 'Precisa de você', erro: 'Não enviada' }
const TONE = { fila: 'bg-slate-100 text-slate-700', enviada: 'bg-emerald-100 text-emerald-800', ja: 'bg-emerald-50 text-emerald-700', pulada: 'bg-slate-100 text-slate-500', voce: 'bg-amber-100 text-amber-800', erro: 'bg-red-100 text-red-700' }

export function queueItem({ url, title, company, modes, platform }) {
  const raw = String(url || '').split('#')[0]
  // Indeed identifica a vaga pelo ?jk=; nos outros sites o link limpo basta.
  const jk = /indeed\.com/.test(raw) && (raw.match(/[?&]jk=([a-z0-9]+)/i) || [])[1]
  const u = jk ? `https://br.indeed.com/viewjob?jk=${jk}` : raw.split('?')[0]
  const plat = platform || (/catho\.com\.br/.test(u) ? 'catho' : /gupy\.io/.test(u) ? 'gupy' : /linkedin\.com/.test(u) ? 'linkedin' : /indeed\.com/.test(u) ? 'indeed' : /solides/.test(u) ? 'solides' : 'outra')
  return { id: u, url: u, title: String(title || '').trim() || u, company: String(company || '').trim(), modes: modes || [], platform: plat, status: 'fila', addedAt: new Date().toISOString() }
}

export default function ApplyQueue({ ext, prefs, setPrefs, apps, setApps, resume }) {
  const [queue, setQueue] = useStored(QUEUE_KEY, [])
  const [link, setLink] = useState('')
  const [err, setErr] = useState('')
  const [confirm, setConfirm] = useState(null) // itens aguardando o "pode enviar"
  const [answering, setAnswering] = useState(null)
  const [cvBusy, setCvBusy] = useState('')

  // Currículo desta vaga: texto da vaga (lido pela extensão) + currículo base → PDF (sem texto novo).
  const makeCv = async (q, open = true) => {
    setErr(''); setCvBusy(q.id)
    try {
      const jt = await ext.jobText(q.url)
      if (!jt?.text) throw new Error(jt?.error || 'Não consegui ler a vaga.')
      const { jobPdf } = await import('./cvPdf')
      const f = jobPdf(resume, jt.text, q.title)
      await ext.setJobCv(q.url, { name: f.name, type: f.type, dataUrl: f.dataUrl })
      setQueue((x) => x.map((y) => (y.id === q.id ? { ...y, cvHighlights: f.highlights, cvAt: new Date().toISOString() } : y)))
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
      // Vagas enviadas pelo agendamento que ainda não estão na fila entram nela.
      const extra = job.results.filter((r) => !q0.some((x) => x.id === r.id)).map((r) => ({ ...queueItem({ url: r.url, title: r.title, company: r.company, platform: r.platform }), id: r.id, auto: true }))
      return [...extra, ...q0]
    })
    setQueue((q) => q.map((it) => {
      const r = job.results.find((x) => x.id === it.id)
      if (!r || it.resultAt === r.at) return it
      const status = r.ok ? (r.already ? 'ja' : 'enviada') : r.skipped ? 'pulada' : r.needs ? 'voce' : 'erro'
      const ai = (r.autoAnswers || []).filter((a) => a.resposta).map((a) => `${a.label} → ${a.resposta}`).join(' · ')
      const note = r.ok ? `${r.evidence || ''}${ai ? ` · respostas da IA: ${ai}` : r.answered ? ' (com as suas respostas ao questionário)' : ''}` : r.needs === 'verificacao' ? r.error : r.error && r.needs ? r.error : r.needs === 'questionario' ? (r.unknownFormat ? 'A vaga tem um questionário num formato que o sistema ainda não preenche: responda na página da vaga.' : 'A vaga tem questionário: clique em Responder.') : r.needs === 'login' ? 'A plataforma pediu login/cadastro.' : r.error
      return { ...it, status, note, questions: r.questions?.length ? r.questions : it.questions || [], unknownFormat: !!r.unknownFormat, resultAt: r.at }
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
        setQueue((q) => [...items.filter((i) => !q.some((x) => x.id === i.id)).map((i) => ({ ...queueItem(i), id: i.id, auto: true, note: 'Encontrada pelo envio diário' })), ...q])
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
    if (queue.some((q) => q.id === it.id)) return setErr('Essa vaga já está na fila.')
    setQueue((q) => [it, ...q]); setLink('')
  }
  const pending = queue.filter((q) => q.status === 'fila' && AUTO[q.platform])
  const retryable = queue.filter((q) => (q.status === 'erro' || q.status === 'voce') && AUTO[q.platform] && !q.unknownFormat)
  const start = async (items) => {
    setConfirm(null)
    const blocked = items.filter((i) => excludedBy(i.company, excluded))
    if (blocked.length) setQueue((q) => q.map((x) => (blocked.some((b) => b.id === x.id) ? { ...x, status: 'pulada', note: `não candidatar: ${excludedBy(x.company, excluded)}` } : x)))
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
      {queue.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {queue.map((q) => (
            <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 flex-1">
                <a href={q.url} target="_blank" rel="noreferrer" className="font-medium text-sky-700 hover:underline">{cleanText(q.title)}</a>
                {q.company ? <span className="text-slate-500"> · {cleanText(q.company)}</span> : <span className="text-slate-400"> · empresa não informada na vaga</span>}
                {!AUTO[q.platform] && <span className="ml-1 text-xs text-slate-400">(candidatura automática ainda não disponível nesta plataforma)</span>}
                {q.note && <span className="block text-xs text-slate-500">{q.note}</span>}
                {q.cvHighlights && <span className="block text-xs text-sky-700">Currículo desta vaga destaca: {q.cvHighlights.join(', ') || 'nenhuma competência citada na vaga'}</span>}
                {q.questions?.length > 0 && q.status === 'voce' && <span className="block text-xs text-amber-700">Perguntas: {q.questions.map((x) => cleanText(typeof x === 'string' ? x : x.label)).join(' · ')}</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[q.status]}`}>{LABEL[q.status]}</span>
                <button onClick={() => makeCv(q)} disabled={!ext.installed || cvBusy === q.id} title={!ext.installed ? 'O currículo desta vaga precisa da extensão para ler a vaga. Sem ela, use o PDF do currículo base na aba “Currículo base”.' : 'PDF com o seu currículo base, competências que a vaga cita primeiro'} className="rounded border border-slate-300 px-2 py-0.5 text-xs disabled:opacity-50">{cvBusy === q.id ? 'Gerando…' : 'Currículo desta vaga'}</button>
                {q.status === 'voce' && q.questions?.length > 0 && typeof q.questions[0] === 'object' && !q.unknownFormat && <button onClick={() => setAnswering(q)} className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">Responder</button>}
                {q.status !== 'fila' && q.status !== 'enviada' && q.status !== 'ja' && <button onClick={() => setQueue((x) => x.map((y) => (y.id === q.id ? { ...y, status: 'fila', note: '' } : y)))} className="text-xs text-sky-700">Tentar de novo</button>}
                <button onClick={() => setQueue((x) => x.filter((y) => y.id !== q.id))} className="text-xs text-slate-400 hover:text-red-600">Tirar</button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {answering && (
        <AnswerPanel item={answering} prefs={prefs} setPrefs={setPrefs} resume={resume} onClose={() => setAnswering(null)}
          onSend={(answers) => {
            const it = { ...answering, answers, status: 'fila', note: 'Respostas prontas: enviando…' }
            setQueue((x) => x.map((y) => (y.id === it.id ? it : y))); setAnswering(null)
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
