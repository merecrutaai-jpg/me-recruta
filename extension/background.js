// Service worker: guarda status/perfil/vagas e faz a verificação de login sob demanda.
importScripts('sites.js', 'server-queue.js')

const get = (k, d) => chrome.storage.local.get(k).then((r) => r[k] ?? d)
const set = (o) => chrome.storage.local.set(o)

async function saveStatus(id, data) {
  const status = await get('status', {})
  status[id] = { ...status[id], ...data, checkedAt: new Date().toISOString() }
  await set({ status })
  return status
}

// Verificação: abre cada plataforma numa aba em segundo plano, espera o content script
// reportar e fecha a aba. Nenhuma senha é lida ou enviada.
const pendingChecks = new Map() // tabId -> {id, resolve}

async function checkOne(id) {
  const site = ER_SITES[id]
  const tab = await chrome.tabs.create({ url: site.checkUrl, active: false })
  return new Promise((resolve) => {
    const timer = setTimeout(async () => {
      pendingChecks.delete(tab.id)
      try { await chrome.tabs.remove(tab.id) } catch { /* já fechada */ }
      resolve(await saveStatus(id, { logged: null, note: 'sem resposta (site lento ou verificação de segurança)' }))
    }, 20000)
    pendingChecks.set(tab.id, {
      id,
      resolve: async (st) => {
        clearTimeout(timer)
        pendingChecks.delete(tab.id)
        try { await chrome.tabs.remove(tab.id) } catch { /* já fechada */ }
        resolve(st)
      },
    })
  })
}

// Abre o próprio perfil numa aba em segundo plano, espera o retrato e fecha.
const pendingProfiles = new Map() // tabId -> resolve
async function fetchProfile(platform) {
  const site = ER_SITES[platform]
  if (!site?.profileUrl) return null
  const tab = await chrome.tabs.create({ url: site.profileUrl, active: false })
  return new Promise((resolve) => {
    const timer = setTimeout(async () => {
      pendingProfiles.delete(tab.id)
      try { await chrome.tabs.remove(tab.id) } catch { /* */ }
      resolve({ error: 'timeout' })
    }, 45000)
    pendingProfiles.set(tab.id, async (snap) => {
      clearTimeout(timer)
      pendingProfiles.delete(tab.id)
      try { await chrome.tabs.remove(tab.id) } catch { /* */ }
      resolve(snap)
    })
  })
}

// Sem DOMParser no service worker: decodifica entidades numéricas (decimais
// &#234; e hexadecimais &#xEA;) e as nomeadas mais comuns. Antes só &#decimal;
// era tratado, por isso títulos chegavam como "S&#xEA;nior" / "Cach&#xE9;".
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ecirc: 'ê', Ecirc: 'Ê',
  eacute: 'é', Eacute: 'É', egrave: 'è', agrave: 'à', aacute: 'á', atilde: 'ã', Atilde: 'Ã',
  acirc: 'â', ccedil: 'ç', Ccedil: 'Ç', iacute: 'í', oacute: 'ó', ocirc: 'ô', otilde: 'õ',
  uacute: 'ú', ntilde: 'ñ', hellip: '…', mdash: '—', ndash: '–', ldquo: '“', rdquo: '”',
}
const decodeEntities = (s) => String(s || '')
  .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&([a-zA-Z]+);/g, (m, name) => NAMED_ENTITIES[name] ?? m)
const stripMarkdown = (s) => String(s || '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/(\*\*|__)([^*_]+?)\1/g, '$2')
  .replace(/`([^`]+)`/g, '$1')
const cleanText = (s) => stripMarkdown(decodeEntities(s)).replace(/\s+/g, ' ').trim()

// ---- Competências do LinkedIn: ler lista completa e aplicar mudanças aprovadas ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function waitTabComplete(tabId, timeout = 30000) {
  return new Promise((resolve) => {
    const t = setTimeout(() => { chrome.tabs.onUpdated.removeListener(fn); resolve(false) }, timeout)
    function fn(id, info) { if (id === tabId && info.status === 'complete') { clearTimeout(t); chrome.tabs.onUpdated.removeListener(fn); resolve(true) } }
    chrome.tabs.onUpdated.addListener(fn)
  })
}

async function goto(tabId, url) {
  await chrome.tabs.update(tabId, { url })
  await waitTabComplete(tabId)
  await sleep(2500) // o LinkedIn termina de montar a página depois do "complete"
}

async function sendToTab(tabId, msg, tries = 6) {
  for (let i = 0; i < tries; i++) {
    try { const r = await chrome.tabs.sendMessage(tabId, msg); if (r) return r } catch { /* script ainda carregando */ }
    await sleep(1500)
  }
  // Motivo específico (Fase 2): diz o que estava sendo tentado e quantas vezes,
  // em vez do genérico "a página não respondeu".
  const action = { 'cathoapply:run': 'candidatar na Catho', 'liapply:run': 'candidatar no LinkedIn', 'indeedapply:run': 'candidatar no Indeed', 'gupyapply:run': 'candidatar na Gupy', 'liskills:read': 'ler as competências do LinkedIn', 'catho:read': 'ler o perfil da Catho' }[msg?.type] || `executar “${msg?.type || 'pedido desconhecido'}”`
  return { ok: false, error: `a página da vaga não respondeu ao pedido de ${action} depois de ${tries} tentativas — recarregue a página e tente de novo`, code: 'pagina-sem-resposta' }
}

async function skillsBase() {
  const snap = (await get('snapshots', {})).linkedin
  return `https://www.linkedin.com/in/${snap?.slug || 'me'}/details/skills/`
}

async function readSkills() {
  const tab = await chrome.tabs.create({ url: await skillsBase(), active: false })
  try {
    await waitTabComplete(tab.id); await sleep(2500)
    const r = await sendToTab(tab.id, { type: 'liskills:read' })
    if (r?.skills) {
      const snapshots = await get('snapshots', {})
      snapshots.linkedin = { ...(snapshots.linkedin || {}), skillsList: r.skills, skillsReadAt: new Date().toISOString() }
      await set({ snapshots })
    }
    return r
  } finally { try { await chrome.tabs.remove(tab.id) } catch { /* */ } }
}

// plan: { remove: [{name, editUrl}], add: [{name, roles?}] } — só o que o usuário aprovou.
async function applySkills(plan) {
  const ops = [...(plan.remove || []).map((s) => ({ kind: 'remove', ...s })), ...(plan.add || []).map((s) => ({ kind: 'add', ...s }))]
  const job = { running: true, total: ops.length, done: 0, current: '', results: [], startedAt: new Date().toISOString() }
  await set({ skillsJob: job })
  const tab = await chrome.tabs.create({ url: await skillsBase(), active: false })
  try {
    await waitTabComplete(tab.id); await sleep(2000)
    const base = await skillsBase()
    for (const op of ops) {
      job.current = `${op.kind === 'remove' ? 'Removendo' : 'Adicionando'} “${op.name}”`
      await set({ skillsJob: { ...job } })
      let r
      if (op.kind === 'remove') {
        if (!/\/details\/skills\/edit\/forms\/\d+/.test(op.editUrl || '')) r = { ok: false, error: 'link de edição inválido' }
        else { await goto(tab.id, op.editUrl); r = await sendToTab(tab.id, { type: 'liskills:delete', name: op.name }) }
      } else {
        await goto(tab.id, `${base}edit/forms/new/`)
        r = await sendToTab(tab.id, { type: 'liskills:add', name: op.name, roles: op.roles || [] })
      }
      job.done += 1
      job.results.push({ kind: op.kind, name: op.name, ok: !!r?.ok, error: r?.error || '', picked: r?.picked || '' })
      await set({ skillsJob: { ...job } })
      await sleep(2500 + Math.random() * 1500) // ritmo humano, sem rajada
    }
  } finally {
    try { await chrome.tabs.remove(tab.id) } catch { /* */ }
    job.running = false; job.current = ''; job.finishedAt = new Date().toISOString()
    await set({ skillsJob: { ...job } })
  }
  await readSkills() // atualiza a lista depois das mudanças
  return job
}

