// Ponte entre o painel (página web) e a extensão, via window.postMessage.
// Protocolo: página envia {source:'er-app', type, payload, reqId}; ponte responde
// {source:'er-ext', type:'reply', reqId, data} e avisa mudanças com type:'changed'.
;(() => {
  const ALLOWED = ['status:get', 'check:all', 'profile:set', 'jobs:get', 'jobs:remove', 'snapshot:get', 'profile:fetch', 'skills:read', 'skills:apply', 'skillsjob:get', 'market:fetch', 'catho:read', 'catho:apply', 'cathojob:get', 'profile:full', 'profile:text', 'indeedprofile:apply', 'solides:apply', 'apply:pause', 'apply:resume', 'apply:stop', 'apply:run', 'applyjob:get', 'cv:set', 'job:text', 'daily:status', 'daily:run', 'autofound:clear', 'conn:check']
  const post = (m) => window.postMessage({ source: 'er-ext', ...m }, location.origin)

  window.addEventListener('message', async (e) => {
    if (e.source !== window || e.origin !== location.origin) return
    const m = e.data
    if (!m || m.source !== 'er-app') return
    if (m.type === 'ping') return post({ type: 'pong', version: chrome.runtime.getManifest().version })
    if (!ALLOWED.includes(m.type)) return
    let data = null
    try { data = await chrome.runtime.sendMessage({ type: m.type, ...(m.payload || {}) }) } catch { /* sw dormindo */ }
    post({ type: 'reply', reqId: m.reqId, data })
  })

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.status || changes.jobs || changes.checking || changes.snapshots || changes.skillsJob) {
      post({ type: 'changed', keys: Object.keys(changes) })
    }
  })

  // Pedido da extensão para o app (ex.: gerar respostas com a IA usando a sessão do usuário).
  const asks = new Map()
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return
    const m = e.data
    if (m?.source === 'er-app' && m.type === 'ask-reply' && asks.has(m.reqId)) { asks.get(m.reqId)(m.data); asks.delete(m.reqId) }
  })
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type !== 'app:ask') return
    const reqId = `a${Date.now()}${Math.random().toString(36).slice(2, 6)}`
    const t = setTimeout(() => { if (asks.delete(reqId)) reply({ error: 'o app não respondeu' }) }, 110000)
    asks.set(reqId, (data) => { clearTimeout(t); reply(data) })
    post({ type: 'ask', reqId, kind: msg.kind, payload: msg.payload })
    return true
  })

  // Anuncia presença assim que a página carregar.
  const hello = () => post({ type: 'pong', version: chrome.runtime.getManifest().version })
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hello)
  else hello()
})()
