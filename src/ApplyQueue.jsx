import { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Pause, Square, RotateCcw, FileText, Send, Plus } from 'lucide-react'
import { supabase, useStored } from './supabase'
import { cleanText } from './text'
import { exclusionList, excludedBy } from './exclusions'
import { acceptedModes, allModes, modeLabel } from './workModes'
import AnswerPanel from './AnswerPanel'
import { autoCfg, prepareLimits } from './autoApply'
import { PLATFORMS } from './platforms'
import UsagePanel from './Usage'
import JobKit from './JobKit'
import MuseProfile from './MuseProfile'
import MuseDailyPrompt from './MuseDailyPrompt'
import { importJob, prepareQueue, getKit, getServerUsage, listFocus } from './kitApi'
import { fetchGupyResults, collectMuseJobs } from './market'
import { searchLinks } from './searchLinks'
import { matchScore } from '../lib/kit.js'
import { PIPO } from './mascote'
import {
  QUEUE_STATUSES, QUEUE_LABEL, QUEUE_TONE,
  normalizeUrl, dedupeKey, migrateQueue, upsertQueueItems, failureReason,
  confirmOutcome, appRecord, queueCounts, paginate, learnAnswer,
  applyPrepareResults, SENDING_NOTE, isStuckSending, recoverStuckSending, missingBatchResults,
  usageToday, markMuseSearchOpened, prepareLocalSummary, lastRunLabel,
  isTestJob, validExternalUrl, externalAppRecord, externalDuplicate,
  MUSE_ROUND_KEY, MUSE_STOP_REASONS, museSendable, startMuseRound, museRoundProgress,
  advanceMuseRound, stopMuseRound, museStopItem,
  MUSE_SEARCH_KEY, MUSE_SEARCH_PLATFORMS, museSearchTerms, confirmMuseSent,
  MUSE_PROFILE_KEY, queueItem,
  BUSCAR_VAGAS_BATCH_KEY, BUSCAR_VAGAS_PEDIDO_KEY, startSearchBatch, batchLabel,
} from './queue'
import { buildServerSentKit, buildLocalSentKit, isValidSentKitRef, attachSentKit, attachSentKitToApp, sentKitLabel, pickSentKitSource } from './sentKit'