// Empresa na lista de exclusão (manual + onde já trabalhou), enviada pelo app no perfil.
const normCo = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\b(s\.?\s?a\.?|ltda\.?|eireli|me|servi[cç]os em tecnologia)\b/g, ' ').replace(/[^a-z0-9& ]/g, ' ').replace(/\s+/g, ' ').trim()
async function excludedCompany(company) {
  const list = (await get('profile', null))?.excluded || []
  const c = normCo(company)
  if (!c) return ''
  return list.find((x) => { const n = normCo(x); return n.length >= 3 && ` ${c} `.includes(` ${n} `) }) || ''
}

// ---- Catho: ler e ajustar o currículo pelos formulários do próprio site ----
const CATHO_CV = 'https://www.catho.com.br/curriculo/'
const cathoUrlOk = (u) => /^https:\/\/www\.catho\.com\.br\/curriculo\/\d+(\/[a-z-]+(\/\d+){0,2})?\/?$/.test(u || '')

async function cathoOpen() {
  const tab = await chrome.tabs.create({ url: CATHO_CV, active: false })
  await waitTabComplete(tab.id); await sleep(3000)
  return tab
}

async function cathoRead(tabArg) {
  const tab = tabArg || await cathoOpen()
  try {
    let r = await sendToTab(tab.id, { type: 'catho:read' })
    if (r && !r.id) { // /curriculo/ pode ser uma lista: abre o primeiro currículo
      const t = await chrome.tabs.get(tab.id)
      if (!/\/curriculo\/\d+/.test(t.url)) return { ok: false, error: 'faça login na Catho', url: t.url }
    }
    if (r?.id) {
      const snapshots = await get('snapshots', {})
      snapshots.catho = { ...(snapshots.catho || {}), resume: r, resumeReadAt: new Date().toISOString() }
      await set({ snapshots })
    }
    return r
  } finally { if (!tabArg) try { await chrome.tabs.remove(tab.id) } catch { /* */ } }
}

// steps: [{label, url, msg:{type, data}}] — montados no app a partir do currículo base.
async function cathoApply(steps) {
  const job = { running: true, total: steps.length, done: 0, current: '', results: [], startedAt: new Date().toISOString() }
  await set({ cathoJob: job })
  const tab = await cathoOpen()
  try {
    for (const st of steps) {
      job.current = st.label
      await set({ cathoJob: { ...job } })
      let r
      if (!cathoUrlOk(st.url) || !/^catho:(goal|exp|delete|form)$/.test(st.msg?.type || '')) r = { ok: false, error: 'passo inválido' }
      else { await chrome.tabs.update(tab.id, { url: st.url }); await waitTabComplete(tab.id); await sleep(2500); r = await sendToTab(tab.id, st.msg) }
      job.done += 1
      job.results.push({ label: st.label, ok: !!r?.ok, error: r?.error || '' })
      await set({ cathoJob: { ...job } })
      await sleep(2000 + Math.random() * 1500)
    }
    await chrome.tabs.update(tab.id, { url: CATHO_CV }); await waitTabComplete(tab.id); await sleep(2500)
    job.after = await cathoRead(tab)
  } finally {
    try { await chrome.tabs.remove(tab.id) } catch { /* */ }
    job.running = false; job.current = ''; job.finishedAt = new Date().toISOString()
    await set({ cathoJob: { ...job } })
  }
  return job
}

// ---- Perfil completo para comparar com o currículo base (só leitura) ----
const LI_SECTIONS = ['experience', 'education', 'certifications', 'courses', 'languages']
async function profileFull(platform) {
  if (platform === 'linkedin') {
    const snap = (await get('snapshots', {})).linkedin
    const slug = snap?.slug || 'me'
    const tab = await chrome.tabs.create({ url: `https://www.linkedin.com/in/${slug}/details/experience/`, active: false })
    const sections = {}
    try {
      await waitTabComplete(tab.id); await sleep(2500)
      for (const sec of LI_SECTIONS) {
        if (sec !== 'experience') { await goto(tab.id, `https://www.linkedin.com/in/${slug}/details/${sec}/`) }
        const r = await sendToTab(tab.id, { type: 'lidetails:read' })
        sections[sec] = r?.ok ? r.text : ''
        await sleep(1200 + Math.random() * 800)
      }
    } finally { try { await chrome.tabs.remove(tab.id) } catch { /* */ } }
    return { platform, sections, at: new Date().toISOString() }
  }
  if (platform === 'catho') {
    const r = await cathoRead()
    if (!r?.id) return { platform, error: r?.error || 'não consegui ler a Catho' }
    return { platform, sections: {
      experience: r.experiences.map((e) => `${e.role} – ${e.company}`).join('\n'),
      education: r.educations.map((e) => `${e.course} – ${e.school}`).join('\n'),
      languages: r.languages.map((l) => l.label).join('\n'),
      summary: r.summary, additional: r.additional,
    }, at: new Date().toISOString() }
  }
  return { platform, error: 'leitura completa ainda não disponível para esta plataforma' }
}

