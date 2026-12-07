// Ponte entre o painel (página web) e a extensão, via window.postMessage.
// Protocolo: página envia {source:'er-app', type, payload, reqId}; ponte responde
// {source:'er-ext', type:'reply', reqId, data} e avisa mudanças com type:'changed'.
;(() => {
  const ALLOWED = ['status:get', 'check:all', 'profile:set', 'jobs:get', 'jobs:remove', 'snapshot:get', 'profile:fetch', 'skills:read', 'skills:apply', 'skillsjob:get', 'market:fetch', 'catho:read', 'catho:apply', 'cathojob:get', 'profile:full', 'profile:text', 'apply:run', 'applyjob:get', 'cv:set', 'job:text', 'daily:status', 'daily:run', 'autofound:clear', 'conn:check']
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

  // Anuncia presença assim que a página carregar.
  const hello = () => post({ type: 'pong', version: chrome.runtime.getManifest().version })
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hello)
  else hello()
})()
