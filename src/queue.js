// Fila única — fonte da verdade dos estados da fila, nas duas modalidades
// (manual e extensão). Fase 2 do plano técnico.
// A fila vive no navegador (localStorage `er.applyQueue` + `er.apps`,
// sincronizados com a conta via `user_state`); não existem ainda tabelas
// jobs/queue_items no Supabase — isso é Fase 1. Por isso este módulo é
// propositalmente puro (sem React, sem DOM, sem rede) e testável em Node:
// os dois modos leem e escrevem os mesmos registros e os mesmos estados.
import { cleanText } from './text.js'
import { AUTO_PLATFORMS, autoCfg } from './autoApply.js'
import { allModes } from './workModes.js'
import { excludedBy } from './exclusions.js'

// Estados únicos da fila (plano, §4). Ordem de exibição nos filtros.
export const QUEUE_STATUSES = ['fila', 'kit', 'aberta', 'enviada', 'nao-enviada', 'pulada', 'voce']
export const QUEUE_LABEL = {
  fila: 'Na fila',
  kit: 'Kit pronto',
  aberta: 'Aberta',
  enviada: 'Enviada',
  'nao-enviada': 'Não enviada',
  pulada: 'Pulada',
  voce: 'Precisa de você',
}
export const QUEUE_TONE = {
  fila: 'bg-slate-100 text-slate-700',
  kit: 'bg-sky-100 text-sky-800',
  aberta: 'bg-indigo-100 text-indigo-800',
  enviada: 'bg-emerald-100 text-emerald-800',
  'nao-enviada': 'bg-red-100 text-red-700',
  pulada: 'bg-slate-100 text-slate-500',
  voce: 'bg-amber-100 text-amber-800',
}

// Estados antigos (pré-Fase 2) → estados únicos. 'ja' era "já enviada antes":
// continua enviada, com o motivo guardado em `note`.
// 'kit', 'aberta' e 'nao-enviada' são estados atuais (não legados), mas
// precisam estar aqui: migrateQueueItem usa este mapa como passagem para
// todo estado válido, e o que falta nele volta para 'fila'. Sem essas três
// linhas, um item com kit pronto perdia o status ao carregar a fila e o
// contador "Kit pronto" ficava sempre em 0 (bug de 07/12/2026).
export const LEGACY_STATUS = {
  fila: 'fila',
  kit: 'kit',
  aberta: 'aberta',
  enviada: 'enviada',
  'nao-enviada': 'nao-enviada',
  ja: 'enviada',
  pulada: 'pulada',
  voce: 'voce',
  erro: 'nao-enviada',
}

// Ordem para desempatar duplicatas: o estado mais avançado vence.
const RANK = { enviada: 6, voce: 5, 'nao-enviada': 4, pulada: 3, aberta: 2, kit: 1, fila: 0 }