// ---- Candidatura automática (fila). Hoje: Catho ("Quero me candidatar" da própria vaga). ----
// item: { id, platform, url, title, company, modes? }  — modes = modalidades da vaga, se conhecidas.
const APPLY_URL = { catho: /^https:\/\/www\.catho\.com\.br\/vagas\/[^/]+\/\d+\/?$/, linkedin: /^https:\/\/www\.linkedin\.com\/jobs\/view\/\d+\/?$/, indeed: /^https:\/\/[a-z]{2,3}\.indeed\.com\/viewjob\?jk=[a-z0-9]+$/i, gupy: /^https:\/\/[a-z0-9-]+\.gupy\.io\/job\// }
const APPLY_MSG = { catho: 'cathoapply:run', linkedin: 'liapply:run', indeed: 'indeedapply:run', gupy: 'gupyapply:run' }
// ---- Fila de candidaturas: roda até o fim; pode pausar, continuar e parar ----
// Controle em chrome.storage: applyCtl = 'run' | 'pause' | 'stop'. Itens restantes ficam em
// applyJob.pending, então a fila continua mesmo se o Chrome reiniciar o service worker.
async function waitCtl(job) {
  for (;;) {
    const ctl = await get('applyCtl', 'run')
    if (ctl === 'stop') return 'stop'
    if (ctl !== 'pause') { if (job.paused) { job.paused = false; await set({ applyJob: { ...job } }) } return 'run' }
    if (!job.paused) { job.paused = true; job.current = ''; await set({ applyJob: { ...job } }) }
    await sleep(1500)
  }
}

// Pede ao app (aba do Me Recruta, logada) para responder perguntas com a IA.
const APP_URLS = ['https://me-recruta.pages.dev/*', 'http://localhost/*', 'http://127.0.0.1/*']
let appTabCreated = null
async function askApp(kind, payload) {
  let [tab] = await chrome.tabs.query({ url: APP_URLS })
  if (!tab) {
    tab = await chrome.tabs.create({ url: 'https://me-recruta.pages.dev/', active: false })
    appTabCreated = tab.id
    await waitTabComplete(tab.id); await sleep(6000) // o app carrega a sessão e o currículo
  }
  for (let i = 0; i < 4; i++) {
    try { const r = await chrome.tabs.sendMessage(tab.id, { type: 'app:ask', kind, payload }); if (r && !/não está pronto/.test(r.error || '')) return r } catch { /* ponte ainda carregando */ }
    await sleep(3000)
  }
  return { error: 'o app do Me Recruta não respondeu (está logado?)' }
}
async function closeAppTab() { if (appTabCreated) { try { await chrome.tabs.remove(appTabCreated) } catch { /* */ } appTabCreated = null } }

// ---- Fila do servidor (Fase 3): a extensão consome a mesma fila do app ----
// O token do Supabase NUNCA vem para a extensão: quem chama a API é o app
// (aba logada), pelo canal app:ask — aqui só pedimos e recebemos o resultado.
// Sem servidor (tabelas não aplicadas, app fechado sem login, sem rede),
// cada função devolve null e o fluxo cai no comportamento local de antes.
async function askServer(kind, payload) {
  try {
    const r = await askApp(kind, payload)
    return r?.ok ? r : null
  } catch { return null }
}
async function fetchServerQueue(status) {
  const r = await askServer('serverQueue', { status: status || undefined })
  if (!r || !Array.isArray(r.items)) return null
  return r.items.map((row) => ServerQueue.mapServerItem(row)).filter(Boolean)
}
async function fetchServerSentCount() {
  const items = await fetchServerQueue('enviada')
  return items === null ? null : items.length
}
async function fetchServerUsage() {
  const r = await askServer('serverUsage', {})
  return r && typeof r.used === 'object' ? { used: r.used, limits: r.limits || {} } : null
}
async function confirmOnServer(item, c) {
  if (!item?.queueId) return false
  const r = await askServer('serverConfirm', { jobId: item.queueId, outcome: c.outcome, note: c.note, extra: { mode: 'extension', failure_code: c.failure_code, failure_message: c.failure_message } })
  return !!r?.ok
}

async function runItem(it, profile, accepted) {
  let r, head = ''
  const excluded = await excludedCompany(`${it.company || ''}`)
  if (!APPLY_URL[it.platform]?.test(it.url || '')) r = { ok: false, skipped: true, error: 'plataforma ainda sem candidatura automática' }
  else if (excluded) r = { ok: false, skipped: true, error: `não candidatar: ${excluded}` }
  else if (accepted.length && accepted.length < 3 && Array.isArray(it.modes) && it.modes.length && !it.modes.some((m) => accepted.includes(m))) r = { ok: false, skipped: true, error: 'modalidade não aceita' }
  else {
    const tab = await chrome.tabs.create({ url: it.url, active: false })
    try {
  await waitTabComplete(tab.id); await sleep(2500)
  // Confere a empresa/modalidade pelo texto da página antes de clicar.
  ;[{ result: head = '' } = {}] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => `${document.querySelector('h1')?.innerText || ''}\n${(document.querySelector('main') || document.body).innerText.slice(0, 5000)}` }).catch(() => [{}])
  const ex2 = head ? await excludedCompany(head.split('\n').slice(0, 12).join(' ')) : ''
  const pageModes = head ? pageWorkModes(head.slice(0, 900)) : []
  if (ex2) r = { ok: false, skipped: true, error: `não candidatar: ${ex2}` }
  else if (accepted.length && accepted.length < 3 && pageModes.length && !pageModes.some((m) => accepted.includes(m))) r = { ok: false, skipped: true, error: `modalidade não aceita (${pageModes.join('/')} na página da vaga)` }
  else if (head && (profile?.jobRegion || 'brasil') !== 'ambos' && isInternational(head) !== ((profile?.jobRegion || 'brasil') === 'exterior')) r = { ok: false, skipped: true, error: (profile?.jobRegion || 'brasil') === 'exterior' ? 'vaga no Brasil (você escolheu só exterior)' : 'vaga no exterior (você escolheu só vagas no Brasil)' }
  else if (it.platform === 'indeed') {
    // Indeed: o formulário fica em smartapply.indeed.com; vaga sem esse botão = candidatura no site da empresa.
    const [{ result: href } = {}] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => document.querySelector('[data-testid=viewjob-indeed-apply]')?.href || '' }).catch(() => [{}])
    if (!/^https:\/\/smartapply\.indeed\.com\//.test(href || '')) r = { ok: false, skipped: true, error: 'vaga sem candidatura pelo Indeed (candidatura no site da empresa)' }
    else {
      await chrome.tabs.update(tab.id, { url: href }); await waitTabComplete(tab.id); await sleep(3000)
      const cv = (await get('cvByUrl', {}))[cvKey(it.url)] || profile?.resumeFile || null
      r = await sendToTab(tab.id, { type: 'indeedapply:run', answers: { byId: it.answers || {}, bank: profile?.answerBank || {} }, cv }, 8)
    }
  } else {
    const cv = (await get('cvByUrl', {}))[cvKey(it.url)] || profile?.resumeFile || null
    r = await sendToTab(tab.id, { type: APPLY_MSG[it.platform], answers: { byId: it.answers || {}, bank: profile?.answerBank || {} }, cv }, 8)
  }
    } finally { try { await chrome.tabs.remove(tab.id) } catch { /* */ } }
  }
  if (r && head) r.jobText = head.slice(0, 3000)
  return r
}

