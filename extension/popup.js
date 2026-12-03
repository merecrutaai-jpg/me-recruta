const list = document.getElementById('list')
const btn = document.getElementById('check')

function fmt(iso) {
  try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) } catch { return '' }
}

async function render() {
  const { status = {}, checking } = await chrome.storage.local.get(['status', 'checking'])
  btn.disabled = !!checking
  btn.textContent = checking ? 'Verificando…' : 'Verificar agora'
  list.textContent = ''
  for (const [id, site] of Object.entries(ER_SITES)) {
    const s = status[id]
    const li = document.createElement('li')
    const a = document.createElement('a')
    a.href = site.checkUrl; a.target = '_blank'; a.textContent = site.name
    const span = document.createElement('span')
    span.className = 's ' + (s?.logged ? 'ok' : s?.logged === false ? 'no' : 'unk')
    span.textContent = s?.logged ? `● ${s.account || 'Logado'}` : s?.logged === false ? '○ Não logado' : s ? '? Indefinido' : '— não verificado'
    if (s?.checkedAt) { span.appendChild(document.createElement('br')); const sm = document.createElement('small'); sm.className = 'no'; sm.textContent = fmt(s.checkedAt); span.appendChild(sm) }
    li.append(a, span)
    list.appendChild(li)
  }
}

btn.onclick = () => { chrome.runtime.sendMessage({ type: 'check:all' }); setTimeout(render, 100) }
document.getElementById('jobs').onclick = async () => {
  const jobs = await chrome.runtime.sendMessage({ type: 'jobs:get' })
  list.textContent = ''
  if (!jobs?.length) { const li = document.createElement('li'); li.textContent = 'Nenhuma vaga salva.'; list.appendChild(li); return }
  for (const j of jobs.slice(0, 30)) {
    const li = document.createElement('li')
    const a = document.createElement('a'); a.href = j.url; a.target = '_blank'; a.textContent = j.title
    const s = document.createElement('span'); s.className = 's no'; s.textContent = ER_SITES[j.platform]?.name || ''
    li.append(a, s); list.appendChild(li)
  }
}
chrome.storage.onChanged.addListener(render)
render()
