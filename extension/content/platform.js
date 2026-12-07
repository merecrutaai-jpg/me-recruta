// Roda nas 5 plataformas: detecta login/conta e oferece o painel "Me Recruta".
;(() => {
  const id = erSiteFor(location.hostname)
  if (!id || window.top !== window) return
  const site = ER_SITES[id]
  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null)
  const q = (sel) => { try { return document.querySelector(sel) } catch { return null } }
  const clean = (s) => (s || '').replace(/\s+/g, ' ').replace(/^(foto de|photo of|perfil de|abrir perfil de|ver perfil de)\s+/i, '').replace(/\s+(Eu|Me)$/, '').trim().slice(0, 80)

  // ---------- Detecção de login ----------
  function detect() {
    if (site.loginPath.test(location.pathname)) return { logged: false }
    const mainText = (q('main') || document.body)?.innerText || ''
    const inEl = site.signedIn.map(q).find(Boolean) || ((site.signedInText || []).some((t) => mainText.includes(t)) ? document.body : null)
    const outEl = site.signedOut.map(q).find(Boolean)
    const outText = (site.signedOutText || []).some((t) =>
      [...document.querySelectorAll('header a, header button, nav a, nav button')].some((b) => b.textContent.trim() === t))
    if (inEl && !outEl) {
      let account = ''
      for (const a of site.account) {
        const el = q(a.sel)
        if (!el) continue
        account = clean(a.attr === 'text' ? el.textContent : el.getAttribute(a.attr))
        if (/^(conta|minha conta|account|my account|menu|perfil|profile|usuário|user)$/i.test(account)) account = ''
        if (account) break
      }
      return { logged: true, account }
    }
    if (outEl || outText) return { logged: false }
    return { logged: null } // inconclusivo
  }

  let last = ''
  function report() {
    const r = detect()
    const key = JSON.stringify(r)
    if (key === last) return
    last = key
    send({ type: 'status:report', id, url: location.href, ...r })
  }
  // SPAs carregam aos poucos: tenta algumas vezes e observa mudanças.
  let tries = 0
  const iv = setInterval(() => { report(); if (++tries > 10) clearInterval(iv) }, 1500)
  report()

  // LinkedIn: ao abrir o PRÓPRIO perfil, guarda um retrato dele para a análise do painel.
  if (id === 'linkedin') {
    let sent = false
    let running = false
    const tryProfile = async () => {
      if (sent || running || !erLinkedinIsProfilePage() || !erLinkedinIsOwnProfile()) return
      running = true
      try {
        const snap = await erLinkedinSnapshot()
        if (!snap.name && !snap.headline && !snap.about) return // página ainda carregando
        sent = true
        send({ type: 'snapshot:save', platform: 'linkedin', data: snap })
      } finally { running = false }
    }
    let n = 0
    const piv = setInterval(() => { tryProfile(); if (sent || ++n > 12) clearInterval(piv) }, 2000)
    // SPA: ao navegar para outra página do LinkedIn, tenta de novo
    let lastPath = location.pathname
    setInterval(() => { if (location.pathname !== lastPath) { lastPath = location.pathname; sent = false; n = 0; tryProfile() } }, 2000)
  }

  // ---------- Painel ----------
  let lastField = null
  document.addEventListener('focusin', (e) => {
    const t = e.target
    if (t.closest?.('#er-host')) return
    if (t.matches?.('input:not([type=file]):not([type=checkbox]):not([type=radio]), textarea, [contenteditable=""], [contenteditable="true"]')) lastField = t
  }, true)

  function insert(text) {
    const el = lastField
    if (!el || !document.contains(el)) return 'Clique primeiro no campo do site onde o texto deve entrar.'
    el.focus()
    if (el.isContentEditable) {
      document.execCommand('selectAll', false)
      document.execCommand('insertText', false, text)
    } else {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text) // compatível com React
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
    return 'Inserido. Revise e salve no site.'
  }

  async function attachResume() {
    const profile = await send({ type: 'profile:get' })
    // Currículo gerado para esta vaga (se houver); senão, o PDF do currículo base atual.
    const jobCv = await send({ type: 'cv:get', url: location.href })
    const f = jobCv?.dataUrl ? jobCv : profile?.resumeFile
    if (!f?.dataUrl) return 'Nenhum arquivo de currículo enviado pelo painel ainda.'
    const inputs = [...document.querySelectorAll('input[type=file]')]
    const input = inputs.find((i) => /pdf|doc|curr|resume|cv/i.test((i.accept || '') + (i.name || '') + (i.id || ''))) || inputs[0]
    if (!input) return 'Não achei campo de anexo nesta página. Abra a etapa de envio de currículo.'
    const blob = await (await fetch(f.dataUrl)).blob()
    const dt = new DataTransfer()
    dt.items.add(new File([blob], f.name, { type: f.type || blob.type }))
    input.files = dt.files
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return `“${f.name}” anexado. Confira antes de enviar.`
  }

  function captureJob() {
    const title = (q('h1')?.textContent || document.title).trim().slice(0, 200)
    const main = q('main') || document.body
    const description = (window.getSelection()?.toString() || main.innerText || '').trim().slice(0, 20000)
    // Empresa: seletores conhecidos; senão o cabeçalho da vaga (título + começo da página).
    const coEl = q('.job-details-jobs-unified-top-card__company-name, [data-company-name], [data-testid="inlineHeader-companyName"], [data-testid="company-name"], .company-name')
    const company = (coEl?.textContent || '').trim().slice(0, 120) || `${title} ${document.title} ${(main.innerText || '').slice(0, 600)}`
    return { platform: id, title, url: location.href.split('#')[0], description, company }
  }

  const host = document.createElement('div')
  host.id = 'er-host'
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483646;right:16px;bottom:16px'
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `
  <style>
    *{box-sizing:border-box;font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
    .fab{width:44px;height:44px;border-radius:12px;border:0;background:#0f172a;color:#34d399;font-weight:800;font-size:18px;cursor:pointer;box-shadow:0 6px 20px #0003}
    .panel{position:absolute;right:0;bottom:54px;width:360px;max-height:70vh;display:none;flex-direction:column;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 12px 40px #0003;overflow:hidden}
    .panel.open{display:flex}
    header{padding:12px 14px;border-bottom:1px solid #e2e8f0;display:flex;justify-content:space-between;align-items:center}
    header b{font-size:14px} .st{font-size:12px;color:#64748b}
    .tabs{display:flex;gap:4px;padding:8px 10px;border-bottom:1px solid #f1f5f9}
    .tabs button{flex:1;border:0;background:none;padding:6px;border-radius:8px;cursor:pointer;color:#475569}
    .tabs button.on{background:#0f172a;color:#fff}
    .body{overflow:auto;padding:12px 14px;display:flex;flex-direction:column;gap:12px}
    .f{border:1px solid #e2e8f0;border-radius:10px;padding:10px}
    .f h4{margin:0 0 4px;font-size:12px;color:#64748b;font-weight:600}
    .f p{margin:0 0 8px;white-space:pre-wrap;max-height:120px;overflow:auto}
    .row{display:flex;gap:6px}
    .btn{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:6px 10px;cursor:pointer}
    .btn.pri{background:#0f172a;color:#fff;border-color:#0f172a}
    .msg{font-size:12px;color:#047857;min-height:16px}
    .muted{color:#94a3b8}
  </style>
  <div class="panel" part="panel">
    <header><div><b>Me Recruta · ${site.name}</b><div class="st" id="st">verificando…</div></div><button class="btn" id="x">✕</button></header>
    <div class="tabs"><button data-t="perfil" class="on">Perfil</button><button data-t="curriculo">Currículo</button><button data-t="vaga">Vaga</button></div>
    <div class="body" id="body"></div>
    <div class="msg" id="msg" style="padding:0 14px 10px"></div>
  </div>
  <button class="fab" title="Me Recruta">M</button>`
  ;(document.body || document.documentElement).appendChild(host)

  const $ = (s) => root.querySelector(s)
  const panel = $('.panel')
  const msg = (t) => { $('#msg').textContent = t || '' }
  let tab = 'perfil'

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

  async function render() {
    const r = detect()
    $('#st').textContent = r.logged ? `● Logado${r.account ? ' como ' + r.account : ''}` : r.logged === false ? '○ Não logado' : 'status indefinido'
    $('#st').style.color = r.logged ? '#059669' : r.logged === false ? '#94a3b8' : '#b45309'
    root.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab))
    const body = $('#body')
    const profile = await send({ type: 'profile:get' })
    if (tab === 'perfil') {
      const raw = profile?.platforms?.[id]
      const fields = Array.isArray(raw) ? raw : raw ? Object.entries(raw).map(([key, v]) => ({ key, ...v })) : null
      if (!fields?.length) { body.innerHTML = '<p class="muted">Gere os perfis no painel (aba “Gerar perfis”) com o painel aberto e a extensão ativa.</p>'; return }
      body.innerHTML = fields.map((v, i) => `
        <div class="f"><h4>${esc(v.label || v.key)}</h4><p>${esc(v.text)}</p>
        <div class="row"><button class="btn pri" data-ins="${i}">Inserir no campo selecionado</button><button class="btn" data-cp="${i}">Copiar</button></div></div>`).join('')
      const vals = fields
      body.querySelectorAll('[data-ins]').forEach((b) => b.onclick = () => msg(insert(vals[b.dataset.ins].text)))
      body.querySelectorAll('[data-cp]').forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(vals[b.dataset.cp].text); msg('Copiado.') } catch { msg('Não foi possível copiar.') } })
    } else if (tab === 'curriculo') {
      const f = profile?.resumeFile
      body.innerHTML = `<div class="f"><h4>Arquivo</h4><p>${f ? esc(f.name) : '<span class="muted">nenhum — anexe no painel</span>'}</p>
        <p class="muted">Se você gerou no painel o currículo desta vaga, ele é o anexado.</p>
        <button class="btn pri" id="att" ${f ? '' : 'disabled'}>Anexar no campo de upload desta página</button></div>`
      const b = $('#att'); if (b) b.onclick = async () => msg(await attachResume())
    } else {
      const isJob = site.jobPage.test(location.href)
      body.innerHTML = `<div class="f"><h4>Vaga desta página</h4><p>${esc((q('h1')?.textContent || document.title).trim())}</p>
        <p class="muted">${isJob ? '' : 'Esta página não parece ser de uma vaga. '}Dica: selecione o texto da descrição antes de salvar.</p>
        <button class="btn pri" id="sv">Salvar vaga</button></div>`
      $('#sv').onclick = async () => { const n = await send({ type: 'job:save', job: captureJob() }); msg(n ? `Vaga salva (${n} no total).` : 'Erro ao salvar.') }
      const company = captureJob().company
      send({ type: 'company:excluded', company }).then((x) => { if (x) msg(`Atenção: “${x}” está na sua lista de não candidatar (empresa onde você já trabalhou ou que você excluiu).`) })
      send({ type: 'profile:get' }).then((p) => {
        const accepted = p?.workModes || []
        if (!accepted.length || accepted.length === 3) return
        const t = `${q('h1')?.textContent || ''} ${(q('main') || document.body).innerText.slice(0, 4000)}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        const found = []
        if (/\b(hibrido|hibrida|hybrid|\d ?x por semana|dias presenciais)\b/.test(t)) found.push('hibrido')
        else {
          if (/\b(100% remoto|remoto|remota|home ?office|remote|teletrabalho)\b/.test(t)) found.push('remoto')
          if (/\b(presencial|on-?site)\b/.test(t)) found.push('presencial')
        }
        const names = { remoto: 'remoto', hibrido: 'híbrido', presencial: 'presencial' }
        if (found.length && !found.some((m) => accepted.includes(m))) msg(`Atenção: esta vaga parece ser ${found.map((m) => names[m]).join('/')} e você aceita só ${accepted.map((m) => names[m]).join(', ')}.`)
      })
    }
  }

  $('.fab').onclick = () => { panel.classList.toggle('open'); if (panel.classList.contains('open')) render() }
  $('#x').onclick = () => panel.classList.remove('open')
  root.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => { tab = b.dataset.t; msg(''); render() })
})()