let loopAlive = false // some quando o Chrome reinicia o service worker
async function applyJobs(items, { maxOk = Infinity, source = 'manual', resume = null } = {}) {
  loopAlive = true
  const job = resume || { running: true, total: items.length, done: 0, current: '', results: [], source, startedAt: new Date().toISOString() }
  job.running = true; job.paused = false; job.pending = items; job.maxOk = maxOk
  if (!resume) await set({ applyCtl: 'run' })
  await set({ applyJob: { ...job } })
  const profile = await get('profile', null)
  let okCount = job.okCount || 0
  const accepted = profile?.workModes || []
  try {
    for (let k = 0; k < items.length; k++) {
      if ((await waitCtl(job)) === 'stop') { job.stopped = true; break }
      const it = items[k]
      job.current = `${it.title}${it.company ? ` — ${it.company}` : ''}`
      job.pending = items.slice(k)
      await set({ applyJob: { ...job } })
      // Uma exceção num item não pode travar a fila inteira
      // (fix-fila-travada-enviando): o item vira não-enviada com o motivo e o
      // loop continua com os demais — antes, a exceção escapava o `for` e o
      // `finally` zerava `pending`, deixando os itens sem resultado e sem
      // o que retomar.
      let r = null
      let autoAnswers = []
      try {
        r = await runItem(it, profile, accepted)
        // Questionário: a IA responde (regras fixas + currículo) e a candidatura é refeita sozinha.
        if (r?.needs === 'questionario' && r.questions?.length && !r.unknownFormat) {
          job.current = `${it.title} — respondendo o questionário com a IA`
          await set({ applyJob: { ...job } })
          const qs = r.questions.filter((q) => !(it.answers || {})[q.id])
          const res = qs.length ? await askApp('answers', { job: `${it.title} ${it.company || ''}\n${r.jobText || it.jobText || ''}`, questions: qs }) : { respostas: [] }
          autoAnswers = res?.respostas || []
          const byId = { ...(it.answers || {}) }
          for (const a of autoAnswers) if (a.resposta) byId[a.id] = a.resposta
          const still = r.questions.filter((q) => !byId[q.id])
          if (res?.error) r = { ...r, error: `não consegui gerar as respostas: ${res.error}` }
          else if (still.length) r = { ...r, error: `sem resposta verdadeira para: ${still.map((q) => `“${q.label}” (${(autoAnswers.find((a) => a.id === q.id) || {}).motivo || 'sem resposta'})`).join('; ')}` }
          else {
            await sleep(2000)
            r = await runItem({ ...it, answers: byId }, profile, accepted)
            if (r?.needs === 'questionario') r = { ...r, error: 'o formulário pediu mais perguntas depois das respostas' }
          }
        }
      } catch (e) {
        r = { ok: false, error: `erro ao enviar esta vaga: ${String(e?.message || e || 'erro desconhecido')}` }
        autoAnswers = []
      }
      job.done += 1
      // Fase 3: confirma no servidor (mesma fila do app) — sem registro
      // duplicado: o servidor só muda o status do item que já existe.
      // Sem queueId (vaga só local, ex.: Mercado) ou sem servidor, o
      // registro continua só no navegador, como antes.
      if (it.queueId) {
        try { r.serverConfirmed = await confirmOnServer(it, ServerQueue.confirmFor(r)) } catch { r.serverConfirmed = false }
      }
      job.results.push({ id: it.id, platform: it.platform, url: it.url, title: it.title, company: it.company, ok: !!r?.ok, already: !!r?.already, skipped: !!r?.skipped, needs: r?.needs || '', questions: r?.questions || [], missing: r?.missing || [], unknownFormat: !!r?.unknownFormat, answered: !!r?.answered, confirmedMode: 'extension', serverConfirmed: !!r?.serverConfirmed, autoAnswers: autoAnswers.map((a) => ({ label: a.label, resposta: a.resposta, motivo: a.motivo })), error: r?.error || '', evidence: r?.evidence || '', at: new Date().toISOString() })
      job.pending = items.slice(k + 1)
      if (r?.ok && !r.already) { okCount++; job.okCount = okCount; try { await bumpLog(it.platform) } catch { /* o log não pode travar a fila */ } }
      await set({ applyJob: { ...job } })
      if (r?.ok) {
        const jobs = await get('jobs', [])
        const i = jobs.findIndex((j) => j.url === it.url)
        const entry = { platform: it.platform, title: it.title, url: it.url, company: it.company, appliedAt: new Date().toISOString(), savedAt: new Date().toISOString() }
        if (i >= 0) jobs[i] = { ...jobs[i], ...entry }; else jobs.unshift(entry)
        await set({ jobs: jobs.slice(0, 500) })
      }
      if (okCount >= maxOk) break
      if (k < items.length - 1) await sleep(4000 + Math.random() * 3000) // ritmo humano
    }
  } finally {
    job.running = false; job.paused = false; job.current = ''; job.finishedAt = new Date().toISOString()
    // Não zerar `pending` (fix-fila-travada-enviando): ele já reflete o que
    // não foi processado — items.slice(k) no início de cada volta,
    // items.slice(k + 1) depois de cada item, [] quando a fila terminou.
    // Zerar aqui escondia os itens sem resultado e o `resumeQueue` não tinha
    // o que retomar.
    await set({ applyJob: { ...job }, applyCtl: 'run' })
    await closeAppTab()
    loopAlive = false
  }
  return job
}

// Fila interrompida (service worker reiniciado no meio): continua de onde parou.
async function resumeQueue() {
  const job = await get('applyJob', null)
  if (!job?.running || !job.pending?.length || loopAlive) return
  if (resumeQueue.busy) return
  resumeQueue.busy = true
  try { await applyJobs(job.pending, { maxOk: job.maxOk ?? Infinity, source: job.source, resume: job }) } finally { resumeQueue.busy = false }
}

// ---- Auditoria de perfil: lê o texto do perfil em cada plataforma (somente leitura) ----
const AUDIT_URLS = {
  linkedin: 'https://www.linkedin.com/in/me/',
  indeed: 'https://profile.indeed.com/',
  gupy: 'https://portal.gupy.io/candidate/curriculum',
  solides: 'https://perfil.vagas.solides.com.br/',
}
const LOGIN_HINT = /\b(Entrar|Fazer login|Sign in|Cadastrar CV|Cadastre-se)\b/

async function readPageText(url, waitMs = 5000) {
  const tab = await chrome.tabs.create({ url, active: false })
  try {
    await waitTabComplete(tab.id); await sleep(waitMs)
    const [{ result } = {}] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: async () => {
      // Rola até o fim para carregar seções preguiçosas.
      for (let i = 0; i < 6; i++) { window.scrollTo(0, document.body.scrollHeight); await new Promise((r) => setTimeout(r, 600)) }
      for (const b of [...document.querySelectorAll('button')].filter((x) => /^(exibir todas|exibir todos|ver mais|mostrar mais)/i.test((x.innerText || '').trim()))) { b.click(); await new Promise((r) => setTimeout(r, 700)) }
      const root = document.querySelector('main') || document.body
      let text = root.innerText
      // Interruptores (ex.: "disponível para início imediato"): o texto aparece ligado ou não,
      // então troca pelo estado real para a análise não confundir.
      for (const sw of root.querySelectorAll('[role=switch], input[type=checkbox]')) {
        const on = sw.getAttribute('aria-checked') === 'true' || sw.checked === true
        const label = (sw.getAttribute('aria-label') || sw.labels?.[0]?.innerText || '').trim()
        if (label.length > 4 && text.includes(label)) text = text.split(label).join(on ? `[opção LIGADA] ${label}` : '[opção desligada]')
      }
      return { url: location.href, text: text.slice(0, 16000), hasPassword: !!document.querySelector('input[type=password]') }
    } }).catch(() => [{}])
    return result || { url, text: '' }
  } finally { try { await chrome.tabs.remove(tab.id) } catch { /* */ } }
}

async function profileText(platform) {
  const site = ER_SITES[platform]
  if (!site) return { platform, error: 'plataforma desconhecida' }
  const at = new Date().toISOString()
  if (platform === 'catho') {
    const r = await cathoRead()
    if (!r?.id) return { platform, needsLogin: /login/i.test(r?.error || ''), error: r?.error || 'não consegui ler a Catho' }
    const text = [
      `Objetivo profissional: ${r.goal || '—'}`,
      r.salary ? `Pretensão salarial: ${r.salary}` : '',
      `Resumo: ${r.summary || '—'}`,
      'Experiências:', ...(r.experiences || []).map((e) => `- ${e.role} – ${e.company}${e.period ? ` (${e.period})` : ''}${e.description ? `: ${e.description}` : ''}`),
      'Formação:', ...(r.educations || []).map((e) => `- ${e.course} – ${e.school}${e.period ? ` (${e.period})` : ''}`),
      'Idiomas:', ...(r.languages || []).map((l) => `- ${l.label}`),
      r.additional ? `Informações adicionais: ${r.additional}` : '',
    ].filter(Boolean).join('\n')
    return { platform, text, at }
  }
  const page = await readPageText(AUDIT_URLS[platform])
  const onLogin = site.loginPath?.test(new URL(page.url || AUDIT_URLS[platform]).pathname) || /auth\./.test(page.url || '') || page.hasPassword
  const loggedOutText = (site.signedOutText || []).some((t) => (page.text || '').includes(t)) && !(site.signedInText || []).some((t) => (page.text || '').includes(t))
  if (onLogin || (!page.text?.trim()) || (platform === 'gupy' && LOGIN_HINT.test(page.text.slice(0, 400)) && /Cadastrar CV/.test(page.text)) || loggedOutText)
    return { platform, needsLogin: true, error: `entre na sua conta ${site.name} no navegador para eu ler o perfil` }
  let text = page.text
  if (platform === 'indeed') {
    // Preferências (cargo, salário, modalidade, disponibilidade) ficam em outra aba do perfil.
    const pref = await readPageText('https://profile.indeed.com/preferences', 4000)
    if (pref.text) text = `${text}\n\n## Preferências do Indeed\n${pref.text.slice(pref.text.indexOf('Preferências'))}`
  }
  if (platform === 'linkedin') {
    const full = await profileFull('linkedin')
    const sec = full?.sections || {}
    text = `${text.slice(0, 5000)}\n\n${Object.entries(sec).map(([k, v]) => `## ${k}\n${String(v || '').slice(0, 3000)}`).join('\n\n')}`
  }
  return { platform, text: text.slice(0, 18000), url: page.url, at }
}