const norm = (s) => cleanText(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// URL normalizada para deduplicação: host em minúsculas, sem barra final,
// sem rastreadores (?utm_*, trk, ref...). O Indeed identifica a vaga pelo
// ?jk=, que é preservado — igual ao queueItem original.
export function normalizeUrl(raw) {
  const s = String(raw || '').split('#')[0].trim()
  if (!s) return ''
  try {
    const u = new URL(s)
    const host = u.hostname.toLowerCase()
    const path = u.pathname.replace(/\/+$/, '') || '/'
    if (/indeed\.com/.test(host)) {
      const jk = u.searchParams.get('jk')
      return jk ? `https://${host}/viewjob?jk=${jk.toLowerCase()}` : `https://${host}${path}`
    }
    return `https://${host}${path}`
  } catch {
    return s.toLowerCase().replace(/\/+$/, '')
  }
}

// Chave anti-duplicata (plano, §5): URL normalizada + empresa + título.
export function dedupeKey(item) {
  return `${normalizeUrl(item?.url || item?.id || '')}|${norm(item?.company || '')}|${norm(item?.title || '')}`
}

// Plataforma deduzida da URL (mesma regra do queueItem, abaixo).
export function platformFromUrl(raw) {
  const u = normalizeUrl(raw)
  return /catho\.com\.br/.test(u) ? 'catho'
    : /gupy\.io/.test(u) ? 'gupy'
    : /linkedin\.com/.test(u) ? 'linkedin'
    : /indeed\.com/.test(u) ? 'indeed'
    : /solides/.test(u) ? 'solides'
    : /glassdoor\.com/.test(u) ? 'glassdoor'
    : /jobbol\.com\.br/.test(u) ? 'jobbol' : 'outra'
}

// Item da fila a partir de uma vaga achada (busca, Mercado, envio diário):
// URL normalizada como id, plataforma deduzida da URL, status 'fila'.
// queueId (Fase 3): o id da vaga no servidor (jobs.id). Sem ele a extensão
// não consegue confirmar o envio pela API — o registro fica só local.
// Antes vivia em ApplyQueue.jsx (12/2026: movido para cá, porque o helper
// puro startSearchBatch — abaixo — também constrói itens; é puro: usa só
// normalizeUrl + platformFromUrl).
export function queueItem({ url, title, company, modes, platform, queueId }) {
  const u = normalizeUrl(url)
  const plat = platform || platformFromUrl(u)
  return { id: u, url: u, title: String(title || '').trim() || u, company: String(company || '').trim(), modes: modes || [], platform: plat, status: 'fila', addedAt: new Date().toISOString(), ...(queueId ? { queueId } : {}) }
}

// Vaga fictícia de teste (nunca pode ser enviada): identificada por título +
// empresa. A regra é do processo, não do envio — nenhum formulário (a
// importação por link/texto nem a vaga externa) pode colocá-la na fila.
export function isTestJob({ title, company } = {}) {
  return /analista de suporte junior/.test(norm(title || '')) && /empresa ficticia teste/.test(norm(company || ''))
}

// Link externo válido: http(s) com host. Devolve a URL normalizada ou ''.
export function validExternalUrl(raw) {
  const s = String(raw || '').trim()
  if (!/^https?:\/\//i.test(s)) return ''
  try {
    const u = new URL(s)
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return ''
  } catch { return '' }
  return normalizeUrl(s)
}

// Registro em Candidaturas (er.apps) de vaga enviada POR FORA da plataforma:
// só mapeia quantos currículos já foram enviados. Não entra na fila, não
// gera kit e não é pego pelo preparar/envio automático. Conta no total de
// Enviada (status), mas NÃO no uso do dia: usageToday ignora registros
// externos, porque os limites diários governam o que a plataforma ainda
// vai enviar — o envio por fora já aconteceu.
export function externalAppRecord({ url, title, company, platform, date = new Date() } = {}) {
  const link = validExternalUrl(url)
  return {
    id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now() + Math.random()),
    platform: platform || platformFromUrl(link),
    company: cleanText(company),
    role: cleanText(title),
    link,
    fit: '',
    status: 'Enviada',
    date: date.toLocaleDateString('pt-BR'),
    externo: true,
  }
}

// Duplicata de link externo: mesmo link normalizado já na fila ('fila') ou
// já registrado em Candidaturas ('registrada'); null quando é novo.
export function externalDuplicate({ queue = [], apps = [] } = {}, url) {
  const link = validExternalUrl(url)
  if (!link) return null
  if ((queue || []).some((q) => normalizeUrl(q.url || q.id || '') === link)) return 'fila'
  if ((apps || []).some((a) => normalizeUrl(a.link || '') === link)) return 'registrada'
  return null
}

export function migrateQueueItem(item) {
  const it = { ...item }
  const old = it.status
  it.status = LEGACY_STATUS[old] || 'fila'
  if (old === 'ja' && !it.note) it.note = 'Já enviada antes.'
  if (old === 'erro' && !it.failure) it.failure = { code: 'falha', message: it.note || 'O envio automático falhou.' }
  if (it.status === 'nao-enviada' && !it.failure) it.failure = { code: 'falha', message: it.note || 'O envio falhou sem motivo informado pela plataforma.' }
  return it
}

// Migra a fila guardada e elimina duplicatas, mantendo o item mais avançado
// (e mesclando perguntas/respostas das cópias). Devolve { items, removed, changed }.
export function migrateQueue(list) {
  const seen = new Map()
  let removed = 0, changed = false
  for (const raw of Array.isArray(list) ? list : []) {
    const it = migrateQueueItem(raw)
    if (it.status !== raw.status) changed = true
    const key = dedupeKey(it)
    const prev = seen.get(key)
    if (!prev) { seen.set(key, it); continue }
    removed++; changed = true
    const winner = (RANK[it.status] ?? 0) >= (RANK[prev.status] ?? 0) ? it : prev
    const loser = winner === it ? prev : it
    seen.set(key, {
      ...winner,
      questions: winner.questions?.length ? winner.questions : loser.questions || [],
      answers: { ...(loser.answers || {}), ...(winner.answers || {}) },
      addedAt: [winner.addedAt, loser.addedAt].filter(Boolean).sort()[0] || winner.addedAt,
      // Currículo enviado anexado (12/2026): a mescla não pode perder o
      // anexo — o perdedor pode ser o item enviado (rank 6) com sentKit.
      ...(winner.sentKit || loser.sentKit ? { sentKit: winner.sentKit || loser.sentKit } : {}),
    })
  }
  return { items: [...seen.values()], removed, changed }
}

// Insere itens novos sem duplicar os que já estão na fila (usado pela fila
// automática, pelo envio diário e pelo Mercado).
export function upsertQueueItems(prev, items) {
  const { items: base } = migrateQueue(prev)
  const keys = new Set(base.map(dedupeKey))
  const fresh = []
  for (const raw of items || []) {
    const it = migrateQueueItem(raw)
    if (keys.has(dedupeKey(it))) continue
    keys.add(dedupeKey(it))
    fresh.push(it)
  }
  return [...fresh, ...base]
}

// Motivo de falha específico — nunca o genérico "a página não respondeu".
// Recebe o resultado da extensão ({ ok, skipped, needs, error, unknownFormat }).
export function failureReason(r = {}) {
  if (r.skipped) return { code: 'pulada', message: r.error || 'Pulada pela regra da fila.' }
  switch (r.needs) {
    case 'login':
      return { code: 'login', message: 'A plataforma pediu login/cadastro. Entre no site e tente de novo.' }
    case 'verificacao':
      return { code: 'verificacao', message: r.error || 'A plataforma pediu uma verificação (captcha ou confirmação). Resolva na página da vaga e tente de novo.' }
    case 'questionario':
      return r.unknownFormat
        ? { code: 'questionario-formato', message: 'A vaga tem um questionário num formato que o sistema ainda não preenche: responda na página da vaga.' }
        : { code: 'questionario', message: 'A vaga tem questionário sem resposta verdadeira no currículo: clique em Responder.' }
    default:
      break
  }
  const e = String(r.error || '')
  if (/tempo esgotado|timeout/i.test(e)) return { code: 'tempo-esgotado', message: 'A página demorou demais para responder. Tente de novo mais tarde.' }
  if (/não respondeu|nao respondeu/i.test(e)) return { code: 'pagina-sem-resposta', message: 'A página da vaga não respondeu ao pedido da extensão. Recarregue a página da vaga e tente de novo.' }
  if (/login/i.test(e)) return { code: 'login', message: 'A plataforma pediu login/cadastro. Entre no site e tente de novo.' }
  if (e) return { code: 'falha', message: e }
  return { code: 'falha', message: 'O envio falhou sem motivo informado pela plataforma.' }
}

// Travamento "Respostas prontas: enviando…" (fix-fila-travada-enviando,
// 07/12/2026): a nota é escrita quando o envio é aceito e carimbada com
// sendingAt. Sem job em andamento, um item com essa nota e mais de 30 min —
// ou sem carimbo (nota escrita antes desta correção, como as 5 vagas travadas
// de Indeed) — está parado: volta para a fila com o motivo e o botão
// "Tentar de novo", sem apagar nada. Puro e testável em Node.
export const SENDING_NOTE = 'Respostas prontas: enviando…'
export const STUCK_AFTER_MS = 30 * 60 * 1000
export function isStuckSending(item, nowMs = Date.now()) {
  if (item?.note !== SENDING_NOTE) return false
  const sentAt = item.sendingAt ? Date.parse(item.sendingAt) : NaN
  if (!Number.isNaN(sentAt) && nowMs - sentAt <= STUCK_AFTER_MS) return false
  if (item.resultAt && !Number.isNaN(sentAt) && Date.parse(item.resultAt) >= sentAt) return false
  return true
}
export function recoverStuckSending(item) {
  return { ...item, sendingAt: undefined, note: '', failure: { code: 'envio-sem-resultado', message: 'O envio não registrou resultado desta vaga. Tente de novo.' } }
}

// Fechar o loop (fix-fila-travada-enviando): quando o job termina, os itens
// do lote enviado que não têm resultado — e não estão mais pendentes — viram
// não-enviada. Itens ainda pendentes (parada manual ou limite) não são falha.
export function missingBatchResults(batchIds, job) {
  const resultIds = new Set((job?.results || []).map((r) => r.id))
  const pendingIds = new Set((job?.pending || []).map((p) => p.id))
  return (batchIds || []).filter((id) => !resultIds.has(id) && !pendingIds.has(id))
}

// Confirmação em 1 clique (plano, §4). 'enviada' cria também o registro em
// Candidaturas (ver appRecord); 'pulada' guarda o motivo; 'voce' pede ajuda.
export function confirmOutcome(item, outcome, note = '') {
  const now = new Date().toISOString()
  if (outcome === 'enviada') return { ...item, status: 'enviada', confirmedAt: now, confirmedMode: 'manual', note: note || 'Confirmada manualmente.' }
  if (outcome === 'pulada') return { ...item, status: 'pulada', skipReason: note || 'Sem motivo informado.', confirmedAt: now, confirmedMode: 'manual' }
  if (outcome === 'voce') return { ...item, status: 'voce', note: note || 'Precisa de ajuda — revise as respostas ou a vaga.', confirmedAt: now, confirmedMode: 'manual' }
  return item
}

// Data e hora da última execução de uma candidatura (12/2026): o evento
// mais recente do item, para o cartão mostrar "executada pela última vez
// em ...". Candidatos: confirmedAt, resultAt, cvAt, addedAt. Regras: compara
// as datas (Date.parse), não a ordem dos campos; empate desempata por
// prioridade enviada > tentativa > kit > adicionada (o envio pela extensão
// grava confirmedAt === resultAt com o mesmo r.at); confirmedAt só é
// 'enviada' quando status === 'enviada' — com status 'pulada'/'voce' ele é
// o carimbo da confirmação manual daquele desfecho (kinds 'pulada'/'voce');
// data inválida é ignorada. Sem timestamp válido → null.
export function lastRunAt(item) {
  if (!item || typeof item !== 'object') return null
  const cands = []
  const push = (at, kind, priority) => {
    const t = Date.parse(at)
    if (!Number.isNaN(t)) cands.push({ at: new Date(t).toISOString(), kind, priority, t })
  }
  if (item.confirmedAt) {
    const kind = item.status === 'enviada' ? 'enviada' : item.status === 'pulada' ? 'pulada' : item.status === 'voce' ? 'voce' : null
    if (kind) push(item.confirmedAt, kind, 4)
  }
  if (item.resultAt) push(item.resultAt, 'tentativa', 3)
  if (item.cvAt) push(item.cvAt, 'kit', 2)
  if (item.addedAt) push(item.addedAt, 'adicionada', 1)
  if (!cands.length) return null
  cands.sort((a, b) => (b.t - a.t) || (b.priority - a.priority))
  return { at: cands[0].at, kind: cands[0].kind }
}

// Texto pt-BR da última execução, com data e hora: "Enviada em 08/12/2026
// às 09:35 (com a ajuda do Muse)". Sem timestamp válido → ''.
export function lastRunLabel(item) {
  const last = lastRunAt(item)
  if (!last) return ''
  let when = ''
  try {
    const d = new Date(last.at)
    if (Number.isNaN(d.getTime())) return ''
    when = `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  } catch { return '' }
  switch (last.kind) {
    case 'enviada': {
      const mode = item?.confirmedMode === 'manual' ? ' (manual)' : item?.confirmedMode === 'muse' ? ' (com a ajuda do Muse)' : ' (automática)'
      return `Enviada em ${when}${mode}`
    }
    case 'tentativa': return `Última tentativa em ${when}`
    case 'kit': return `Kit pronto em ${when}`
    case 'pulada': return `Pulada em ${when}`
    case 'voce': return `Marcada como precisa de você em ${when}`
    default: return `Adicionada em ${when}`
  }
}

// Registro em Candidaturas (er.apps) gerado pela confirmação manual — é o que
// alimenta o contador do Painel e o relatório copiável. Currículo enviado
// anexado (12/2026): o registro carrega a referência do kit enviado
// (item.sentKit), para "Ver o currículo enviado" abrir o PDF exato.
export function appRecord(item) {
  return {
    id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now() + Math.random()),
    platform: item.platform || 'catho',
    company: cleanText(item.company),
    role: cleanText(item.title),
    link: item.url,
    fit: '',
    status: 'Enviada',
    date: new Date().toLocaleDateString('pt-BR'),
    manual: true,
    ...(item.sentKit ? { sentKit: item.sentKit } : {}),
  }
}

// Aplica o resultado de POST /api/queue/prepare na fila local. O servidor
// devolve job_id (jobs.id) e status; o item local correspondente é o que
// tem queueId === job_id (guardado na importação). Sem isso, o kit gerado
// no servidor nunca mudava o status local: a vaga continuava "Na fila" e
// o contador/filtro "Kit pronto" ficava em 0 (bug de 07/12/2026).
// Itens sem queueId (só locais, sem kit no servidor) e itens com outro
// status no resultado ('falhou', 'pulado') ficam como estão.
export function applyPrepareResults(queue, results) {
  const ready = new Map()
  for (const r of results || []) if (r?.status === 'kit' && r.job_id) ready.set(r.job_id, r)
  if (!ready.size) return queue
  return (queue || []).map((it) => {
    const hit = it?.queueId ? ready.get(it.queueId) : undefined
    return hit ? { ...it, status: 'kit', match_score: hit.match_score ?? it.match_score ?? null } : it
  })
}

export function queueCounts(queue) {
  const counts = Object.fromEntries(QUEUE_STATUSES.map((s) => [s, 0]))
  for (const q of queue || []) {
    const key = QUEUE_LABEL[q.status] ? q.status : 'fila'
    counts[key] += 1
  }
  return counts
}

export function paginate(list, page, size) {
  const total = list.length
  const pages = Math.max(1, Math.ceil(total / size))
  const p = Math.min(Math.max(1, page), pages)
  return { pageItems: list.slice((p - 1) * size, p * size), page: p, pages, total }
}

// Uso do dia por plataforma (tela de uso/cotas). Conta candidaturas únicas
// do dia — por link — entre as confirmadas na fila e as registradas, e compara
// com os limites diários já configurados (Configurações). Sem extensão o envio
// é manual, então o uso conta as confirmações; Gupy/Sólides estão "em breve".
export function usageToday({ queue = [], apps = [], prefs = {}, now = new Date() } = {}) {
  const today = now.toLocaleDateString('pt-BR')
  const cfg = autoCfg(prefs)
  const sentLinks = new Set()
  // Registros externos (enviados por fora, `externo: true`) NÃO entram no
  // uso do dia: eles contam no total de Enviada, mas o envio já aconteceu —
  // os limites diários governam só o que a plataforma ainda vai enviar, e a
  // capacidade restante do dia não pode ser reduzida por eles.
  for (const a of apps) if (a?.status === 'Enviada' && !a.externo && a.date === today && a.link) sentLinks.add(normalizeUrl(a.link))
  for (const q of queue) {
    if (q?.status !== 'enviada' || !q.confirmedAt) continue
    try { if (new Date(q.confirmedAt).toLocaleDateString('pt-BR') === today) sentLinks.add(normalizeUrl(q.url)) } catch { /* data inválida */ }
  }
  const rows = AUTO_PLATFORMS.map((p) => {
    const c = cfg.platforms[p.id] || { on: false, limit: p.limit }
    const used = [...sentLinks].filter((u) => {
      const q = queue.find((x) => normalizeUrl(x.url) === u)
      const a = apps.find((x) => normalizeUrl(x.link) === u)
      return (q?.platform || a?.platform) === p.id
    }).length
    return { id: p.id, name: p.name, ready: p.ready, on: !!c.on && cfg.enabled, used, limit: Number(c.limit) || 0 }
  })
  return { today, rows }
}

// "Aprender resposta" (plano, §4): valida uma resposta editada/colada antes de
// guardá-la no banco de respostas. Documentos e dados pessoais nunca entram.
const ID_DOC_Q = /\b(cpf|rg|cnh|passaporte|pis|ctps|documento de identidade|data de nascimento)\b/i
export function qaKey(label) {
  return norm(label).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
}
export function learnAnswer(question, answer) {
  const q = cleanText(question)
  const a = cleanText(answer)
  if (!q || !a) return { ok: false, error: 'Resposta vazia.' }
  if (ID_DOC_Q.test(q)) return { ok: false, error: 'Dado pessoal: não é guardado no banco de respostas.' }
  return { ok: true, key: qaKey(q), question: q, answer: a }
}

// Modo Muse (celular sem extensão, 07/12/2026): rodada guiada em que o Muse
// abre cada vaga no navegador, preenche com o kit, anexa o PDF e confirma.
// Não depende da extensão nem do `ready` das plataformas: todas entram
// (Catho, LinkedIn, Indeed, Gupy, Sólides, Glassdoor e Jobbol), sempre no fluxo
// manual (kit + abrir vaga). Puro e testável em Node, como o resto deste
// módulo. O estado da rodada vive em `localStorage` (`er.museRound`,
// sincronizado com a conta via `user_state` como o resto da fila).
export const MUSE_ROUND_KEY = 'er.museRound'
// Motivos de parada da rodada. 'manual' é parar sem motivo específico; os
// demais registram o motivo também no item atual (ver museStopItem).
export const MUSE_STOP_REASONS = {
  login: { code: 'login', label: 'login na plataforma', message: 'A plataforma pediu login/cadastro. Entre no site e tente de novo.' },
  verificacao: { code: 'verificacao', label: 'verificação (captcha)', message: 'A plataforma pediu uma verificação (captcha ou confirmação). Resolva na página da vaga e tente de novo.' },
  teste: { code: 'teste', label: 'teste da vaga', message: 'A vaga inclui um teste que só você pode fazer. Abra a vaga e faça o teste.' },
  'sem-resposta': { code: 'questionario', label: 'pergunta sem resposta', message: 'A vaga tem uma pergunta sem resposta verdadeira no currículo: responda na página da vaga ou no banco de respostas.' },
}
// Enviáveis no modo Muse: Na fila ou Kit pronto, em qualquer plataforma.
export function museSendable(queue) {
  return (queue || []).filter((q) => q?.status === 'fila' || q?.status === 'kit')
}
// Cria a rodada a partir da fila atual; sem enviável, não há rodada (null).
export function startMuseRound(queue, now = new Date()) {
  const items = museSendable(queue)
  if (!items.length) return null
  return { startedAt: now.toISOString(), itemIds: items.map((i) => i.id), sentIds: [], currentId: items[0].id, status: 'ativa', stopReason: null, stopNote: '', stoppedAt: null }
}
export function museRoundProgress(round) {
  const total = round?.itemIds?.length || 0
  const sent = round?.sentIds?.length || 0
  return { sent, total, done: total > 0 && sent >= total }
}
// Próximo item da rodada ainda enviável (na ordem da fila). Um item pode
// ter saído de fila/kit fora do painel (ex.: "Marquei como enviada" na
// lista) — a rodada pula para o próximo sem perder o progresso.
export function nextMuseItem(round, queue) {
  if (!round || round.status !== 'ativa') return null
  const sendable = new Set(museSendable(queue).map((q) => q.id))
  return (round.itemIds || []).map((id) => (queue || []).find((q) => q.id === id)).find((q) => q && sendable.has(q.id)) || null
}
// Reconcilia a rodada com a fila: confirmações feitas fora do painel contam
// como enviadas, e a rodada avança para o próximo enviável ou conclui.
export function advanceMuseRound(round, queue) {
  if (!round) return null
  const sentIds = [...new Set([...(round.sentIds || []), ...(round.itemIds || []).filter((id) => (queue || []).find((x) => x.id === id)?.status === 'enviada')])]
  const next = nextMuseItem({ ...round, sentIds }, queue)
  if (!next) return { ...round, sentIds, currentId: null, status: 'concluida', stoppedAt: round.stoppedAt || new Date().toISOString() }
  return { ...round, sentIds, currentId: next.id, status: 'ativa' }
}
export function stopMuseRound(round, reason, note = '') {
  if (!round) return null
  const r = MUSE_STOP_REASONS[reason]
  return { ...round, status: 'parada', stopReason: reason || 'manual', stopNote: note || r?.message || '', stoppedAt: new Date().toISOString() }
}
// Registra o motivo da parada no item atual, no mesmo formato das falhas da
// extensão: login/verificação/teste viram 'nao-enviada' com failure (e o
// botão "Tentar de novo"); pergunta sem resposta vira 'voce' (Precisa de
// você). Motivo desconhecido não toca no item.
export function museStopItem(item, reason) {
  if (!item) return item
  const now = new Date().toISOString()
  if (reason === 'sem-resposta') return { ...item, status: 'voce', note: MUSE_STOP_REASONS['sem-resposta'].message, confirmedAt: now, confirmedMode: 'manual' }
  const r = MUSE_STOP_REASONS[reason]
  if (!r) return item
  return { ...item, status: 'nao-enviada', note: '', failure: { code: r.code, message: r.message } }
}

// Busca de novas vagas no Modo Muse (07/12/2026): os termos são os cargos
// de foco (prefs.roles, separados por vírgula, ponto-e-vírgula, barra ou
// pipe), até 12 — o mesmo teto da busca da Gupy no servidor. Sem cargo de
// foco, não há busca (a seção do modo explica o porquê).
export const MUSE_SEARCH_KEY = 'er.museSearch'
export function museSearchTerms(prefs) {
  const roles = String(prefs?.roles || '').split(/[,;/|]/).map((s) => s.trim()).filter(Boolean)
  return [...new Set(roles)].slice(0, 12)
}

// Busca nas 7 plataformas no Modo Muse (07/12/2026, +Jobbol em 09/12/2026):
// só a Gupy é buscada pelo servidor (a API pública aceita o datacenter);
// as outras 6 são buscadas pelo navegador, abrindo a busca do site com o
// login da usuária — Catho, Glassdoor e Jobbol bloqueiam o datacenter (403
// provado por probe: Catho e Glassdoor em 07/12/2026, Jobbol em 09/12/2026
// com desafio Cloudflare) e LinkedIn, Indeed e Sólides não têm busca no servidor.
export const MUSE_SEARCH_PLATFORMS = [
  { id: 'gupy', via: 'servidor' },
  { id: 'catho', via: 'navegador' },
  { id: 'linkedin', via: 'navegador' },
  { id: 'indeed', via: 'navegador' },
  { id: 'solides', via: 'navegador' },
  { id: 'glassdoor', via: 'navegador' },
  { id: 'jobbol', via: 'navegador' },
]

// Marca uma plataforma como buscada no Modo Muse (08/12/2026): registra
// `searchedAt` (e limpa o contador de achadas, que só a Gupy preenche).
// Pura: usada pelo painel do modo (openMuseSearch) e pela aba de busca
// (Search.jsx grava direto no estado persistido) — antes, só o botão do
// painel marcava, então buscas abertas pela aba de busca não atualizavam
// o "buscada às" (Catho/LinkedIn/Indeed ficaram com a marca antiga).
// Plataforma desconhecida não toca no estado; sem `now`, usa a hora atual.
export function markMuseSearchOpened(search, platformId, now = new Date()) {
  if (!platformId || !MUSE_SEARCH_PLATFORMS.some((p) => p.id === platformId)) return search || { jobs: [], at: null, terms: [] }
  const base = search || { jobs: [], at: null, terms: [] }
  const at = now instanceof Date ? now.toISOString() : String(now || new Date().toISOString())
  return { ...base, platforms: { ...(base.platforms || {}), [platformId]: { searchedAt: at, found: null } } }
}

// Buscar vagas — nova fila (12/2026): a busca do Modo Muse inicia um lote
// marcado dentro da fila única (não uma segunda fila). startSearchBatch
// filtra as vagas achadas, nesta ordem — URL inválida/sem http(s) (fora,
// sem contar); empresa excluída; vaga fictícia de teste; já na fila
// (duplicada); já registrada em Candidaturas (já enviada) — constrói os
// itens novos (queueItem + batchId/batchAt, com addedAt = hora do lote) e
// devolve o resumo do lote. Sem item novo, items: [] e batch: null — não
// se cria lote vazio. migrateQueue preserva campos desconhecidos, então
// batchId/batchAt sobrevivem ao carregamento da fila; um item duplicado de
// um existente não é recriado nem ganha marcador (upsertQueueItems mantém
// o existente). Puro e testável em Node, como o resto deste módulo.
export const BUSCAR_VAGAS_BATCH_KEY = 'er.buscarVagasBatch'
export const BUSCAR_VAGAS_PEDIDO_KEY = 'er.buscarVagasPedido'
export function startSearchBatch({ jobs = [], queue = [], apps = [], excluded = [], modes = [], terms = [], now } = {}) {
  const at = now instanceof Date ? now.toISOString() : String(now || new Date().toISOString())
  const id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `bv-${Date.parse(at) || Date.now()}`
  const skipped = { duplicadas: 0, excluidas: 0, jaEnviadas: 0, teste: 0 }
  const seen = new Set()
  const items = []
  for (const j of jobs || []) {
    const url = normalizeUrl(j?.url || '')
    if (!/^https:\/\//.test(url)) continue
    if (excludedBy(j?.company, excluded)) { skipped.excluidas++; continue }
    if (isTestJob({ title: j?.name || j?.title, company: j?.company })) { skipped.teste++; continue }
    const it = queueItem({ url, title: j?.name || j?.title, company: j?.company, modes: allModes(modes) ? [] : modes })
    const key = dedupeKey(it)
    if (seen.has(key) || (queue || []).some((x) => dedupeKey(x) === key)) { skipped.duplicadas++; continue }
    if ((apps || []).some((a) => normalizeUrl(a.link || '') === url)) { skipped.jaEnviadas++; continue }
    seen.add(key)
    items.push({ ...it, batchId: id, batchAt: at, addedAt: at })
  }
  if (!items.length) return { items: [], batch: null, skipped }
  return {
    items,
    batch: { id, at, terms: [...(terms || [])], found: (jobs || []).length, added: items.length, skipped },
    skipped,
  }
}

// Texto do lote: "Nova fila iniciada em 08/12 às 11:40 · 12 vagas novas".
export function batchLabel(batch) {
  if (!batch) return ''
  const d = new Date(batch.at)
  const when = Number.isNaN(d.getTime()) ? '' : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  const n = Number(batch.added) || 0
  return `Nova fila iniciada em ${when} · ${n} vaga${n !== 1 ? 's' : ''} nova${n !== 1 ? 's' : ''}`
}

// Resumo local de POST /api/queue/prepare (08/12/2026): compara a fila
// antes e depois de applyPrepareResults e conta o que realmente mudou no
// navegador. O servidor conta em `prepared` todo item com kit — incluindo
// os que já estavam prontos (cache) e os sem correspondente local — então
// a mensagem "N kit(s) pronto(s)" mentia quando o filtro "Kit pronto" não
// subia junto. `localOnly` são os itens "Na fila" sem queueId: o servidor
// nem os conhece, então nenhum "Preparar fila" gera o kit deles.
export function prepareLocalSummary(before, after) {
  const was = new Map((before || []).map((q) => [q.id, q]))
  let newlyReady = 0, alreadyReady = 0, stillPending = 0, localOnly = 0
  for (const q of after || []) {
    if (q?.status === 'kit') {
      if (was.get(q.id)?.status === 'kit') alreadyReady++
      else if (was.has(q.id)) newlyReady++
    } else if (q?.status === 'fila') {
      stillPending++
      if (!q?.queueId) localOnly++
    }
  }
  return { newlyReady, alreadyReady, stillPending, localOnly }
}

// Prompt diário do Modo Muse no celular (08/12/2026): texto pronto para a
// usuária mandar para o Muse (ver MuseDailyPrompt.jsx). O caminho principal
// é a Web Share API (navigator.share): o app Muse é um destino de
// compartilhamento no Android e deixa o texto no composer pronto para
// enviar — nada é enviado sozinho. Não há deep link nem esquema de abertura
// do app Muse no repo e nenhum foi inventado; onde não há compartilhamento,
// o caminho continua sendo copiar o prompt e colar no chat. O prompt manda
// o Muse fazer a rodada do dia: entrar no Me Recruta, logar nas 6
// plataformas com as sessões do navegador do celular, buscar vagas novas
// nos cargos de foco (só remoto, Brasil), preparar a fila e enviar os
// currículos pelo Me Recruta, marcando como enviado só após confirmação no
// site. As regras duras vão no texto: nunca a vaga fictícia de teste, nunca
// inventar dados, inglês "básico a intermediário", pretensão R$ 15.000 e
// piso R$ 6.000, parar em teste/verificação ou pergunta sem resposta no
// kit/banco. Sem dados pessoais no texto (nada de e-mail): o prompt é
// genérico.
//
// Escopo lusófono (08/12/2026): com a preferência "Buscar vagas fora do
// Brasil (países de língua portuguesa)" ligada, museDailyPrompt(prefs)
// devolve a variante com o escopo ("só remotas em países de língua
// portuguesa (Portugal, ...)") e a regra de pretensão para vagas de fora —
// sem valor fixo, alinhada por vaga (mercado + perfil + faixa da empresa),
// com as faixas de Portugal 2026. O valor em reais do banco (R$ 15.000)
// nunca é usado nas vagas de fora: está abaixo do mercado sénior português.
export const LUSOFONO_COUNTRIES = ['Portugal', 'Angola', 'Moçambique', 'Cabo Verde', 'Guiné-Bissau', 'São Tomé e Príncipe', 'Timor-Leste']
export function isLusofonoSearch(prefs) {
  return !!prefs?.lusofonoSearch
}
export function lusofonoCountriesText() {
  return LUSOFONO_COUNTRIES.join(', ').replace(/, ([^,]*)$/, ' e $1')
}
// Pretensão para vagas fora do Brasil (08/12/2026, decisão da usuária):
// Portugal 2026, bruto anual, 14 pagamentos/ano (mensal = anual/14).
const LUSOFONO_SALARY_RULE = 'Para vagas fora do Brasil (países de língua portuguesa): não use a pretensão em reais do banco (R$ 15.000 está abaixo do mercado sénior português). Use as faixas de Portugal 2026, bruto anual (mensal = anual/14): sénior em empresa local portuguesa €45–60 mil/ano; empresa internacional/remote-first €60–85 mil/ano; arquiteto/staff/principal €70–90 mil+/ano; PJ/B2B cerca de 20% acima da faixa de empregado. Se a vaga divulgar faixa, alinhe dentro dela (meio para cima, pelo perfil sénior/arquiteta); se não divulgar, use a faixa do tipo de empresa. Nunca aceite abaixo do piso do mercado sénior local.'
export function museDailyPrompt(prefs) {
  if (!isLusofonoSearch(prefs)) return MUSE_DAILY_PROMPT
  return `${MUSE_DAILY_PROMPT
    .replace('só remotas no Brasil', `só remotas em países de língua portuguesa (${lusofonoCountriesText()})`)
    .replace('a pretensão salarial é R$ 15.000', 'a pretensão salarial no Brasil é R$ 15.000')} ${LUSOFONO_SALARY_RULE}`
}
export const MUSE_DAILY_PROMPT = `Use o Me Recruta (https://me-recruta.pages.dev/) com a minha conta para buscar vagas e enviar currículos hoje. Entre nas plataformas LinkedIn, Catho, Gupy, Indeed, Sólides, Glassdoor e Jobbol com os logins já salvos no navegador do celular e confira se estou logada em cada uma. Busque vagas novas nos meus cargos de foco das Configurações, só remotas no Brasil. Adicione as novas à fila, prepare a fila para gerar os kits e envie os currículos com a ajuda do Muse, marcando cada vaga como enviada só depois de confirmar o envio no site da plataforma. Repita isso todos os dias. Regras: nunca envie a vaga fictícia de teste; nunca invente dados ou competências — use só o currículo e o banco de respostas; o meu nível de inglês é básico a intermediário (nunca responda Avançado, C1 nem cite Duolingo); a pretensão salarial é R$ 15.000 e aceito acima de R$ 6.000; se a vaga pedir teste ou verificação, ou tiver pergunta sem resposta no kit ou no banco, pare a vaga e me avise qual é a pergunta.`

// O prompt diário pode ser compartilhado? (Web Share API, 08/12/2026):
// o navegador precisa ter navigator.share; quando existe canShare, ele
// precisa aceitar o texto. Puro e testável em Node: recebe um navegador
// parecido com o real (só para os checks); sem argumento, lê o navigator
// global. Sem navegador (Node), devolve false — o botão nem aparece e a
// cópia continua sendo o caminho.
export function canSharePrompt(nav, text = MUSE_DAILY_PROMPT) {
  const n = nav || (typeof navigator !== 'undefined' ? navigator : null)
  if (!n || typeof n.share !== 'function') return false
  try {
    return typeof n.canShare !== 'function' || n.canShare({ text })
  } catch { return false }
}

// Confirmação do Muse registrada no sistema (07/12/2026): quando o Muse
// conclui o envio no site da plataforma e retorna a vaga como enviada, o
// item vira 'enviada' com a origem 'muse' — distinta da confirmação manual
// ('manual') e da automática da extensão ('extension') —, a data e a
// evidência do site na nota. A rodada avança pela reconciliação existente
// (advanceMuseRound já conta 'enviada'). Sem item, devolve null.
export function confirmMuseSent(item, evidence = '') {
  if (!item) return null
  const now = new Date().toISOString()
  const ev = String(evidence || '').trim()
  return { ...item, status: 'enviada', confirmedAt: now, confirmedMode: 'muse', note: ev ? `Enviado pelo Muse — ${ev}` : 'Enviado pelo Muse.', failure: undefined }
}

// Análise de perfil no Modo Muse (celular sem extensão, 08/12/2026): o Muse
// abre o perfil da usuária em cada plataforma no navegador, compara com o
// currículo base e registra aqui o que melhorar. O app só exibe e registra
// — a análise em si é feita pelo agente navegando; nada é lido nem alterado
// automaticamente (ao contrário da análise da aba "Plano por plataforma",
// que usa a extensão para ler o perfil e a IA para comparar). O estado vive
// em `localStorage` (`er.museProfile`, sincronizado com a conta via
// `user_state` como o resto da fila). Por plataforma:
// { updatedAt, items: [{ id, label, status, note }], resumo }.
export const MUSE_PROFILE_KEY = 'er.museProfile'
// Status de cada item do checklist: ok (certo), melhorar (existe mas pode
// melhorar) ou falta (não existe no perfil). Sem status = ainda não analisado.
export const MUSE_PROFILE_STATUSES = {
  ok: { label: 'OK', tone: 'bg-emerald-100 text-emerald-800' },
  melhorar: { label: 'Melhorar', tone: 'bg-amber-100 text-amber-800' },
  falta: { label: 'Faltando', tone: 'bg-rose-100 text-rose-800' },
}
// Checklist de análise por plataforma: genérico para as 6, com os itens
// específicos que o código já conhece (URL personalizada só no LinkedIn,
// teste Profiler só na Sólides). A lista de plataformas de cada item vem dos
// passos de src/platforms.js: pretensão salarial só existe no perfil da
// Catho e do Indeed; currículo anexado só no Indeed e no Glassdoor;
// disponibilidade só no Indeed; resumo/sobre não existe no perfil da Catho,
// do Indeed nem da Sólides.
export const MUSE_PROFILE_ITEMS = [
  { id: 'foto', label: 'Foto de perfil', platforms: ['linkedin', 'catho', 'gupy', 'indeed', 'solides', 'glassdoor'] },
  { id: 'titulo', label: 'Título / objetivo com o cargo-alvo', platforms: ['linkedin', 'catho', 'indeed', 'glassdoor'] },
  { id: 'resumo', label: 'Resumo / Sobre', platforms: ['linkedin', 'gupy', 'glassdoor'] },
  { id: 'experiencia', label: 'Experiência (cargos, datas e resultados)', platforms: ['linkedin', 'catho', 'gupy', 'indeed', 'solides', 'glassdoor'] },
  { id: 'habilidades', label: 'Habilidades (só as confirmadas do currículo)', platforms: ['linkedin', 'catho', 'gupy', 'indeed', 'solides', 'glassdoor'] },
  { id: 'formacao', label: 'Formação', platforms: ['linkedin', 'catho', 'gupy', 'indeed', 'solides', 'glassdoor'] },
  { id: 'localizacao', label: 'Localização', platforms: ['linkedin', 'catho', 'gupy', 'indeed', 'solides', 'glassdoor'] },
  { id: 'contato', label: 'Contato / e-mail atualizado', platforms: ['linkedin', 'catho', 'gupy', 'indeed', 'solides', 'glassdoor'] },
  { id: 'curriculo', label: 'Currículo anexado (PDF atualizado)', platforms: ['indeed', 'glassdoor'] },
  { id: 'pretensao', label: 'Pretensão salarial', platforms: ['catho', 'indeed'] },
  { id: 'disponibilidade', label: 'Disponibilidade / modalidade (remoto)', platforms: ['indeed'] },
  { id: 'links', label: 'Links (LinkedIn, GitHub, portfólio)', platforms: ['linkedin', 'gupy', 'solides', 'glassdoor'] },
  { id: 'url', label: 'URL personalizada do perfil', platforms: ['linkedin'] },
  { id: 'teste', label: 'Teste comportamental (Profiler) feito', platforms: ['solides'] },
]
export function museProfileItems(platformId) {
  return MUSE_PROFILE_ITEMS.filter((it) => it.platforms.includes(platformId))
}
// Página do perfil de cada plataforma: as mesmas URLs da análise da aba
// "Plano por plataforma" (src/ProfileAudit.jsx); o Glassdoor não tem URL de
// perfil no código — usa a home da plataforma (src/platforms.js). Nada aqui
// foi inventado: "Abrir perfil" abre a página da conta/perfil do site.
export const MUSE_PROFILE_PLATFORMS = [
  { id: 'linkedin', home: 'https://www.linkedin.com/in/me/' },
  { id: 'catho', home: 'https://www.catho.com.br/curriculo/' },
  { id: 'indeed', home: 'https://profile.indeed.com/' },
  { id: 'gupy', home: 'https://portal.gupy.io/candidate/curriculum' },
  { id: 'solides', home: 'https://perfil.vagas.solides.com.br/' },
  { id: 'glassdoor', home: 'https://www.glassdoor.com.br/' },
]
// Registra (ou atualiza) um item da análise de uma plataforma. Status
// inválido, item desconhecido ou plataforma vazia não tocam no estado; sem
// status e sem nota, o item é removido (volta a "não analisado"). O rótulo
// do item é guardado junto, para a análise registrada continuar legível se
// o checklist mudar. Sem itens e sem resumo, a plataforma some do registro.
export function setMuseProfileItem(profile, platformId, itemId, status, note = '', now = new Date()) {
  const p = { ...(profile || {}) }
  if (!platformId || !itemId) return p
  const st = status || ''
  if (st && !MUSE_PROFILE_STATUSES[st]) return p
  const item = MUSE_PROFILE_ITEMS.find((x) => x.id === itemId)
  if (!item) return p
  const n = String(note || '').trim()
  const prev = p[platformId] || { updatedAt: null, items: [], resumo: '' }
  const items = (prev.items || []).filter((x) => x.id !== itemId)
  if (st || n) items.push({ id: itemId, label: item.label, status: st, note: n })
  const next = { ...prev, updatedAt: now.toISOString(), items }
  if (!next.items.length && !String(next.resumo || '').trim()) { delete p[platformId]; return p }
  p[platformId] = next
  return p
}
// Resumo da análise de uma plataforma (texto livre do agente). Resumo vazio
// apaga o resumo guardado, sem apagar os itens.
export function setMuseProfileSummary(profile, platformId, resumo = '', now = new Date()) {
  const p = { ...(profile || {}) }
  if (!platformId) return p
  const prev = p[platformId] || { updatedAt: null, items: [], resumo: '' }
  const r = String(resumo || '').trim()
  const next = { ...prev, updatedAt: now.toISOString(), resumo: r }
  if (!next.items.length && !r) { delete p[platformId]; return p }
  p[platformId] = next
  return p
}
// Apaga a análise registrada de uma plataforma (para analisar de novo).
export function clearMuseProfile(profile, platformId) {
  const p = { ...(profile || {}) }
  delete p[platformId]
  return p
}
// Totais da seção: plataformas com análise registrada e itens por status.
export function museProfileCounts(profile) {
  const entries = Object.values(profile || {})
  let ok = 0, melhorar = 0, falta = 0
  for (const e of entries) for (const it of e?.items || []) {
    if (it.status === 'ok') ok++
    else if (it.status === 'melhorar') melhorar++
    else if (it.status === 'falta') falta++
  }
  return { analyzed: entries.filter((e) => (e?.items || []).length || String(e?.resumo || '').trim()).length, ok, melhorar, falta }
}
