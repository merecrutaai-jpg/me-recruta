// Service worker: guarda status/perfil/vagas e faz a verificação de login sob demanda.
importScripts('sites.js')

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
    }, 30000)
    pendingProfiles.set(tab.id, async (snap) => {
      clearTimeout(timer)
      pendingProfiles.delete(tab.id)
      try { await chrome.tabs.remove(tab.id) } catch { /* */ }
      resolve(snap)
    })
  })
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
      case 'profile:set': await set({ profile: msg.profile, profileAt: new Date().toISOString() }); return true
      case 'profile:get': return get('profile', null)
      case 'job:save': {
        const jobs = await get('jobs', [])
        if (!jobs.some((j) => j.url === msg.job.url)) jobs.unshift({ ...msg.job, savedAt: new Date().toISOString() })
        await set({ jobs: jobs.slice(0, 500) })
        return jobs.length
      }
      case 'jobs:get': return get('jobs', [])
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