// Ajustes aprovados no perfil do Indeed: [{action:'titles'|'remote'|'salary', data}]
async function indeedProfileApply(steps) {
  const tab = await chrome.tabs.create({ url: 'https://profile.indeed.com/preferences', active: false })
  const results = []
  try {
    await waitTabComplete(tab.id); await sleep(4000)
    for (const st of (steps || []).slice(0, 5)) {
      if (!['titles', 'remote', 'salary'].includes(st?.action)) { results.push({ action: st?.action, ok: false, error: 'passo inválido' }); continue }
      const r = await sendToTab(tab.id, { type: 'indeedprofile:run', action: st.action, data: st.data }, 6)
      results.push({ action: st.action, ...(r || { ok: false, error: `o Indeed não respondeu ao ajuste “${st.action}” — recarregue a página de preferências e tente de novo` }) })
      await goto(tab.id, 'https://profile.indeed.com/preferences')
    }
  } finally { try { await chrome.tabs.remove(tab.id) } catch { /* */ } }
  return { ok: results.every((r) => r.ok), results }
}

// Vaga no exterior? Pelo topo da página: país/cidade fora do Brasil, moeda estrangeira ou texto em inglês.
const BR_PLACE = /\b(Brasil|Brazil)\b|,\s*(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b|S[ãa]o Paulo|Rio de Janeiro|Belo Horizonte|Curitiba|Porto Alegre|Florian[óo]polis|Recife|Salvador|Bras[íi]lia|Campinas|Goi[âa]nia|Fortaleza/
const FOREIGN = /\b(United States|Estados Unidos|EUA|USA|Canad[aá]|Portugal|Espanha|Spain|Germany|Alemanha|United Kingdom|Reino Unido|UK|Mexico|M[ée]xico|Argentina|Chile|Col[oô]mbia|Peru|Uruguai|Uruguay|Europe|Europa|EMEA|LATAM|Worldwide|Global|Ireland|Irlanda|Netherlands|Holanda|France|Fran[çc]a|India|Índia|Israel|Australia)\b|US\$|USD|€|EUR\b|£/
function isInternational(text) {
  const t = String(text || '').slice(0, 2500)
  const top = t.slice(0, 700)
  if (FOREIGN.test(top) && !BR_PLACE.test(top)) return true
  if (/US\$|USD|€|EUR\b|£/.test(t)) return true // paga em moeda estrangeira = empresa de fora
  const en = (t.match(/\b(the|and|you|with|our|will|experience|team|we are)\b/gi) || []).length
  const pt = (t.match(/\b(de|que|com|para|você|vaga|experiência|equipe|nós)\b/gi) || []).length
  return en > 12 && en > pt * 1.5 // descrição em inglês = empresa de fora, mesmo contratando no Brasil
}

// Ajustes aprovados no currículo da Sólides. Passos do editor (aba experiencias) e da aba habilidades,
// cada grupo termina em "Salvar currículo".
const SOLIDES_ACTIONS = ['about', 'addExperience', 'editExperience', 'deleteExperience', 'addEducation', 'editEducationYear', 'addCourse', 'removeLanguage']
async function solidesApply(steps) {
  const valid = (steps || []).filter((s) => SOLIDES_ACTIONS.includes(s?.action)).slice(0, 60)
  const groups = [['experiencias', valid.filter((s) => s.action !== 'removeLanguage')], ['habilidades', valid.filter((s) => s.action === 'removeLanguage')]]
  const tab = await chrome.tabs.create({ url: 'https://perfil.vagas.solides.com.br/curriculo?aba=experiencias', active: false })
  const results = []
  try {
    for (const [aba, list] of groups) {
      if (!list.length) continue
      await goto(tab.id, `https://perfil.vagas.solides.com.br/curriculo?aba=${aba}`); await sleep(3000)
      const t = await chrome.tabs.get(tab.id)
      if (!/perfil\.vagas\.solides\.com\.br\/curriculo/.test(t.url || '')) return { ok: false, needsLogin: true, error: 'entre na sua conta Sólides no navegador', results }
      for (const st of list) {
        const r = await sendToTab(tab.id, { type: 'solidescv:run', action: st.action, data: st.data }, 6)
        results.push({ id: st.id, action: st.action, ...(r || { ok: false, error: `a Sólides não respondeu à ação “${st.action}” — recarregue a página do currículo e tente de novo` }) })
      }
      const sv = await sendToTab(tab.id, { type: 'solidescv:run', action: 'savePage' }, 6)
      results.push({ id: `save-${aba}`, action: 'savePage', ...(sv || { ok: false }) })
      await sleep(1500)
    }
  } finally { try { await chrome.tabs.remove(tab.id) } catch { /* */ } }
  return { ok: results.every((r) => r.ok), results }
}

// Modalidade declarada no topo da página da vaga (o filtro de busca dos sites nem sempre acerta).
function pageWorkModes(text) {
  const t = String(text || '')
  const out = []
  if (/\b(remoto|remote|home ?office|trabalho remoto)\b/i.test(t)) out.push('remoto')
  if (/\b(h[íi]brido|hybrid)\b/i.test(t)) out.push('hibrido')
  if (/\b(presencial|on-?site|no local)\b/i.test(t)) out.push('presencial')
  return out
}

// ---- Currículo por vaga: o app gera o PDF e a extensão guarda para anexar na página daquela vaga ----
const cvKey = (u) => String(u || '').split('#')[0].split('?')[0].replace(/\/$/, '')
async function setJobCv(url, file) {
  const map = await get('cvByUrl', {})
  map[cvKey(url)] = { ...file, at: Date.now() }
  const keep = Object.entries(map).sort((a, b) => b[1].at - a[1].at).slice(0, 15) // só os 15 mais recentes
  await set({ cvByUrl: Object.fromEntries(keep) })
  return true
}
// Texto da vaga (para adaptar o currículo). Sem DOMParser no service worker: limpa o HTML com regex.
async function jobText(url) {
  if (!/^https:\/\/(www\.catho\.com\.br\/vagas|[a-z0-9-]+\.gupy\.io\/job)/.test(url || '')) return { error: 'plataforma sem leitura de vaga' }
  const html = await (await fetch(url, { credentials: 'omit' })).text()
  const text = decodeEntities(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' '))
  const i = text.search(/Sobre a vaga|Descri[cç][aã]o da vaga|Responsabilidades/i)
  const j = text.search(/Denunciar esta vaga|Vagas similares/i)
  return { text: text.slice(i >= 0 ? i : 0, j > i ? j : undefined).slice(0, 8000) }
}