// Fila de candidatura automática. A extensão abre cada vaga em segundo plano, confere empresa e
// modalidade, clica em "Quero me candidatar", recusa ofertas pagas e para em questionário/login.
// Fase 2 — Fila única: os mesmos estados servem ao modo manual e ao modo com extensão;
// a confirmação manual em 1 clique alimenta Candidaturas e o Painel.
export const QUEUE_KEY = 'er.applyQueue'
const PAGE_SIZE = 10
const AUTO = { catho: /^https:\/\/www\.catho\.com\.br\/vagas\/[^/]+\/\d+\/?$/, linkedin: /^https:\/\/www\.linkedin\.com\/jobs\/view\/\d+\/?$/, indeed: /^https:\/\/[a-z]{2,3}\.indeed\.com\/(viewjob|rc\/clk)\?/, gupy: /^https:\/\/[a-z0-9-]+\.gupy\.io\/job\// }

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
  const [statusFilter, setStatusFilter] = useState('todos')
  const [platformFilter, setPlatformFilter] = useState('todas')
  const [page, setPage] = useState(1)
  const [skipFor, setSkipFor] = useState(null)
  const [skipReason, setSkipReason] = useState('')
  const [openMenuId, setOpenMenuId] = useState(null) // menu de ações do cartão (um aberto por vez)
  const [learnedMsg, setLearnedMsg] = useState('')
  // Kit da vaga (Fase 1): tela por vaga + importação pelo servidor.
  const [importMode, setImportMode] = useState('link')
  const [rawText, setRawText] = useState('')
  // Plataforma declarada no texto colado (o texto não tem URL para
  // detectar): vai para o servidor validada contra allowlist.
  const [rawPlatform, setRawPlatform] = useState('outra')
  const [importMsg, setImportMsg] = useState('')
  const [prepareBusy, setPrepareBusy] = useState(false)
  const [prepareMsg, setPrepareMsg] = useState('')
  const [kitItem, setKitItem] = useState(null)
  const [kitData, setKitData] = useState(null)
  const [kitLoading, setKitLoading] = useState(false)
  const [kitError, setKitError] = useState('')
  const [kitDownloadNote, setKitDownloadNote] = useState('')
  // Currículo enviado anexado (12/2026): mensagem de falha ao abrir o PDF
  // enviado, por item (id + texto) — sem ela, a falha sumiria em silêncio.
  const [sentKitMsg, setSentKitMsg] = useState({ id: '', text: '' })
  // Modo Muse (celular sem extensão): rodada guiada persistida como o resto
  // da fila (localStorage + user_state). O Muse abre cada vaga no navegador,
  // preenche com o kit, anexa o PDF e confirma; a rodada para com motivo em
  // login, verificação, teste ou pergunta sem resposta.
  const [museRound, setMuseRound] = useStored(MUSE_ROUND_KEY, null)
  const [museStopReason, setMuseStopReason] = useState('login')
  // Modo Muse: busca de vagas novas (persistida como o resto da fila).
  // Guarda as vagas encontradas, quando foram buscadas e com quais termos.
  const [museSearch, setMuseSearch] = useStored(MUSE_SEARCH_KEY, { jobs: [], at: null, terms: [] })
  const [museSearchBusy, setMuseSearchBusy] = useState(false)
  const [museSearchErr, setMuseSearchErr] = useState('')
  // Buscar vagas — nova fila (12/2026): o resumo do último lote iniciado
  // (persistido como o resto da fila) e o pedido vindo de "Gerar perfis"
  // (cargo para buscar ao abrir Candidaturas). O lote é só um marcador
  // dentro da fila única — a fila antiga nunca é apagada.
  const [buscarVagasBatch, setBuscarVagasBatch] = useStored(BUSCAR_VAGAS_BATCH_KEY, null)
  const [buscarVagasPedido, setBuscarVagasPedido] = useStored(BUSCAR_VAGAS_PEDIDO_KEY, null)
  const pedidoConsumidoRef = useRef(false)
  // Só para o texto da seção: se já existe currículo de foco gerado.
  // Erro ou tabelas não aplicadas = nenhum perfil (false).
  const [hasFocus, setHasFocus] = useState(false)
  useEffect(() => {
    let alive = true
    listFocus().then((r) => {
      if (!alive) return
      if (r.ok && Array.isArray(r.items)) setHasFocus(r.items.some((x) => x?.has_kit))
    }).catch(() => { /* erro vira false */ })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Modo Muse: análise de perfil por plataforma (registrada pelo Muse ao
  // navegar; persistida como o resto da fila).
  const [museProfile, setMuseProfile] = useStored(MUSE_PROFILE_KEY, {})

  // Download real de um arquivo gerado no navegador (mesmo padrão do PDF
  // local de "Gerar perfis"): a pré-visualização por window.open não
  // produzia arquivo no navegador do celular.
  const downloadDataUrl = (f) => {
    const a = document.createElement('a')
    a.href = f.dataUrl; a.download = f.name
    document.body.appendChild(a); a.click(); a.remove()
  }
  // PDF da vaga no navegador: texto da vaga (lido pela extensão) + currículo
  // base → PDF adaptado (sem texto novo). Sem a extensão não há quem leia o
  // texto da vaga na página — e sem ele não dá para adaptar: o download sai
  // do currículo BASE (não adaptado), avisado no diálogo. Antes, sem a
  // extensão o botão não produzia arquivo nenhum: jobText ficava até 120s
  // sem resposta, o erro era engolido aqui dentro e o diálogo fechava mesmo
  // assim (bug de 08/12/2026 — travou o envio de uma vaga no LinkedIn).
  // Devolve { adapted, name } ou lança o erro (quem chama decide o que mostrar).
  const makeCv = async (q) => {
    if (!resume.trim()) throw new Error('Cadastre o currículo base antes de baixar o PDF.')
    const { jobPdf, basePdf } = await import('./cvPdf')
    if (ext.installed) {
      const jt = await ext.jobText(q.url)
      if (!jt?.text) throw new Error(jt?.error || 'Não consegui ler a vaga.')
      const f = jobPdf(resume, jt.text, q.title)
      await ext.setJobCv(q.url, { name: f.name, type: f.type, dataUrl: f.dataUrl })
      // PDF gerado no navegador = kit pronto (Fase 2; o kit completo com PDF
      // e respostas é Fase 1 — aqui o estado marca o que já existe).
      setQueue((x) => x.map((y) => (y.id === q.id ? { ...y, cvHighlights: f.highlights, cvAt: new Date().toISOString(), status: y.status === 'fila' ? 'kit' : y.status } : y)))
      downloadDataUrl(f)
      return { adapted: true, name: f.name }
    }
    // Sem extensão: o PDF base é o único conteúdo disponível no navegador
    // (a vaga local não tem descrição guardada). Não vira 'kit': o PDF base
    // não é o kit adaptado — marcá-lo mentiria para o filtro "Kit pronto".
    const f = basePdf(resume)
    setQueue((x) => x.map((y) => (y.id === q.id ? { ...y, cvAt: new Date().toISOString() } : y)))
    downloadDataUrl(f)
    return { adapted: false, name: f.name }
  }
  // Currículo enviado anexado (12/2026): resolve a referência do kit que
  // foi enviado, para guardar no item e no registro em Candidaturas. O
  // servidor não devolve kit.id/contentHash no "Preparar fila" — o ponto
  // de resolução é getKit(queueId). Nunca lança exceção e nunca demora
  // mais que timeoutMs: falha ou timeout resolve para o PDF local (ou
  // null), e quem chama confirma normalmente, sem anexo.
  const resolveSentKitRef = async (q, { timeoutMs = 4000 } = {}) => {
    try {
      if (isValidSentKitRef(q?.sentKit)) return q.sentKit
      if (q?.queueId) {
        const r = await Promise.race([
          getKit(q.queueId),
          new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
        ])
        if (r?.ok && r.kit) {
          const ref = buildServerSentKit({ jobId: q.queueId, kitId: r.kit.id, contentHash: r.kit.content_hash })
          if (ref) return ref
        }
      }
      return buildLocalSentKit({ adapted: !!(q?.cvHighlights?.length || q?.cvAt) })
    } catch { return null }
  }
  // Abre o PDF exato que foi enviado (só leitura: não muda status nem
  // marca kit). Servidor: pdf_url guardado, ou PDF regenerado a partir da
  // descrição do kit. Sem servidor: PDF do navegador (adaptado com a
  // extensão, base sem ela). Falha mostra mensagem no item, sem crash.
  const viewSentKit = async (q) => {
    setSentKitMsg({ id: '', text: '' })
    const ref = q?.sentKit
    if (!ref) return
    try {
      if (ref.source === 'server') {
        const r = await getKit(ref.jobId)
        const source = pickSentKitSource({ ref, kitData: r?.ok ? r : null, extInstalled: !!ext.installed })
        if (source === 'server-pdf') { window.open(r.pdf_url, '_blank', 'noopener,noreferrer'); return }
        if (source === 'server-regen') {
          const { jobPdf } = await import('./cvPdf')
          downloadDataUrl(jobPdf(resume, r.job.description || '', r.job.title || q.title))
          return
        }
        // Sem kit no servidor: cai no fluxo local abaixo.
      }
      const { jobPdf, basePdf } = await import('./cvPdf')
      if (ext.installed) {
        const jt = await ext.jobText(q.url).catch(() => null)
        if (jt?.text) { downloadDataUrl(jobPdf(resume, jt.text, q.title)); return }
      }
      downloadDataUrl(basePdf(resume))
    } catch {
      setSentKitMsg({ id: q.id, text: 'Não consegui abrir o currículo enviado agora. Tente abrir o kit da vaga.' })
    }
  }
  const job = ext.applyJob
  const lastBatchRef = useRef([]) // ids do último lote enviado por start()
  const handledFinishedAtRef = useRef(null) // finishedAt já fechado pelo fix 4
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
      // Fase 3: envio automático registra data e modo (automática) no item —
      // é o que a fila mostra ("Confirmada em … (automática)") e o que a
      // tela de uso conta; a confirmação no servidor foi feita pela extensão.
      return { ...it, status, note, failure: r.ok ? undefined : fail, questions: r.questions?.length ? r.questions : it.questions || [], unknownFormat: !!r.unknownFormat, resultAt: r.at, ...(r.ok ? { confirmedAt: r.at, confirmedMode: 'extension' } : {}) }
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

  // Currículo enviado anexado (12/2026): itens confirmados pela extensão
  // ganham a referência do kit enviado — resolve via getKit, sem travar
  // nada (falha silenciosa). Efeito separado do de resultados porque o
  // resultado da extensão não traz o queueId (ele vive no item da fila).
  // A guarda evita resolver o mesmo queueId duas vezes; o patch só toca
  // itens sem sentKit. Também cura envios antigos ao abrir o app.
  const sentKitExtRef = useRef(new Set())
  useEffect(() => {
    const pending = queue.filter((q) => q.status === 'enviada' && q.confirmedMode === 'extension' && q.queueId && !q.sentKit && !sentKitExtRef.current.has(q.queueId))
    if (!pending.length) return
    for (const q of pending) {
      sentKitExtRef.current.add(q.queueId)
      getKit(q.queueId).then((r) => {
        if (!r?.ok || !r.kit) return
        const ref = buildServerSentKit({ jobId: q.queueId, kitId: r.kit.id, contentHash: r.kit.content_hash })
        if (!ref) return
        setQueue((x) => x.map((y) => (y.id === q.id && !y.sentKit ? attachSentKit(y, ref) : y)))
        setApps((a) => a.map((x) => (x.link === q.url && !x.sentKit ? attachSentKitToApp(x, ref) : x)))
      }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue])

  // Fechar o loop (fix-fila-travada-enviando): quando o job termina, os itens
  // do lote enviado que não têm resultado — e não estão mais pendentes — não
  // podem ficar com "enviando…" para sempre: viram não-enviada com o motivo.
  // Itens ainda pendentes (parada manual ou limite) não são falha: se o envio
  // foi parado, só têm a nota revertida. Roda mesmo com zero resultados.
  useEffect(() => {
    if (!job?.finishedAt || job?.running || !lastBatchRef.current.length) return
    if (handledFinishedAtRef.current === job.finishedAt) return
    handledFinishedAtRef.current = job.finishedAt
    const batch = lastBatchRef.current
    lastBatchRef.current = []
    const missing = missingBatchResults(batch, job)
    const pendingIds = new Set((job.pending || []).map((p) => p.id))
    setQueue((q) => q.map((it) => {
      if (!batch.includes(it.id)) return it
      if (job.stopped || pendingIds.has(it.id)) {
        if (it.note !== SENDING_NOTE) return it
        return { ...it, sendingAt: undefined, note: 'Respostas prontas — tente enviar de novo.' }
      }
      if (!missing.includes(it.id)) return it
      return { ...it, status: 'nao-enviada', sendingAt: undefined, note: '', failure: { code: 'envio-sem-resultado', message: 'O envio terminou sem registrar o resultado desta vaga. Tente de novo.' } }
    }))
  }, [job?.finishedAt]) // eslint-disable-line react-hooks/exhaustive-deps

  // Recuperação de "enviando" parado (fix-fila-travada-enviando): sem job em
  // andamento, um item com a nota "enviando…" há mais de 30 min — ou sem
  // carimbo (nota escrita antes desta correção, como as 5 vagas travadas de
  // Indeed) — está parado: volta para a fila com o motivo e o botão
  // "Tentar de novo", sem apagar nada. No celular (sem extensão) nenhum envio
  // pode estar em andamento; no computador espera-se consultar o job da
  // extensão uma vez (jobKnown) para não desfazer um envio que acabou de começar.
  const [jobKnown, setJobKnown] = useState(false)
  useEffect(() => {
    if (!ext.installed) return
    let alive = true
    ext.applyJobGet().finally(() => { if (alive) setJobKnown(true) })
    return () => { alive = false }
  }, [ext.installed]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (job?.running) return
    if (ext.installed && !jobKnown) return
    setQueue((q0) => {
      let changed = false
      const q = q0.map((it) => (isStuckSending(it) ? (changed = true, recoverStuckSending(it)) : it))
      return changed ? q : q0
    })
  }, [job?.running, job?.finishedAt, ext.installed, jobKnown]) // eslint-disable-line react-hooks/exhaustive-deps

  // Vagas que o agendamento encontrou enquanto ainda pede confirmação (3 primeiras): entram na fila.
  const [daily, setDaily] = useState(null)
  useEffect(() => {
    if (!ext.installed) return
    ext.dailyStatus().then((d) => {
      setDaily(d)
      const items = d?.found?.items || []
      if (items.length) {
        // Fase 3: itens do envio diário podem vir da fila do servidor (com
        // queueId). O upsert não duplica, e o merge abaixo liga o item local
        // ao id do servidor — sem isso a extensão não confirmaria pela API.
        setQueue((q) => upsertQueueItems(q, items.map((i) => ({ ...queueItem(i), id: normalizeUrl(i.id || i.url), auto: true, note: 'Encontrada pelo envio diário' }))))
        setQueue((q) => q.map((x) => {
          const s = items.find((i) => dedupeKey(i) === dedupeKey(x))
          return s?.queueId && !x.queueId ? { ...x, queueId: s.queueId } : x
        }))
        ext.clearAutoFound()
      }
    })
  }, [ext.installed]) // eslint-disable-line react-hooks/exhaustive-deps
  const auto = autoCfg(prefs)
  // Uso do dia: a mesma fonte da tela "Uso de hoje" (usageToday: fila +
  // candidaturas registradas, com a contagem do servidor por cima quando
  // disponível — igual ao UsagePanel). Antes, a linha "Envio diário" lia o
  // log LOCAL da extensão (daily) — zerado no celular — enquanto "Uso de
  // hoje" contava os envios reais (bug de 08/12/2026: "Envio diário" 0/35,
  // 0/30, 0/30 contra "Uso de hoje" 1/35, 4/30, 19/30). O `daily` continua
  // só para a "última busca" e o botão de rodar o envio (só com extensão).
  const [serverUsed, setServerUsed] = useState(null)
  useEffect(() => {
    let alive = true
    getServerUsage().then((r) => { if (alive && r.ok && r.source === 'server') setServerUsed(r.used || {}) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const usageShown = (() => {
    const rows = usageToday({ queue, apps, prefs }).rows
    return serverUsed ? rows.map((r) => ({ ...r, used: serverUsed[r.id] ?? r.used })) : rows
  })()

  // Adiciona uma vaga à fila (link ou texto colado). opts.url/mode/title/
  // company permitem reusar o fluxo a partir de outro formulário (vaga
  // externa): sem eles, usa o estado do formulário de importação. Devolve
  // true quando a vaga entrou na fila (ou já estava nela) e false quando
  // falhou — quem chama decide a mensagem. A vaga fictícia de teste nunca
  // entra na fila, por nenhum caminho.
  const add = async (opts = {}) => {
    setErr(''); setImportMsg('')
    const url = opts.url || link
    const mode = opts.mode || importMode
    // Fase 1: o servidor importa (extrai metadados públicos, deduplica, calcula
    // aderência). Sem as tabelas, cai no fluxo local — a vaga entra na fila
    // do navegador do mesmo jeito, sem extensão.
    // Falha do servidor guardada para a mensagem: sem ela, o ramo de texto
    // colado abaixo só conseguiria mostrar um erro genérico.
    let serverErr = null
    if (mode === 'link') {
      const r = await importJob({ url })
      if (r.ok) {
        if (r.deduped) { setImportMsg('Essa vaga já estava na fila — não dupliquei.'); setLink(''); return true }
        if (isTestJob({ title: r.job?.title, company: r.job?.company })) { setErr('Essa é a vaga fictícia de teste — ela nunca entra na fila.'); return false }
        // O servidor não devolve aderência no import: calcula aqui, no
        // navegador, com o currículo base (matchScore é puro, sem IA).
        const score = matchScore(r.job?.description || '', resume).score ?? r.match_score ?? null
        const item = queueItem({ url: r.job?.url || url, title: r.job?.title, company: r.job?.company, platform: r.job?.platform, modes: acceptedModes(prefs), queueId: r.job?.id })
        item.match_score = score
        setQueue(upsertQueueItems(queue, [item])); setLink('')
        setImportMsg(`Vaga adicionada — aderência ${score == null ? 'não calculada' : `${score}%`}. Toque em “Preparar fila” para gerar o kit.`)
        return true
      }
      if (r.error !== 'tabelas_nao_aplicadas' && r.error !== 'sem_rede' && r.error !== 'login_necessario') { setErr(r.message || 'Não consegui importar este link. Cole o texto da vaga abaixo.'); return false }
      serverErr = r
      // tabelas não aplicadas / sem rede / sem sessão: fluxo local.
    } else {
      if (rawText.trim().length < 80) { setErr('Cole o texto completo da vaga (título, empresa e descrição).'); return false }
      const r = await importJob({ rawText, platform: rawPlatform })
      if (r.ok) {
        if (r.deduped) { setImportMsg('Essa vaga já estava na fila — não dupliquei.'); setRawText(''); setRawPlatform('outra'); return true }
        if (isTestJob({ title: r.job?.title, company: r.job?.company })) { setErr('Essa é a vaga fictícia de teste — ela nunca entra na fila.'); return false }
        // Aderência calculada no navegador (ver o ramo de link acima).
        const score = matchScore(r.job?.description || '', resume).score ?? r.match_score ?? null
        const item = queueItem({ url: r.job?.url, title: r.job?.title, company: r.job?.company, platform: r.job?.platform, modes: acceptedModes(prefs), queueId: r.job?.id })
        item.match_score = score
        setQueue(upsertQueueItems(queue, [item])); setRawText(''); setRawPlatform('outra')
        setImportMsg(`Vaga adicionada a partir do texto — aderência ${score == null ? 'não calculada' : `${score}%`}. Toque em “Preparar fila” para gerar o kit.`)
        return true
      }
      serverErr = r
    }
    if (mode === 'text') {
      // Texto colado sem servidor: sem hash não dá para deduplicar nem
      // guardar a vaga — mostra o erro real do servidor (mensagem ou código),
      // em vez de um genérico, para a próxima falha ser diagnosticável na tela.
      setErr(serverErr?.message || (serverErr?.error === 'sem_rede' ? 'Sem conexão com o servidor. Verifique a internet e tente de novo em instantes.' : serverErr?.error) || 'Não consegui importar o texto agora (servidor indisponível). Tente de novo em instantes.')
      return false
    }
    const it = queueItem({ url: url.trim(), title: opts.title, company: opts.company })
    if (!/^https:\/\//.test(it.url)) { setErr('Cole o link da vaga.'); return false }
    if (queue.some((q) => dedupeKey(q) === dedupeKey(it))) { setErr('Essa vaga já está na fila.'); return false }
    setQueue((q) => [it, ...q]); setLink('')
    setImportMsg('Vaga adicionada na fila deste navegador. O servidor não estava disponível — prepare o kit depois, quando houver conexão.')
    return true
  }

  // Vaga externa (12/2026): um só formulário para colar um link e dizer
  // "já enviei por fora" (só para mapear quantos currículos já foram
  // enviados) ou "coloca na fila para a plataforma enviar". O destino
  // "Já enviada" cria só o registro em Candidaturas — não entra na fila,
  // não gera kit e não consome o limite do dia. O destino "Na fila" reusa
  // o `add` acima (servidor + fallback local), sem duplicar a lógica.
  const [extLink, setExtLink] = useState('')
  const [extTitle, setExtTitle] = useState('')
  const [extCompany, setExtCompany] = useState('')
  const [extDest, setExtDest] = useState('enviada')
  const [extMsg, setExtMsg] = useState('')
  const [extErr, setExtErr] = useState('')
  const addExternal = async () => {
    setExtErr(''); setExtMsg('')
    const url = validExternalUrl(extLink)
    if (!url) { setExtErr('Cole um link válido da vaga (começando com http:// ou https://).'); return }
    if (isTestJob({ title: extTitle, company: extCompany })) { setExtErr('Essa é a vaga fictícia de teste — ela nunca pode ser enviada nem registrada.'); return }
    if (extCompany && excludedBy(extCompany, excluded)) { setExtErr(`Empresa na sua lista de exclusão (${excludedBy(extCompany, excluded)}) — não registrar nem candidatar.`); return }
    const dup = externalDuplicate({ queue, apps }, url)
    if (dup === 'fila') { setExtErr('Essa vaga já está na fila.'); return }
    if (dup === 'registrada') { setExtErr('Essa vaga já está registrada em Candidaturas.'); return }
    if (extDest === 'enviada') {
      setApps((a) => [externalAppRecord({ url, title: extTitle, company: extCompany }), ...a])
      setExtLink(''); setExtTitle(''); setExtCompany('')
      setExtMsg('Registrada como enviada por fora — só para o seu mapeamento. Não entrou na fila nem consumiu o limite do dia.')
      return
    }
    const ok = await add({ url, mode: 'link', title: extTitle, company: extCompany })
    if (ok) {
      setExtLink(''); setExtTitle(''); setExtCompany('')
      setExtMsg('Vaga adicionada à fila — toque em “Preparar fila” para gerar o kit.')
    } else setExtErr('Não consegui adicionar à fila — confira a mensagem de erro acima.')
  }

  // Preparar fila (Fase 1): gera os kits no servidor (PDF + respostas +
  // checklist), respeitando os limites do dia. Sem as tabelas, o kit de
  // cada vaga continua sendo gerado no navegador, um por vez.
  const prepareFila = async () => {
    setPrepareBusy(true); setPrepareMsg(''); setErr('')
    const prefsForKit = { salaryText: prefs.salaryText, salMin: prefs.salMin, salMax: prefs.salMax }
    const limits = prepareLimits(auto)
    const r = await prepareQueue({ limit: 5, resume, prefs: prefsForKit, answerBank: prefs.answerBank || {}, limits })
    setPrepareBusy(false)
    if (!r.ok) {
      if (r.error === 'tabelas_nao_aplicadas' || r.error === 'sem_rede') {
        setPrepareMsg('O servidor de kits ainda não está disponível (tabelas não aplicadas ou sem conexão). Gere o kit de cada vaga no navegador pelo botão “Baixar / copiar kit”.')
      } else setErr(r.message || 'Não consegui preparar a fila agora.')
      return
    }
    // O contador e o filtro leem a fila LOCAL: a mensagem conta o que
    // realmente mudou aqui (não o `prepared` do servidor, que inclui kits
    // já prontos em cache e itens sem correspondente local — por isso a
    // tela dizia "5 kits prontos" e o filtro mostrava 4, em 08/12/2026).
    const after = applyPrepareResults(queue, r.results)
    const sum = prepareLocalSummary(queue, after)
    // O kit foi gerado no servidor, mas o contador e o filtro leem a fila
    // LOCAL: sem refletir o resultado aqui, a vaga continuaria "Na fila" e
    // "Kit pronto" ficaria em 0 (bug de 07/12/2026). O servidor devolve
    // job_id (jobs.id); o item local correspondente tem queueId === job_id.
    setQueue((q) => applyPrepareResults(q, r.results))
    const failed = (r.results || []).filter((x) => x.status === 'falhou')
    // Vagas puladas (ex.: limite diário pausado/zerado) nunca somem em
    // silêncio: o motivo aparece na tela. Antes, 'pulado' era descartado
    // aqui e a tela dizia "Nenhum kit novo" com a fila cheia.
    const skipped = (r.results || []).filter((x) => x.status === 'pulado')
    const reasons = []
    if (failed.length) reasons.push(`não consegui preparar ${failed.length} vaga(s): ${failed[0].error || 'erro'}.`)
    if (skipped.length) reasons.push(`pulei ${skipped.length} vaga(s): ${skipped[0].error || 'limite diário'}.`)
    const extras = []
    if (sum.localOnly > 0) extras.push(`${sum.localOnly} vaga(s) só existe(m) neste navegador, sem kit no servidor — importe por link e prepare de novo`)
    if (sum.stillPending > 0) extras.push(`ainda faltam ${sum.stillPending} na fila — toque em “Preparar fila” de novo para os próximos kits`)
    const suffix = extras.length ? ` ${extras.join(' · ')}.` : ''
    let msg
    if (sum.newlyReady > 0) msg = `${sum.newlyReady} kit(s) pronto(s). Abra a vaga pelo kit para candidatar.`
    else if ((r.results || []).length === 0) msg = 'Nenhum kit novo — a fila está vazia ou os kits já estavam prontos.'
    else if (failed.length + skipped.length === 0) msg = 'Nenhum kit novo — os kits já estavam prontos.'
    else msg = 'Nenhum kit novo — as vagas da fila foram puladas ou falharam (veja o motivo abaixo).'
    setPrepareMsg(msg + suffix)
    if (reasons.length) setErr(reasons.join(' '))
  }

  const openNext = () => {
    const next = queue.find((q) => q.status === 'kit' || q.status === 'fila')
    if (!next) { setPrepareMsg('Não há próxima vaga na fila. Adicione um link acima.'); return }
    setAnswering(next)
  }

  const openKit = async (q) => {
    setKitItem(q); setKitData(null); setKitError(''); setKitDownloadNote(''); setKitLoading(true)
    // q.id é o id local (URL normalizada, ou '' para texto colado) — o id
    // da vaga no servidor é q.queueId (jobs.id). Sem queueId a vaga só
    // existe na fila local: não há kit no servidor para abrir, então cai
    // no fallback local sem chamar a API (que devolveria 404).
    if (!q.queueId) {
      setKitLoading(false)
      setKitError('Esta vaga ainda não está no servidor. Use “Baixar PDF do kit” abaixo para gerar o kit no navegador.')
      return
    }
    const r = await getKit(q.queueId)
    setKitLoading(false)
    if (r.ok) {
      setKitData({ match_score: r.kit?.match_score, answers: r.kit?.answers || [], checklist: r.kit?.checklist || {}, pdf_url: r.pdf_url, pdf_missing: r.pdf_missing })
      // Currículo enviado anexado (12/2026): item já enviado sem anexo
      // ganha a referência do kit ao abrir o kit (cura envios antigos).
      if (q.status === 'enviada' && !q.sentKit && r.kit) {
        const ref = buildServerSentKit({ jobId: q.queueId, kitId: r.kit.id, contentHash: r.kit.content_hash })
        if (ref) {
          setQueue((x) => x.map((y) => (y.id === q.id && !y.sentKit ? attachSentKit(y, ref) : y)))
          setApps((a) => a.map((x) => (x.link === q.url && !x.sentKit ? attachSentKitToApp(x, ref) : x)))
        }
      }
    } else if (r.error === 'kit_nao_preparado') {
      setKitError('Este kit ainda não foi preparado. Toque em “Preparar fila” — ou em “Baixar PDF do kit” abaixo para gerar o PDF no navegador.')
    } else if (r.error === 'tabelas_nao_aplicadas' || r.error === 'sem_rede') {
      setKitError('O kit do servidor não está disponível agora. Use “Baixar PDF do kit” abaixo para gerar no navegador.')
    } else setKitError(r.message || 'Não consegui abrir o kit agora.')
  }

  const downloadLocalKit = async () => {
    if (!kitItem) return
    setErr(''); setKitError(''); setKitDownloadNote('')
    try {
      const f = await makeCv(kitItem)
      // O diálogo fica aberto com a confirmação: antes ele fechava mesmo
      // quando nada tinha sido baixado, e o erro sumia junto (bug de 08/12/2026).
      setKitDownloadNote(f.adapted
        ? `PDF do kit baixado (${f.name}).`
        : `Baixei o currículo base (${f.name}) — sem adaptação para esta vaga, porque o texto da vaga não estava disponível sem a extensão. Para o PDF adaptado, importe a vaga por link e toque em “Preparar fila”.`)
    } catch (e) { setKitError(String(e?.message || e)) }
  }
  // Texto de ajuda do botão de PDF no diálogo do kit: sem extensão, o botão
  // baixa o currículo base — dizer "com o mesmo conteúdo" mentiria.
  const localPdfHint = kitData?.pdf_url ? ''
    : ext.installed
      ? 'O PDF do servidor não ficou guardado (bucket “kits” ainda não configurado). O botão acima gera o PDF no seu navegador, com o mesmo conteúdo.'
      : 'Sem a extensão, o botão acima baixa o currículo base (não adaptado para esta vaga) — o texto da vaga só está disponível com a extensão ou com o kit do servidor.'
  const pending = queue.filter((q) => (q.status === 'fila' || q.status === 'kit') && AUTO[q.platform])
  const retryable = queue.filter((q) => (q.status === 'nao-enviada' || q.status === 'voce') && AUTO[q.platform] && !q.unknownFormat)
  // Enviáveis no modo Muse: Na fila ou Kit pronto, em qualquer plataforma
  // (não depende da extensão nem do `ready` da plataforma).
  const musePending = museSendable(queue)
  const museActive = museRound?.status === 'ativa'
  const museCurrent = museActive ? queue.find((q) => q.id === museRound.currentId) || null : null
  const museProgress = museRoundProgress(museRound)
  // Busca do modo: vagas encontradas (sem as de empresas excluídas) e onde
  // cada uma está no encadeamento busca → fila → kit → envio.
  const museSearchVisible = (museSearch?.jobs || []).filter((j) => !excludedBy(j.company, excluded))
  const museSearchHidden = (museSearch?.jobs || []).length - museSearchVisible.length
  const museSearchInQueue = museSearchVisible.map((j) => queue.find((x) => dedupeKey(x) === dedupeKey(queueItem({ ...j, title: j.name }))) || null)
  const museSearchCounts = {
    found: museSearchVisible.length,
    fila: museSearchInQueue.filter((x) => x?.status === 'fila').length,
    kit: museSearchInQueue.filter((x) => x?.status === 'kit').length,
    sendable: museSearchInQueue.filter((x) => x && (x.status === 'fila' || x.status === 'kit')).length,
  }

  // Confirmação em 1 clique (Fase 2): alimenta a fila e Candidaturas ao mesmo
  // tempo — a confirmação manual cria o registro que aparece no Painel e no
  // relatório copiável.
  const confirmManual = async (q, outcome, note = '') => {
    let updated = confirmOutcome(q, outcome, note)
    // Currículo enviado anexado (12/2026): só para 'enviada', resolve a
    // referência do kit antes de confirmar — falha resolve sem anexo e
    // não trava a confirmação.
    if (outcome === 'enviada') {
      const ref = await resolveSentKitRef(q)
      if (ref) updated = attachSentKit(updated, ref)
    }
    setQueue((x) => x.map((y) => (y.id === q.id ? updated : y)))
    if (outcome === 'enviada') {
      const rec = appRecord(updated)
      setApps((a) => (a.some((x) => x.link === rec.link) ? a.map((x) => (x.link === rec.link ? { ...x, status: 'Enviada', date: rec.date, ...(rec.sentKit ? { sentKit: rec.sentKit } : {}) } : x)) : [rec, ...a]))
    }
    setSkipFor(null); setSkipReason('')
  }
  // Confirmação do Muse (só no botão do painel do modo): o item vira
  // 'enviada' com origem 'muse' e a rodada avança pela reconciliação com a
  // fila (efeito abaixo). A lista continua com confirmManual (origem
  // 'manual'); a confirmação manual fora da rodada continua como antes.
  const confirmMuse = async (q, evidence = '') => {
    let updated = confirmMuseSent(q, evidence)
    // Currículo enviado anexado (12/2026): resolve a referência do kit
    // antes de confirmar (falha confirma sem anexo, sem travar).
    const ref = await resolveSentKitRef(q)
    if (ref) updated = attachSentKit(updated, ref)
    setQueue((x) => x.map((y) => (y.id === q.id ? updated : y)))
    const rec = appRecord(updated)
    setApps((a) => (a.some((x) => x.link === rec.link) ? a.map((x) => (x.link === rec.link ? { ...x, status: 'Enviada', date: rec.date, ...(rec.sentKit ? { sentKit: rec.sentKit } : {}) } : x)) : [rec, ...a]))
  }
  const markOpened = (q) => {
    if (q.status === 'fila' || q.status === 'kit') {
      setQueue((x) => x.map((y) => (y.id === q.id ? { ...y, status: 'aberta', openedAt: new Date().toISOString() } : y)))
    }
  }
  // Modo Muse: iniciar a rodada e parar com motivo. A confirmação de envio
  // no painel usa confirmMuse (origem 'muse') — a rodada avança pela
  // reconciliação com a fila (efeito abaixo).
  const startMuse = () => {
    const round = startMuseRound(queue)
    if (round) setMuseRound(round)
  }
  const stopMuse = (reason) => {
    if (!museRound) return
    const current = queue.find((q) => q.id === museRound.currentId)
    if (current && reason && reason !== 'manual') {
      setQueue((x) => x.map((y) => (y.id === current.id ? museStopItem(y, reason) : y)))
    }
    setMuseRound(stopMuseRound(museRound, reason || 'manual'))
  }
  // Buscar vagas — nova fila (12/2026): busca vagas novas da Gupy pelo
  // servidor e inicia um lote marcado na fila (sem apagar a fila antiga).
  // Sem busca automática ao abrir o app e sem cron: só no botão "Buscar
  // vagas" ou no pedido vindo de "Gerar perfis". termsOverride busca só
  // aquele cargo (pedido de "Gerar perfis"); sem ele, usa os cargos de
  // foco de Configurações. Sem vagas novas, mantém o erro atual e não
  // cria lote.
  const searchNewBatch = async (termsOverride) => {
    const terms = termsOverride?.length ? termsOverride : museSearchTerms(prefs)
    if (!terms.length) { setMuseSearchErr('Nenhum cargo de foco em Configurações para buscar vagas.'); return }
    setMuseSearchErr(''); setMuseSearchBusy(true)
    try {
      const modes = acceptedModes(prefs)
      const results = await fetchGupyResults(terms, modes)
      const jobs = collectMuseJobs(results, modes)
      const now = new Date().toISOString()
      setMuseSearch((s) => ({ jobs, at: now, terms, platforms: { ...(s?.platforms || {}), gupy: { searchedAt: now, found: jobs.length } } }))
      if (!jobs.length) { setMuseSearchErr('Nenhuma vaga nova da Gupy para os seus cargos de foco.'); return }
      const { items, batch } = startSearchBatch({ jobs, queue, apps, excluded, modes, terms, now })
      if (!items.length) { setMuseSearchErr('Nenhuma vaga nova para a fila — as encontradas já estavam na fila, já foram enviadas, são de empresas excluídas ou é a vaga de teste.'); return }
      setQueue((q) => upsertQueueItems(q, items))
      setBuscarVagasBatch(batch)
    } catch (e) { setMuseSearchErr(String(e?.message || e)) } finally { setMuseSearchBusy(false) }
  }
  // Modo Muse: buscar vagas novas no servidor (só Gupy, sem extensão) pelos
  // cargos de foco. Sem busca automática ao abrir o app e sem cron: só no
  // botão "Buscar novas vagas". A Catho não é consultada sem a extensão.
  const searchMuseJobs = () => searchNewBatch()
  // Pedido vindo de "Gerar perfis" (12/2026): ao abrir Candidaturas com
  // um cargo pedido, limpa o pedido e busca só aquele cargo. Nada de busca
  // automática ao abrir sem pedido.
  useEffect(() => {
    if (pedidoConsumidoRef.current || !buscarVagasPedido?.role) return
    pedidoConsumidoRef.current = true
    setBuscarVagasPedido(null)
    searchNewBatch([buscarVagasPedido.role])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buscarVagasPedido])
  // Busca pelo navegador (Catho, LinkedIn, Indeed, Sólides, Glassdoor, Jobbol):
  // abre a busca da plataforma com o cargo principal de foco, numa nova
  // aba, para o Muse ler os resultados e adicionar as vagas à fila. O
  // servidor não busca nessas plataformas: Catho e Glassdoor bloqueiam o
  // datacenter (403 provado por probe) e LinkedIn, Indeed e Sólides não
  // têm busca no servidor. Sem cargo de foco, não há busca.
  const openMuseSearch = (platformId) => {
    const terms = museSearchTerms(prefs)
    if (!terms.length) { setMuseSearchErr('Nenhum cargo de foco em Configurações para buscar vagas.'); return }
    const link = searchLinks(terms[0], { city: prefs.city || '', mode: prefs.remote === 'sim' ? 'remoto' : 'qualquer', easyApply: false, lusofono: !!prefs.lusofonoSearch }).find((l) => l.id === platformId)
    if (!link) return
    // A marca "buscada às" é registrada aqui (mesmo helper da aba de busca):
    // abrir a busca já conta como buscada, mesmo que nenhuma vaga entre na fila.
    setMuseSearch((s) => markMuseSearchOpened(s, platformId))
    window.open(link.url, '_blank', 'noopener,noreferrer')
  }
  // Vaga achada na busca entra na fila como as do Mercado (queueItem +
  // dedupeKey); o kit vem depois, com "Preparar fila", e aí ela entra na
  // rodada do Muse.
  const addMuseJob = (j) => setQueue((q) => {
    const modes = acceptedModes(prefs)
    const it = queueItem({ ...j, title: j.name, modes: allModes(modes) ? [] : modes })
    return q.some((x) => dedupeKey(x) === dedupeKey(it)) ? q : [it, ...q]
  })
  // Reconciliação da rodada com a fila: uma confirmação feita fora do painel
  // (ex.: "Marquei como enviada" na lista) avança a rodada para o próximo
  // enviável ou conclui; sem isso a rodada ficaria presa no item enviado.
  useEffect(() => {
    if (!museRound || museRound.status !== 'ativa') return
    const next = advanceMuseRound(museRound, queue)
    if (!next) return
    if (next.currentId !== museRound.currentId || next.status !== museRound.status || (next.sentIds?.length || 0) !== (museRound.sentIds?.length || 0)) setMuseRound(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, museRound])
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
    if (!go.length) return undefined
    const r = await ext.applyJobs(go)
    if (!r?.ok) setErr(r?.error || 'A extensão não respondeu. Atualize a extensão (versão 0.9 ou mais nova).')
    else lastBatchRef.current = go.map((i) => i.id)
    await ext.applyJobGet()
    return r
  }

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Candidaturas</h2>
          <p className="text-sm text-slate-500">O kit da vaga é o modo padrão e não precisa de extensão: prepare a fila e candidate-se com o PDF adaptado e as respostas prontas. A extensão é opcional — com ela instalada, o envio automático abre cada vaga em segundo plano, pula empresas da sua lista de exclusão e modalidades fora de “{modeLabel(acceptedModes(prefs))}”, recusa ofertas pagas, responde questionários com a IA (só com fatos do seu currículo e das Configurações) e segue até o fim da fila; você pode pausar, continuar ou parar. Hoje o automático funciona na Catho, no LinkedIn (Candidatura simplificada) e no Indeed (candidatura pelo Indeed). Sem extensão, dá para enviar com a ajuda do Muse: ele abre cada vaga no navegador, preenche com o kit, anexa o PDF e confirma — e para em login, verificação, teste ou pergunta sem resposta.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!job?.running && (
            <>
              <button disabled={prepareBusy || !queue.some((q) => q.status === 'fila' || q.status === 'kit')} title="Gerar os kits da fila no servidor: PDF adaptado, respostas prontas e checklist por vaga, sem extensão"
                onClick={prepareFila}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
                <FileText className="h-4 w-4" aria-hidden="true" />
                {prepareBusy ? 'Preparando…' : 'Preparar fila'}
              </button>
              <button disabled={!queue.some((q) => q.status === 'kit' || q.status === 'fila')} title="Abrir a próxima vaga da fila para candidatar com o kit"
                onClick={openNext}
                className="rounded-lg border border-sky-300 bg-sky-50 px-4 py-2 text-sm font-medium text-sky-800 disabled:opacity-50">
                Abrir próxima vaga
              </button>
              {ext.installed ? (
                <button disabled={!pending.length}
                  title={pending.length
                    ? `Enviar ${pending.length} currículo${pending.length > 1 ? 's' : ''} com a extensão (${[...new Set(pending.map((q) => q.platform))].map((id) => PLATFORMS.find((p) => p.id === id)?.name || id).join(', ')}). A extensão abre cada vaga e envia seu currículo; você pode pausar ou parar a qualquer momento.`
                    : 'Nenhuma vaga na fila para enviar (precisa estar com status Na fila ou Kit pronto, numa plataforma com envio automático).'}
                  onClick={() => (needConfirm ? setConfirm(pending) : start(pending))}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
                  <Play className="h-4 w-4" aria-hidden="true" />
                  {pending.length ? `Enviar ${pending.length} currículo${pending.length > 1 ? 's' : ''} — ${[...new Set(pending.map((q) => q.platform))].map((id) => PLATFORMS.find((p) => p.id === id)?.name || id).join(', ')}` : 'Enviar currículos'}
                </button>
              ) : !museActive && (
                <button disabled={!musePending.length}
                  title={musePending.length
                    ? `Enviar ${musePending.length} currículo${musePending.length > 1 ? 's' : ''} com a ajuda do Muse (${[...new Set(musePending.map((q) => q.platform))].map((id) => PLATFORMS.find((p) => p.id === id)?.name || id).join(', ')}). O Muse abre cada vaga no navegador, preenche com o kit, anexa o PDF e confirma; para e chama você em login, verificação, teste ou pergunta sem resposta.`
                    : 'Nenhuma vaga na fila para enviar com a ajuda do Muse (precisa estar com status Na fila ou Kit pronto).'}
                  onClick={startMuse}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
                  <Play className="h-4 w-4" aria-hidden="true" />
                  {musePending.length ? `Enviar com a ajuda do Muse — ${musePending.length} currículo${musePending.length > 1 ? 's' : ''}` : 'Enviar com a ajuda do Muse'}
                </button>
              )}
            </>
          )}
          <p className="w-full text-xs text-slate-500">“Preparar fila” só gera o kit de cada vaga (PDF adaptado + respostas) no servidor — não envia nada. O envio dos currículos começa no botão “Enviar currículos” (precisa da extensão instalada) ou, sem extensão, no botão “Enviar com a ajuda do Muse”.</p>
          {!ext.installed && !job?.running && <span className="text-xs text-slate-500">Envio automático indisponível sem a extensão — sem ela, envie com a ajuda do Muse (o botão acima) ou candidate-se com o kit: prepare a fila, abra a vaga e candidate-se com o PDF e as respostas prontas.</span>}
          {job?.running && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2">
              <Send className="h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
              <span className="text-sm font-medium text-sky-900">
                {job.paused ? 'Envio pausado' : job.ctl === 'pause' ? 'Pausando envio (termina a vaga atual)' : job.ctl === 'stop' ? 'Parando envio (termina a vaga atual)' : 'Enviando currículos'} — {job.done} de {job.total}
              </span>
              <span className="h-2 w-28 overflow-hidden rounded-full bg-sky-200" aria-hidden="true"><span className="block h-2 rounded-full bg-sky-600" style={{ width: `${job.total ? Math.round((job.done / job.total) * 100) : 0}%` }} /></span>
              {job?.running && !job.paused && job.ctl !== 'pause' && <button onClick={async () => { await ext.applyPause(); ext.applyJobGet() }} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><Pause className="h-4 w-4" aria-hidden="true" />Pausar envio</button>}
              {job?.running && (job.paused || job.ctl === 'pause') && <button onClick={async () => { await ext.applyResume(); ext.applyJobGet() }} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-sm text-white"><Play className="h-4 w-4" aria-hidden="true" />Continuar envio</button>}
              {job?.running && <button onClick={async () => { await ext.applyStop(); ext.applyJobGet() }} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm text-rose-700"><Square className="h-4 w-4" aria-hidden="true" />Parar envio</button>}
            </div>
          )}
          {!job?.running && retryable.length > 0 && <button disabled={!ext.installed} title={!ext.installed ? 'O envio automático precisa da extensão instalada — sem ela, volte a vaga para a fila com “Tentar de novo” na lista e envie com a ajuda do Muse.' : 'Tentar de novo as vagas que falharam'} onClick={() => { setQueue((q) => q.map((x) => (retryable.some((r) => r.id === x.id) ? { ...x, status: 'fila', note: 'na fila de novo' } : x))); start(retryable) }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm"><RotateCcw className="h-4 w-4" aria-hidden="true" />Tentar de novo as que falharam ({retryable.length})</button>}
        </div>
      </div>
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <h3 className="text-sm font-medium">Buscar vagas</h3>
        <p className="mt-1 text-xs text-slate-500">Busca vagas novas para os seus cargos de foco — os mesmos dos currículos em “Gerar perfis” — só remotas, e inicia uma nova fila de candidaturas sem apagar a fila atual. A Gupy é buscada direto pelo servidor; as outras plataformas, abrindo a busca no site, com o seu login. Você adiciona à fila, prepara o kit e envia com a ajuda do Muse. A busca é só quando você toca no botão — não há busca automática ao abrir o app.</p>
        <p className="mt-1 text-xs text-slate-500">{hasFocus ? 'Usando os cargos dos currículos de foco já gerados em “Gerar perfis”.' : 'Nenhum currículo de foco foi gerado ainda em “Gerar perfis” — a busca usa os cargos de foco de Configurações.'}</p>
        <p className="mt-1 text-xs text-slate-500">{museSearchTerms(prefs).length ? `Cargos buscados: ${museSearchTerms(prefs).join(', ')}` : 'Nenhum cargo de foco em Configurações para buscar vagas.'}</p>
        <p className="mt-1 text-xs text-slate-500">Como a busca é feita: Gupy via servidor; Catho, LinkedIn, Indeed, Sólides, Glassdoor e Jobbol pelo navegador (abre a busca no site, com o seu login).</p>
        {!!prefs.lusofonoSearch && <p className="mt-1 text-xs text-slate-500">Escopo lusófono ligado (Configurações): LinkedIn, Indeed e Glassdoor miram Portugal (prioritário) e os demais países de língua portuguesa, só remoto; Gupy, Catho, Sólides e Jobbol são plataformas brasileiras e continuam buscando só no Brasil.</p>}
        <button disabled={museSearchBusy || !museSearchTerms(prefs).length} onClick={() => searchNewBatch()} title={museSearchTerms(prefs).length ? `Buscar vagas novas para: ${museSearchTerms(prefs).join(', ')}` : 'Nenhum cargo de foco em Configurações para buscar vagas.'} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          <Play className="h-4 w-4" aria-hidden="true" />
          {museSearchBusy ? 'Buscando…' : 'Buscar vagas'}
        </button>
        {buscarVagasBatch && <p className="mt-2 text-sm text-emerald-700">{batchLabel(buscarVagasBatch)} — toque em “Preparar fila” para gerar os kits.</p>}
        <ul className="mt-3 space-y-1">
          {MUSE_SEARCH_PLATFORMS.map((p) => {
            const name = PLATFORMS.find((x) => x.id === p.id)?.name || p.id
            const st = (museSearch?.platforms || {})[p.id] || {}
            const inQueue = queue.filter((x) => x.platform === p.id && (x.status === 'fila' || x.status === 'kit')).length
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                <span className="font-medium">{name}</span>
                <span className="text-xs text-slate-500">{p.via === 'servidor' ? 'via servidor' : 'pelo navegador — precisa do login'}</span>
                <span className="text-xs text-slate-400">{st.searchedAt ? `buscada às ${new Date(st.searchedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}${p.via === 'servidor' && typeof st.found === 'number' ? ` · ${st.found} encontrada${st.found !== 1 ? 's' : ''}` : ''}` : 'ainda não buscada'}</span>
                <span className="text-xs text-slate-400">· {inQueue} enviável{inQueue !== 1 ? 'eis' : ''} com o Muse</span>
                {p.via === 'servidor' ? (
                  <button disabled={museSearchBusy} onClick={searchMuseJobs} title={museSearchTerms(prefs).length ? `Buscar vagas novas da Gupy para: ${museSearchTerms(prefs).join(', ')}` : 'Nenhum cargo de foco em Configurações para buscar vagas.'} className="ml-auto inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
                    <Play className="h-3 w-3" aria-hidden="true" />
                    {museSearchBusy ? 'Buscando…' : 'Buscar novas vagas'}
                  </button>
                ) : (
                  <button onClick={() => openMuseSearch(p.id)} title={museSearchTerms(prefs).length ? `Abrir a busca da ${name} para ${museSearchTerms(prefs)[0]} — o Muse lê os resultados e adiciona as vagas à fila` : 'Nenhum cargo de foco em Configurações para buscar vagas.'} className="ml-auto inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                    Abrir busca
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        {museSearch?.at && <p className="mt-2 text-xs text-slate-500">Busca → fila → kit → envio: {museSearchCounts.found} encontrada{museSearchCounts.found !== 1 ? 's' : ''} · {museSearchCounts.fila} na fila · {museSearchCounts.kit} com kit pronto · {museSearchCounts.sendable} enviáveis com o Muse · buscada em {new Date(museSearch.at).toLocaleString('pt-BR')}</p>}
        {museSearchHidden > 0 && <p className="mt-1 text-xs text-slate-500">{museSearchHidden} vaga{museSearchHidden !== 1 ? 's' : ''} de empresas da sua lista de exclusão não aparece{museSearchHidden !== 1 ? 'm' : ''} aqui.</p>}
        {museSearchCounts.fila + museSearchCounts.kit > 0 && <p className="mt-2 text-xs text-slate-500">Depois de adicionar, toque em “Preparar fila” para gerar o kit — aí a vaga entra na rodada do Muse.</p>}
        {museSearchErr && <p className="mt-2 text-xs text-rose-600">{museSearchErr}</p>}
        {museSearchVisible.length > 0 && (
          <ul className="mt-2 space-y-1">
            {museSearchVisible.map((j, i) => {
              // Rótulo = o estado REAL da vaga na fila (não só "está na
              // fila"): uma vaga já enviada mostrava "na fila" enquanto o
              // filtro contava 2 e o registro dizia "Enviada" (bug de
              // 08/12/2026 — 21 vagas rotuladas "na fila", 2 no filtro).
              const hit = museSearchInQueue[i] || null
              return (
                <li key={j.url} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                  <a href={j.url} target="_blank" rel="noreferrer" className="font-medium text-sky-700 underline">{cleanText(j.name)}</a>
                  {j.company ? <span className="text-slate-500">· {cleanText(j.company)}</span> : null}
                  {j.place ? <span className="text-xs text-slate-400">{j.place}</span> : null}
                  <span className="text-xs text-slate-400">{j.term}</span>
                  {hit
                    ? <span className="ml-auto text-xs font-medium text-emerald-700">{QUEUE_LABEL[hit.status] || hit.status}</span>
                    : <button onClick={() => addMuseJob(j)} title="Só adiciona esta vaga à fila — ainda não envia o currículo" className="ml-auto inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"><Plus className="h-3 w-3" aria-hidden="true" />Adicionar à fila</button>}
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {museActive && museCurrent && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-sm font-medium text-emerald-900">Enviando com a ajuda do Muse — {museProgress.sent} de {museProgress.total} enviada{museProgress.total !== 1 ? 's' : ''}</p>
          <p className="mt-1 text-sm text-emerald-900">
            Agora: <a href={museCurrent.url} target="_blank" rel="noreferrer" className="font-medium text-sky-700 underline">{cleanText(museCurrent.title)}</a>
            {museCurrent.company ? ` · ${cleanText(museCurrent.company)}` : ''} · {PLATFORMS.find((p) => p.id === museCurrent.platform)?.name || museCurrent.platform}
          </p>
          <p className="mt-1 text-xs text-emerald-800">Passos do Muse: navegar → preencher com o kit → anexar o PDF → enviar no site → confirmar aqui.</p>
          <p className="mt-1 text-xs text-emerald-800">O Muse abre a vaga, preenche com o kit, anexa o PDF, envia e confirma aqui. Você só é chamada se a rodada parar.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button onClick={() => { markOpened(museCurrent); window.open(museCurrent.url, '_blank', 'noopener,noreferrer') }} className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-sm font-medium text-sky-800">Abrir vaga</button>
            <button onClick={() => openKit(museCurrent)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium">Baixar / copiar kit</button>
            <button onClick={() => confirmMuse(museCurrent)} title="Confirmação do Muse: registra a candidatura em Candidaturas e no Painel, e a rodada avança para a próxima vaga" className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">Marquei como enviada</button>
            <span className="flex flex-wrap items-center gap-2">
              <select value={museStopReason} onChange={(e) => setMuseStopReason(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm" aria-label="Motivo da parada">
                {Object.entries(MUSE_STOP_REASONS).map(([id, r]) => <option key={id} value={id}>Parou: {r.label}</option>)}
              </select>
              <button onClick={() => stopMuse(museStopReason)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><Square className="h-4 w-4" aria-hidden="true" />Parar rodada</button>
            </span>
          </div>
        </div>
      )}
      {museRound && !museActive && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm text-slate-700">
            Rodada com o Muse {museRound.status === 'concluida' ? 'concluída' : 'parada'} — {museProgress.sent} de {museProgress.total} enviada{museProgress.total !== 1 ? 's' : ''}{museRound.stopReason && museRound.stopReason !== 'manual' ? ` · parou: ${MUSE_STOP_REASONS[museRound.stopReason]?.label || museRound.stopReason}` : ''}{museRound.stopNote ? ` — ${museRound.stopNote}` : ''}
          </p>
          <button onClick={() => setMuseRound(null)} className="mt-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">Nova rodada</button>
        </div>
      )}
      {!ext.installed && (
        <>
        <MuseDailyPrompt prefs={prefs} />
        <MuseProfile museProfile={museProfile} setMuseProfile={setMuseProfile} prefs={prefs} />
        </>
      )}
      <p className="text-xs text-slate-500">
        Envio diário: {auto.enabled ? `ligado a partir das ${auto.hour}h — ` + usageShown.filter((r) => r.ready).map((r) => `${r.name} ${r.on ? `${r.used}/${r.limit} hoje` : 'pausado'}`).join(' · ') : 'desligado (Configurações)'}
        {daily?.state?.lastAt && ` · última busca: ${new Date(daily.state.lastAt).toLocaleString('pt-BR')}`}
        {auto.enabled && ext.installed && <button onClick={async () => { await ext.dailyRun(); setTimeout(() => ext.applyJobGet(), 3000) }} className="ml-2 inline-flex items-center gap-1 text-sky-700 underline"><Play className="h-3 w-3" aria-hidden="true" />Rodar o envio diário agora</button>}
      </p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-500">Adicionar vaga:</span>
        <button onClick={() => setImportMode('link')} className={`rounded-full px-3 py-1 ${importMode === 'link' ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white'}`}>Por link</button>
        <button onClick={() => setImportMode('text')} className={`rounded-full px-3 py-1 ${importMode === 'text' ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white'}`}>Colar texto da vaga</button>
        <span className="text-xs text-slate-400">Sem extensão: o servidor extrai título, empresa e descrição dos metadados públicos. Páginas que pedem login pedem o texto colado.</span>
      </div>
      {importMode === 'link' ? (
        <div className="flex gap-2">
          <input value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Cole o link de uma vaga da Catho, LinkedIn, Indeed, Glassdoor ou Jobbol (ou adicione pela tela Mercado)"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900" />
          <button onClick={add} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium">Adicionar à fila</button>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Plataforma da vaga:
            <select value={rawPlatform} onChange={(e) => setRawPlatform(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1 outline-none focus:border-slate-900" aria-label="Plataforma da vaga colada">
              {PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="outra">Outra (site não listado)</option>
            </select>
          </label>
          <textarea value={rawText} onChange={(e) => setRawText(e.target.value)} rows={6} placeholder="Cole aqui o texto da vaga: título, empresa e a descrição completa"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900" />
          <button onClick={add} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium">Adicionar vaga pelo texto</button>
        </div>
      )}
      {importMsg && <p className="text-sm text-emerald-700">{importMsg}</p>}
      {prepareMsg && <p className="text-sm text-slate-600">{prepareMsg}</p>}
      {err && <p className="text-sm text-red-700">{err}</p>}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="text-sm font-medium">Adicionar vaga externa</h3>
        <p className="mt-1 text-xs text-slate-500">Enviou o currículo por fora da plataforma? Cole o link para mapear quantos currículos já foram enviados — o registro não entra na fila, não gera kit e não consome o limite do dia. Ou coloque o link na fila para a plataforma enviar.</p>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <input value={extLink} onChange={(e) => setExtLink(e.target.value)} placeholder="Link da vaga (https://...)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900" />
          <input value={extTitle} onChange={(e) => setExtTitle(e.target.value)} placeholder="Cargo (opcional)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900" />
          <input value={extCompany} onChange={(e) => setExtCompany(e.target.value)} placeholder="Empresa (opcional)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900" />
          <div className="flex flex-wrap items-center gap-4 text-sm text-slate-700">
            <label className="flex items-center gap-1.5"><input type="radio" name="ext-dest" checked={extDest === 'enviada'} onChange={() => setExtDest('enviada')} className="h-4 w-4 accent-slate-900" />Já enviada (por fora)</label>
            <label className="flex items-center gap-1.5"><input type="radio" name="ext-dest" checked={extDest === 'fila'} onChange={() => setExtDest('fila')} className="h-4 w-4 accent-slate-900" />Na fila (a plataforma envia)</label>
          </div>
        </div>
        <button onClick={addExternal} className="mt-3 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50">Adicionar vaga externa</button>
        {extMsg && <p className="mt-2 text-sm text-emerald-700">{extMsg}</p>}
        {extErr && <p className="mt-2 text-sm text-red-700">{extErr}</p>}
      </div>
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
                        {(() => { const l = lastRunLabel(q); return l ? <span className="block text-xs text-slate-500">{l}</span> : null })()}
                        {q.status === 'enviada' && q.sentKit && sentKitMsg.id === q.id && sentKitMsg.text && <span className="block text-xs text-rose-600">{sentKitMsg.text}</span>}
                        {q.cvHighlights && <span className="block text-xs text-sky-700">O kit destaca: {q.cvHighlights.join(', ') || 'nenhuma competência citada na vaga'}</span>}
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
                      <span className="relative flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${QUEUE_TONE[q.status] || QUEUE_TONE.fila}`}>{QUEUE_LABEL[q.status] || q.status}</span>
                        {q.batchId && buscarVagasBatch && q.batchId === buscarVagasBatch.id && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800">nova fila</span>}
                        <button aria-haspopup="menu" aria-expanded={openMenuId === q.id} onClick={() => setOpenMenuId(openMenuId === q.id ? null : q.id)} className="rounded border border-slate-300 px-2 py-0.5 text-xs font-medium">Ações</button>
                        {openMenuId === q.id && (
                          <>
                            <span className="fixed inset-0 z-10" onClick={() => setOpenMenuId(null)} aria-hidden="true" />
                            <span role="menu" className="absolute right-0 top-full z-20 mt-1 flex w-56 flex-col gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
                              <button role="menuitem" onClick={() => { setOpenMenuId(null); openKit(q) }} title="Abrir o kit desta vaga: aderência, PDF para baixar, respostas para copiar e o botão para abrir a vaga" className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-slate-100">Baixar / copiar kit</button>
                              {q.status === 'enviada' && q.sentKit && <button role="menuitem" onClick={() => { setOpenMenuId(null); viewSentKit(q) }} title={sentKitLabel(q.sentKit)} className="w-full rounded px-2 py-1.5 text-left text-xs text-sky-700 hover:bg-slate-100">Ver o currículo enviado</button>}
                              {q.status === 'voce' && q.questions?.length > 0 && typeof q.questions[0] === 'object' && !q.unknownFormat && <button role="menuitem" onClick={() => { setOpenMenuId(null); setAnswering(q) }} className="w-full rounded px-2 py-1.5 text-left text-xs font-medium text-amber-800 hover:bg-slate-100">Responder</button>}
                              {q.answers && Object.values(q.answers).some((v) => String(v || '').trim()) && (
                                <button role="menuitem" onClick={() => { setOpenMenuId(null); learnFromItem(q) }} title="Salvar as respostas deste item no banco de respostas, sem abrir outra tela" className="w-full rounded px-2 py-1.5 text-left text-xs font-medium text-emerald-800 hover:bg-slate-100">Salvar respostas no banco</button>
                              )}
                              {q.status !== 'enviada' && (
                                <>
                                  <button role="menuitem" onClick={() => { setOpenMenuId(null); confirmManual(q, 'enviada') }} title="Confirmar em 1 clique: registra a candidatura em Candidaturas e no Painel" className="w-full rounded px-2 py-1.5 text-left text-xs font-medium text-emerald-800 hover:bg-slate-100">Marquei como enviada</button>
                                  <button role="menuitem" onClick={() => { setOpenMenuId(null); setSkipFor(q.id); setSkipReason('') }} className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-slate-100">Pulei</button>
                                  <button role="menuitem" onClick={() => { setOpenMenuId(null); confirmManual(q, 'voce', 'Precisa de ajuda — revise as respostas ou a vaga.') }} className="w-full rounded px-2 py-1.5 text-left text-xs text-amber-800 hover:bg-slate-100">Precisa de ajuda</button>
                                </>
                              )}
                              {(q.status !== 'fila' && q.status !== 'kit' && q.status !== 'enviada' || q.failure) && <button role="menuitem" onClick={() => { setOpenMenuId(null); setQueue((x) => x.map((y) => (y.id === q.id ? { ...y, status: 'fila', note: '', failure: undefined, skipReason: '' } : y))) }} className="w-full rounded px-2 py-1.5 text-left text-xs text-sky-700 hover:bg-slate-100">Tentar de novo</button>}
                              <button role="menuitem" onClick={() => { setOpenMenuId(null); setQueue((x) => x.filter((y) => y.id !== q.id)) }} className="w-full rounded px-2 py-1.5 text-left text-xs text-slate-400 hover:bg-slate-100 hover:text-red-600">Tirar</button>
                            </span>
                          </>
                        )}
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
            {queue.length === 0 && (
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <img src={PIPO.viva} alt="Pipo comemorando com um check verde" className="h-20 w-20 shrink-0 rounded-2xl object-cover" />
                <p className="text-sm text-slate-600"><strong className="text-slate-800">A fila está vazia — que tal mandar o Pipo voar com seu currículo?</strong><br />Cole um link de vaga acima ou adicione vagas pela tela Mercado.</p>
              </div>
            )}
            {queue.length > 0 && filtered.length === 0 && <p className="text-sm text-slate-400">Nenhuma vaga neste filtro.</p>}
          </>
        )
      })()}

      {answering && (
        <AnswerPanel item={answering} prefs={prefs} setPrefs={setPrefs} resume={resume} onClose={() => setAnswering(null)}
          onSend={async (answers) => {
            const it = { ...answering, answers }
            // Salva as respostas primeiro, sem prometer envio: a nota
            // "enviando…" só é escrita depois que a extensão aceitar o envio
            // (fix-fila-travada-enviando) — antes, uma recusa deixava a nota
            // presa para sempre, sem resultado e sem "Tentar de novo".
            setQueue((x) => x.map((y) => (y.id === it.id ? { ...y, answers } : y)))
            setAnswering(null)
            // Sem extensão não há envio automático: as respostas ficam prontas
            // no item (e no banco, se marcado) para candidatar manualmente.
            if (!ext.installed) {
              setQueue((x) => x.map((y) => (y.id === it.id ? { ...it, status: 'kit', note: 'Respostas prontas — abra a vaga e candidate-se manualmente.' } : y)))
              return
            }
            const r = await start([it])
            if (r === undefined) return // empresa excluída — o start já marcou como pulada
            if (r?.ok) {
              setQueue((x) => x.map((y) => (y.id === it.id ? { ...y, status: 'fila', note: 'Respostas prontas: enviando…', sendingAt: new Date().toISOString() } : y)))
            } else {
              setQueue((x) => x.map((y) => (y.id === it.id ? { ...y, status: 'kit', note: 'Respostas prontas — tente enviar de novo.' } : y)))
            }
          }} />
      )}
      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-lg font-semibold">Pode enviar estas candidaturas?</h3>
            <p className="mt-1 text-sm text-slate-500">Nas 3 primeiras candidaturas o sistema pede a sua confirmação. Vai o seu currículo da plataforma (confira em Configurações e no cartão da plataforma).</p>
            <ul className="my-3 space-y-1 text-sm">{confirm.map((c) => <li key={c.id}>• <a href={c.url} target="_blank" rel="noreferrer" className="text-sky-700 underline">{c.title}</a>{c.company ? ` — ${c.company}` : ''}
              <button onClick={() => { setConfirm(null); openKit(c) }} className="ml-2 text-xs text-sky-700 underline">ver kit desta vaga</button></li>)}</ul>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirm(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium">Agora não</button>
              <button onClick={() => start(confirm)} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white"><Send className="h-4 w-4" aria-hidden="true" />Sim, enviar currículos</button>
            </div>
          </div>
        </div>
      )}
      {kitItem && (
        <JobKit job={kitItem} kit={kitData} loading={kitLoading} error={kitError} notice={kitDownloadNote} localPdfHint={localPdfHint} onClose={() => setKitItem(null)}
          onOpenJob={() => { markOpened(kitItem); window.open(kitItem.url, '_blank', 'noopener,noreferrer') }}
          onDownloadLocal={downloadLocalKit} />
      )}
    </section>
  )
}