// ---- Envio diário agendado (com o Chrome aberto). Limite por plataforma conta envios manuais e agendados. ----
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
async function bumpLog(platform) {
  const log = await get('applyLog', {})
  const t = today()
  log[t] = { ...(log[t] || {}), [platform]: ((log[t] || {})[platform] || 0) + 1 }
  for (const k of Object.keys(log)) if (k < t.slice(0, 8) + '01' && Object.keys(log).length > 40) delete log[k]
  await set({ applyLog: log })
}
const STOPW = new Set(['de', 'da', 'do', 'das', 'dos', 'em', 'e', 'para', 'a', 'o', 'com', 'pessoa'])
const GENERICW = new Set(['analist', 'desenvolviment', 'especialist', 'consultor', 'senior', 'pleno', 'junior', 'sistem', 'engineer', 'developer'])
const stemsOf = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(full|front|back)[\s-]+(stack|end)\b/g, '$1$2').replace(/\binteligencia artificial\b/g, 'ia').replace(/\bai\b/g, 'ia')
  .replace(/[^a-z0-9#+]+/g, ' ').split(' ').filter((w) => w && !STOPW.has(w)).map((w) => (w.length > 4 ? w.replace(/(as|os|a|o|es|s)$/, '') : w))
const titleFits = (title, role) => { const t = stemsOf(title); const r = stemsOf(role); const core = r.filter((w) => !GENERICW.has(w)); const need = core.length ? core : r; return need.every((w) => t.some((x) => x.startsWith(w))) }

async function findCathoJobs(roles, modes, limit) {
  const all = !modes?.length || modes.length >= 3
  const wm = all ? [''] : modes.map((m) => CATHO_MODE[m]).filter(Boolean)
  const applied = new Set((await get('jobs', [])).filter((j) => j.appliedAt).map((j) => cvKey(j.url)))
  const found = new Map()
  for (const role of roles) {
    for (const w of wm) {
      const url = `https://www.catho.com.br/vagas/?q=${encodeURIComponent(role)}${w ? `&work_model=${w}` : ''}`
      const html = await (await fetch(url, { credentials: 'omit' })).text()
      for (const m of html.matchAll(/<h2[^>]*>\s*<a[^>]*href="([^"]*\/vagas\/[^"/]+\/\d+\/?)"[^>]*>([\s\S]*?)<\/a>/g)) {
        const href = new URL(m[1], 'https://www.catho.com.br').href
        const title = cleanText(m[2].replace(/<[^>]+>/g, ''))
        if (found.has(cvKey(href)) || applied.has(cvKey(href)) || !titleFits(title, role)) continue
        found.set(cvKey(href), { id: href, platform: 'catho', url: href, title, company: '', modes: all ? [] : modes, role, foundAt: new Date().toISOString() })
      }
      await sleep(800)
      if (found.size >= limit) return [...found.values()]
    }
  }
  return [...found.values()]
}

// Formato novo { enabled, hour, platforms: { catho: { on, limit } } } e antigo { enabled, catho, hour }.
function autoCfgBg(a) {
  const d = { catho: { on: true, limit: 10 }, linkedin: { on: true, limit: 5 }, indeed: { on: true, limit: 5 }, gupy: { on: true, limit: 5 } }
  if (!a) return { enabled: false, hour: 9, platforms: d }
  const platforms = { ...d, ...(a.platforms || {}) }
  if (!a.platforms && a.catho != null) platforms.catho = { on: true, limit: Number(a.catho) || 0 }
  return { enabled: a.enabled !== false, hour: a.hour ?? 9, platforms }
}

const LI_WT = { remoto: '2', hibrido: '3', presencial: '1' }
async function findLinkedinJobs(roles, modes, limit) {
  const wt = !modes?.length || modes.length >= 3 ? '' : `&f_WT=${modes.map((m) => LI_WT[m]).filter(Boolean).join('%2C')}`
  const applied = new Set((await get('jobs', [])).filter((j) => j.appliedAt).map((j) => cvKey(j.url)))
  const found = new Map()
  for (const role of roles) {
    const url = `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=${encodeURIComponent(role)}&location=Brasil&f_AL=true${wt}&start=0`
    const html = await (await fetch(url, { credentials: 'omit' })).text()
    for (const m of html.matchAll(/data-entity-urn="urn:li:jobPosting:(\d+)"[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>[\s\S]*?<h4[^>]*>([\s\S]*?)<\/h4>/g)) {
      const href = `https://www.linkedin.com/jobs/view/${m[1]}/`
      const clean = (x) => cleanText(String(x || '').replace(/<[^>]+>/g, ''))
      const title = clean(m[2]), company = clean(m[3])
      if (found.has(cvKey(href)) || applied.has(cvKey(href)) || !titleFits(title, role)) continue
      found.set(cvKey(href), { id: href, platform: 'linkedin', url: href, title, company, modes: !modes?.length || modes.length >= 3 ? [] : modes, role, foundAt: new Date().toISOString() })
    }
    await sleep(1200)
    if (found.size >= limit) break
  }
  return [...found.values()]
}
// Indeed bloqueia busca direta (403): abre a página de resultados numa aba em segundo plano e lê os cartões.
async function findIndeedJobs(roles, modes, limit) {
  const remoteOnly = modes?.length === 1 && modes[0] === 'remoto'
  const applied = new Set((await get('jobs', [])).filter((j) => j.appliedAt).map((j) => cvKey(j.url)))
  const found = new Map()
  for (const role of roles) {
    const url = `https://br.indeed.com/jobs?q=${encodeURIComponent(role)}${remoteOnly ? '&l=Remoto' : ''}&sc=0kf%3Aattr%28DSQF7%29%3B`
    const tab = await chrome.tabs.create({ url, active: false })
    try {
      await waitTabComplete(tab.id); await sleep(3000)
      const [{ result: cards = [] } = {}] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
        const seen = new Set(); const out = []
        for (const a of document.querySelectorAll('[data-jk]')) {
          const jk = a.getAttribute('data-jk'); if (!jk || seen.has(jk)) continue; seen.add(jk)
          const card = a.closest('li, .job_seen_beacon, td') || a
          out.push({ jk, title: (card.querySelector('h2, [id^=jobTitle]')?.innerText || a.innerText || '').trim(), company: (card.querySelector('[data-testid=company-name]')?.innerText || '').trim(), text: card.innerText.slice(0, 400) })
        }
        return out
      } }).catch(() => [{}])
      for (const c of cards) {
        const href = `https://br.indeed.com/viewjob?jk=${c.jk}`
        if (found.has(href) || applied.has(href) || !titleFits(c.title, role)) continue
        if (remoteOnly && !/home office|remoto|remote/i.test(c.text)) continue
        found.set(href, { id: href, platform: 'indeed', url: href, title: c.title, company: c.company, modes: remoteOnly ? ['remoto'] : [], role, foundAt: new Date().toISOString() })
      }
    } finally { try { await chrome.tabs.remove(tab.id) } catch { /* */ } }
    await sleep(2000)
    if (found.size >= limit) break
  }
  return [...found.values()]
}
// Gupy: reutiliza a mesma API pública do Mercado (portal.gupy.io, sem
// login) — a busca já era feita pela extensão em marketFetch. O finder
// devolve vagas no formato dos demais finders; a candidatura em si exige
// login e roda pelo content script gupy-apply.js (feat-gupy-apply).
async function findGupyJobs(roles, modes, limit) {
  const applied = new Set((await get('jobs', [])).filter((j) => j.appliedAt).map((j) => cvKey(j.url)))
  const found = new Map()
  const all = !modes?.length || modes.length >= 3
  const list = all ? [null] : modes.filter((m) => GUPY_MODE[m])
  for (const role of roles) {
    for (const m of list) {
      const wp = m ? `&workplaceType=${GUPY_MODE[m]}` : ''
      const j = await fetch(`https://portal.gupy.io/api/job-search/jobs?jobName=${encodeURIComponent(role)}&limit=100&offset=0${wp}`, { credentials: 'omit' }).then((x) => x.json())
      for (const x of j?.data || []) {
        if (!x.jobUrl || found.has(cvKey(x.jobUrl)) || applied.has(cvKey(x.jobUrl))) continue
        if (!titleFits(x.name || '', role)) continue
        found.set(cvKey(x.jobUrl), { id: x.jobUrl, platform: 'gupy', url: x.jobUrl, title: x.name, company: x.careerPageName || '', modes: all ? [] : modes, role, foundAt: new Date().toISOString() })
      }
      await sleep(400)
      if (found.size >= limit) return [...found.values()]
    }
  }
  return [...found.values()]
}
const FINDERS = { catho: findCathoJobs, linkedin: findLinkedinJobs, indeed: findIndeedJobs, gupy: findGupyJobs }

async function runDaily(force = false) {
  const profile = await get('profile', null)
  const cfg = autoCfgBg(profile?.autoApply)
  if (!cfg.enabled && !force) return { skipped: 'desligado' }
  const t = today()
  const state = await get('dailyState', {})
  if (!force && (state.lastRun === t || new Date().getHours() < Number(cfg.hour))) return { skipped: 'fora do horário ou já rodou hoje' }
  const cur = await get('applyJob', null)
  if (cur?.running && loopAlive) return { skipped: 'fila manual em andamento' }
  await set({ dailyState: { ...state, lastRun: t, lastAt: new Date().toISOString() } })
  const roles = String(profile?.prefs?.roles || '').split(',').map((r) => r.trim()).filter(Boolean).slice(0, 4)
  if (!roles.length) return { skipped: 'sem vagas de foco nas Configurações' }
  const status = await checkConnections()
  // Fase 3: a fila do servidor é a fonte — uso do dia e candidaturas já
  // enviadas vêm dela; sem servidor (tabelas não aplicadas, app fechado
  // sem login), cai no log local, como antes.
  const serverQueue = await fetchServerQueue()
  const serverUsage = await fetchServerUsage()
  const serverRemaining = ServerQueue.remainingByPlatform(serverUsage, cfg)
  const sentCount = (await fetchServerSentCount()) ?? (profile?.sentCount || 0)
  const needConfirm = ServerQueue.needsFirstConfirm({ confirmFirst: profile?.confirmFirst, sentCount })
  const report = { server: serverQueue !== null ? 'fila do servidor' : 'fila local (servidor indisponível)' }
  const queued = []
  const serverSeen = new Set((serverQueue || []).map((i) => ServerQueue.normKey(i.url)))
  for (const [pid, find] of Object.entries(FINDERS)) {
    const pc = cfg.platforms[pid]
    if (!pc?.on) { report[pid] = 'pausado'; continue }
    if (status?.[pid]?.logged === false) { await notifyConnection({ id: pid, kind: 'saiu' }); report[pid] = 'desconectado'; continue }
    const remaining = serverRemaining?.[pid] ?? (Number(pc.limit || 0) - (((await get('applyLog', {}))[t] || {})[pid] || 0))
    if (remaining <= 0) { report[pid] = 'limite do dia atingido'; continue }
    // Itens da fila do servidor primeiro; a busca só completa o que falta,
    // sem repetir o que já está na fila do servidor.
    const fromServer = ServerQueue.pickRunList(serverQueue || [], { remainingByPlatform: { [pid]: remaining }, limit: remaining }).filter((i) => i.platform === pid)
    let found = []
    try { found = (await find(roles, profile?.workModes, remaining * 3)).filter((i) => !serverSeen.has(ServerQueue.normKey(i.url))) } catch (e) { report[pid] = `busca falhou: ${e?.message || e}`; continue }
    if (needConfirm) { queued.push(...fromServer, ...found.slice(0, Math.max(0, remaining - fromServer.length))); report[pid] = `${fromServer.length + found.length} na fila (aguardando confirmação)`; continue }
    const list = [...fromServer, ...found.slice(0, Math.max(0, remaining - fromServer.length))]
    const job = await applyJobs(list, { maxOk: remaining, source: 'agendado' })
    report[pid] = `${job.results.filter((r) => r.ok && !r.already).length} enviada(s)`
  }
  await set({ autoFound: { at: new Date().toISOString(), items: queued }, dailyState: { ...(await get('dailyState', {})), lastReport: report, server: serverQueue !== null } })
  return report
}
const setupAlarms = () => { chrome.alarms.create('daily-apply', { periodInMinutes: 30 }); chrome.alarms.create('conn-check', { periodInMinutes: 60 }); checkConnections().catch(() => {}) }
chrome.runtime.onInstalled.addListener(setupAlarms)
chrome.runtime.onStartup.addListener(() => { setupAlarms(); setTimeout(() => resumeQueue().catch(() => {}), 20000) })
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'daily-apply') resumeQueue().catch(() => {}).then(() => runDaily()).catch(() => {})
  if (a.name === 'conn-check') checkConnections().catch(() => {})
})

// ---- Manter as conexões: vigia o login de cada plataforma pelo cookie de sessão ----
// Lê só nome e validade do cookie (nunca o valor). De hora em hora e quando o cookie muda.
const LOGIN_URL = { linkedin: 'https://www.linkedin.com/login', catho: 'https://www.catho.com.br/area-candidato/', gupy: 'https://login.gupy.io/candidates/signin', indeed: 'https://secure.indeed.com/auth', solides: 'https://vagas.solides.com.br/' }
async function checkConnections() {
  const status = await get('status', {})
  const changes = []
  for (const [id, site] of Object.entries(ER_SITES)) {
    const ac = site.authCookies
    if (!ac) continue
    const cookies = (await Promise.all(ac.names.map((name) => chrome.cookies.get({ url: ac.url, name }).catch(() => null)))).filter(Boolean)
    const logged = cookies.length > 0
    const exp = cookies.map((c) => c.expirationDate).filter(Boolean)
    const expiresAt = exp.length ? new Date(Math.min(...exp) * 1000).toISOString() : null
    const prev = status[id] || {}
    if (prev.logged === true && !logged) changes.push({ id, kind: 'saiu' })
    if (logged && expiresAt && Date.parse(expiresAt) - Date.now() < 3 * 864e5) changes.push({ id, kind: 'expira', expiresAt })
    await saveStatus(id, { logged, via: 'cookie', cookieExpiresAt: expiresAt, ...(logged ? {} : { account: '' }) })
  }
  for (const c of changes) await notifyConnection(c)
  return get('status', {})
}
const notifiedNow = new Set()
async function notifyConnection({ id, kind, expiresAt }) {
  const key = `${id}:${kind}:${new Date().toDateString()}`
  if (notifiedNow.has(key)) return // checagens simultâneas
  notifiedNow.add(key)
  const sent = await get('connNotified', {})
  if (sent[key]) return // no máximo um aviso por plataforma/tipo/dia
  sent[key] = true
  await set({ connNotified: Object.fromEntries(Object.entries(sent).slice(-50)) })
  const name = ER_SITES[id]?.name || id
  const auto = (await get('profile', null))?.autoApply?.enabled && id === 'catho'
  const message = kind === 'saiu'
    ? `Sua conta no ${name} foi desconectada.${auto ? ' O envio diário fica parado até você entrar de novo.' : ''} Clique para entrar.`
    : `O login no ${name} expira em ${Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 864e5))} dia(s). Entre de novo para não perder a conexão.`
  chrome.notifications.create(`conn:${id}:${Date.now()}`, { type: 'basic', iconUrl: 'icons/icon128.png', title: 'Me Recruta — conexão', message, priority: 1 })
}
chrome.notifications.onClicked.addListener((nid) => {
  const id = nid.split(':')[1]
  if (nid.startsWith('conn:') && LOGIN_URL[id]) chrome.tabs.create({ url: LOGIN_URL[id] })
})
let connTimer = null
chrome.cookies.onChanged.addListener(({ cookie, removed, cause }) => {
  const watched = Object.values(ER_SITES).some((s) => s.authCookies?.names.includes(cookie.name) && cookie.domain.replace(/^\./, '').endsWith(new URL(s.authCookies.url).hostname.replace(/^www\./, '')))
  if (!watched || (removed && cause === 'overwrite')) return
  clearTimeout(connTimer); connTimer = setTimeout(() => checkConnections().catch(() => {}), 3000)
})

// ---- Mercado: vagas abertas por cargo (dados públicos, sob demanda, poucas requisições) ----
const GUPY_MODE = { remoto: 'remote', hibrido: 'hybrid', presencial: 'on-site' }
const CATHO_MODE = { remoto: 'remote', hibrido: 'hybrid', presencial: 'presential' }
// modes: modalidades aceitas; se não forem todas, cada site é consultado já filtrado por modalidade.
async function marketFetch(terms, modes) {
  const all = !Array.isArray(modes) || !modes.length || modes.length >= 3
  const list = all ? [null] : modes.filter((m) => GUPY_MODE[m])
  const out = []
  for (const term of (terms || []).slice(0, 12)) {
    const q = encodeURIComponent(term)
    const r = { term, modes: all ? null : list }
    try {
      const seen = new Map(); let total = 0, more = false
      for (const m of list) {
        const wp = m ? `&workplaceType=${GUPY_MODE[m]}` : ''
        for (let off = 0; off < 300; off += 100) { // até 3 páginas por termo e modalidade
          const j = await fetch(`https://portal.gupy.io/api/job-search/jobs?jobName=${q}&limit=100&offset=${off}${wp}`, { credentials: 'omit' }).then((x) => x.json())
          const page = j?.data || []
          for (const x of page) seen.set(x.jobUrl, x)
          total += page.length
          if (page.length === 100 && off + 100 >= 300) more = true
          if (page.length < 100) break
          await sleep(400)
        }
      }
      r.gupy = {
        total: seen.size, more,
        jobs: [...seen.values()].map((x) => ({ name: x.name, company: x.careerPageName, city: x.city, state: x.state, workplace: x.workplaceType, date: x.publishedDate, url: x.jobUrl, type: x.type })),
      }
    } catch (e) { r.gupy = { error: String(e?.message || e) } }
    try {
      if (all) {
        const h = await fetch(`https://www.catho.com.br/vagas/?q=${q}`, { credentials: 'omit' })
        r.catho = { html: await h.text(), url: `https://www.catho.com.br/vagas/?q=${q}` }
      } else {
        r.cathoByMode = []
        for (const m of list) {
          const url = `https://www.catho.com.br/vagas/?q=${q}&work_model=${CATHO_MODE[m]}`
          r.cathoByMode.push({ mode: m, url, html: await (await fetch(url, { credentials: 'omit' })).text() })
          await sleep(500)
        }
      }
    } catch (e) { r.catho = { error: String(e?.message || e) } }
    out.push(r)
    await sleep(700)
  }
  return out
}

async function checkAll(ids) {
  await set({ checking: true })
  try {
    for (const id of ids || Object.keys(ER_SITES)) await checkOne(id) // um por vez, sem rajada
  } finally {
    await set({ checking: false })
  }
  return get('status', {})
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  ;(async () => {
    switch (msg?.type) {
      case 'status:report': {
        const { id, logged, account, url } = msg
        // Relatórios "inconclusivos" não sobrescrevem um status conhecido.
        const current = (await get('status', {}))[id]
        const data = logged === null && current?.logged != null ? { url } : { logged, account: account || current?.account || '', url, note: '' }
        if (logged === false) data.account = ''
        const st = await saveStatus(id, data)
        const p = sender.tab && pendingChecks.get(sender.tab.id)
        if (p && logged !== null) p.resolve(st)
        return st
      }
      case 'status:get': return get('status', {})
      case 'check:all': return checkAll(msg.ids)
      case 'snapshot:save': {
        const snapshots = await get('snapshots', {})
        snapshots[msg.platform] = msg.data
        await set({ snapshots })
        const p = sender.tab && pendingProfiles.get(sender.tab.id)
        if (p) p(msg.data)
        return true
      }
      case 'snapshot:get': return get('snapshots', {})
      case 'profile:fetch': {
        const st = (await get('status', {}))[msg.platform]
        if (st && st.logged === false) return { error: 'not_logged' }
        return fetchProfile(msg.platform)
      }
      case 'skills:read': return readSkills()
      case 'skills:apply': {
        const cur = await get('skillsJob', null)
        if (cur?.running) return { error: 'já existe um ajuste em andamento' }
        applySkills(msg.plan) // segue em segundo plano; o painel acompanha pelo skillsJob
        return { started: true }
      }
      case 'skillsjob:get': return get('skillsJob', null)
      case 'market:fetch': return marketFetch(msg.terms, msg.modes)
      case 'catho:read': return cathoRead()
      case 'profile:full': return profileFull(msg.platform)
      case 'profile:text': return profileText(msg.platform)
      case 'indeedprofile:apply': return indeedProfileApply(msg.steps)
      case 'solides:apply': return solidesApply(msg.steps)
      case 'catho:apply': {
        const cur = await get('cathoJob', null)
        if (cur?.running) return { ok: false, error: 'já existe um ajuste em andamento' }
        cathoApply(msg.steps || [])
        return { ok: true }
      }
      case 'cathojob:get': return get('cathoJob', null)
      case 'apply:run': {
        const cur = await get('applyJob', null)
        if (cur?.running && loopAlive) return { ok: false, error: 'já existe uma fila em andamento' }
        applyJobs(msg.items || [])
        return { ok: true }
      }
      case 'applyjob:get': { const j = await get('applyJob', null); return j ? { ...j, ctl: await get('applyCtl', 'run') } : null }
      case 'apply:pause': await set({ applyCtl: 'pause' }); return { ok: true }
      case 'apply:resume': await set({ applyCtl: 'run' }); resumeQueue().catch(() => {}); return { ok: true }
      case 'apply:stop': await set({ applyCtl: 'stop' }); return { ok: true }
      case 'daily:status': { const st = await get('dailyState', {}); return { log: await get('applyLog', {}), state: st, found: await get('autoFound', null), server: st.server ?? null } }
      case 'daily:run': runDaily(true); return { ok: true }
      case 'conn:check': return checkConnections()
      case 'autofound:clear': await set({ autoFound: { at: new Date().toISOString(), items: [] } }); return true
      case 'cv:set': return setJobCv(msg.url, msg.file)
      case 'job:text': return jobText(msg.url)
      case 'cv:get': return (await get('cvByUrl', {}))[cvKey(msg.url)] || null
      case 'profile:set': await set({ profile: msg.profile, profileAt: new Date().toISOString() }); return true
      case 'profile:get': return get('profile', null)
      case 'job:save': {
        const jobs = await get('jobs', [])
        const excludedBy = await excludedCompany(msg.job?.company)
        if (!jobs.some((j) => j.url === msg.job.url)) jobs.unshift({ ...msg.job, excludedBy, savedAt: new Date().toISOString() })
        await set({ jobs: jobs.slice(0, 500) })
        return jobs.length
      }
      case 'jobs:get': return get('jobs', [])
      case 'company:excluded': return excludedCompany(msg.company)
      case 'jobs:remove': {
        const jobs = (await get('jobs', [])).filter((j) => j.url !== msg.url)
        await set({ jobs })
        return jobs
      }
      default: return null
    }
  })().then(reply)
  return true
})
