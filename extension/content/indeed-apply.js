// Me Recruta — "Candidatar-se com o Indeed" (smartapply.indeed.com), etapa por etapa.
// Mesmas regras do LinkedIn: só respostas aprovadas; documentos e data de nascimento nunca automáticos;
// faltando resposta, para (sem enviar) e devolve as perguntas para o app.
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
  const SENT = /(sua candidatura foi enviada|candidatura enviada|your application has been submitted|application submitted|enviamos sua candidatura)/i
  const ID_DOC = /\b(cpf|rg|documento de identidade|data de nascimento|nascimento|date of birth|passaporte|passport)\b/i
  const SENSITIVE = /(orienta[cç][aã]o|sexual|cor\s*\/?\s*ra[cç]a|\bra[cç]a\b|etnia|g[eê]nero|pronome|defici[eê]ncia|\bpcd\b|religi|sal[aá]rio atual|remunera[cç][aã]o atual)/i
  const visible = (el) => !!el && el.offsetParent !== null
  const main = () => document.querySelector('main') || document.body
  const btn = (re) => [...document.querySelectorAll('button, [role=button]')].find((b) => visible(b) && re.test(b.innerText.trim()))
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').replace(/\s*\*?\s*obrigat[oó]rio\s*$/i, '').replace(/\s*\*\s*$/, '').trim()

  function setVal(el, v) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('blur', { bubbles: true }))
  }

  const byIds = (ids) => String(ids || '').split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ')
  const optText = (r) => {
    const own = clean(r.labels?.[0]?.innerText || byIds(r.getAttribute('aria-labelledby')))
    if (own) return own
    let n = r.parentElement
    for (let i = 0; i < 4 && n; i++, n = n.parentElement) {
      if (n.querySelectorAll('input[type=radio], input[type=checkbox]').length > 1) break
      const t = clean(n.innerText); if (t) return t
    }
    return clean(r.getAttribute('aria-label') || (r.value !== 'on' ? r.value : ''))
  }
  // Sem <label>: usa a 1ª linha de texto do bloco ao redor do campo.
  function ctxLabel(el) {
    let n = el
    for (let i = 0; i < 5 && (n = n.parentElement); i++) {
      const l = n.innerText.split('\n').map((x) => x.trim()).find((x) => x.length > 3 && !/caracteres|characters|^\d+\s*\/\s*\d+$/i.test(x) && x !== String(el.value || '').trim())
      if (l) return clean(l)
    }
    return ''
  }

  function emptyFields() {
    const out = []
    const root = main()
    for (const fs of root.querySelectorAll('fieldset')) {
      if (!visible(fs)) continue
      const legend = clean(fs.querySelector('legend')?.innerText || byIds(fs.getAttribute('aria-labelledby'))) || ctxLabel(fs)
      const req = /\*|obrigat/i.test(fs.querySelector('legend')?.innerText || '') || fs.getAttribute('aria-required') === 'true' || !!fs.querySelector('[aria-required=true]')
      const radios = [...fs.querySelectorAll('input[type=radio]')], checks = [...fs.querySelectorAll('input[type=checkbox]')]
      if (radios.length && req && !radios.some((r) => r.checked)) out.push({ el: fs, label: legend, kind: 'escolha', options: radios.map(optText) })
      if (checks.length && req && !checks.some((r) => r.checked)) out.push({ el: fs, label: legend, kind: 'multipla', options: checks.map(optText) })
    }
    for (const el of root.querySelectorAll('input[type=text], input[type=number], input[type=tel], input[type=email], input:not([type]), textarea, select')) {
      if (!visible(el) || el.closest('fieldset')?.querySelector('input[type=radio], input[type=checkbox]')) continue
      const label = clean(el.labels?.[0]?.innerText || el.getAttribute('aria-label') || byIds(el.getAttribute('aria-labelledby'))) || ctxLabel(el)
      const req = el.required || el.getAttribute('aria-required') === 'true' || /\*/.test(el.labels?.[0]?.innerText || '')
      const empty = el.tagName === 'SELECT' ? !el.value : !String(el.value || '').trim()
      if (!label || !req || !empty) continue
      out.push({ el, label, kind: el.tagName === 'SELECT' ? 'escolha' : el.type === 'number' ? 'numero' : 'texto', options: el.tagName === 'SELECT' ? [...el.options].map((o) => o.text.trim()).filter(Boolean) : [] })
    }
    return out.filter((f) => f.label).map((f) => ({ ...f, id: norm(f.label).slice(0, 120), idDoc: ID_DOC.test(f.label), sensitive: ID_DOC.test(f.label) || SENSITIVE.test(f.label) }))
  }

  function answerFor(q, answers) {
    const byId = answers?.byId || {}, bank = answers?.bank || {}
    if (byId[q.id] != null && String(byId[q.id]).trim()) return String(byId[q.id]).trim()
    if (q.idDoc) return null
    const b = bank[q.id]
    return b != null && String(b).trim() ? String(b).trim() : null
  }

  function fill(q, a) {
    if (q.kind === 'escolha' && q.el.tagName === 'SELECT') { const o = [...q.el.options].find((x) => norm(x.text) === norm(a)); if (!o) return false; setVal(q.el, o.value); return true }
    if (q.kind === 'escolha' || q.kind === 'multipla') {
      const wanted = q.kind === 'multipla' ? a.split(/\s*;\s*/).map(norm) : [norm(a)]
      let hit = 0
      for (const r of q.el.querySelectorAll('input[type=radio], input[type=checkbox]')) if (wanted.includes(norm(optText(r)))) { if (!r.checked) r.click(); hit++ }
      return hit > 0
    }
    setVal(q.el, a); return true
  }

  async function uploadCv(file) {
    const input = main().querySelector('input[type=file]')
    if (!input || !file?.dataUrl) return false
    const blob = await (await fetch(file.dataUrl)).blob()
    const dt = new DataTransfer(); dt.items.add(new File([blob], file.name, { type: file.type || 'application/pdf' }))
    input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }))
    for (let i = 0; i < 40; i++) { await sleep(300); if (main().innerText.includes(file.name.replace(/\.pdf$/i, ''))) return true }
    return false
  }

  async function apply({ answers, cv, dryRun } = {}) {
    let uploaded = false
    const asked = []
    for (let step = 0; step < 15; step++) {
      await sleep(1200)
      const text = main().innerText
      if (SENT.test(text)) return { ok: true, evidence: (text.match(SENT) || [])[0], answered: asked.length > 0, uploaded }
      if (/curr[ií]culo|resume/i.test(location.pathname + text.slice(0, 300)) && !uploaded && main().querySelector('input[type=file]')) uploaded = await uploadCv(cv)
      const qs = emptyFields()
      const missing = []
      for (const q of qs) { const a = answerFor(q, answers); if (a == null || !fill(q, a)) missing.push(q); else asked.push(q.id) }
      if (missing.length) return { ok: false, needs: 'questionario', questions: qs.map(({ el, ...q }) => q), missing: missing.map((q) => q.id) }
      let submit = btn(/^(enviar sua candidatura|enviar candidatura|submit your application|submit application)$/i) || document.querySelector('[data-testid=submit-application-button]')
      if (submit && dryRun) return { ok: false, dry: true, wouldSubmit: true }
      if (submit && submit.disabled) {
        // Botão desabilitado: ou a revisão ainda está carregando, ou o Indeed pediu "Não sou um robô".
        for (let i = 0; i < 30 && submit.disabled; i++) await sleep(500)
        if (submit.disabled) {
          const captcha = document.querySelector('[data-testid=captcha] iframe, iframe[title*="captcha" i], iframe[src*="recaptcha"], iframe[src*="hcaptcha"]')
          return captcha
            ? { ok: false, needs: 'verificacao', error: 'o Indeed pediu a verificação “Não sou um robô”; o Me Recruta não resolve verificações. Abra a vaga, marque a caixa e envie.' }
            : { ok: false, error: 'o botão de enviar do Indeed ficou desabilitado' }
        }
      }
      if (submit) {
        submit.click()
        for (let i = 0; i < 40; i++) { await sleep(400); const t = main().innerText; if (SENT.test(t)) return { ok: true, evidence: (t.match(SENT) || [])[0], answered: asked.length > 0, uploaded } }
        return { ok: false, error: 'enviei, mas o Indeed não confirmou' }
      }
      let next = btn(/^(continuar|continue|revisar sua candidatura|review your application|pr[oó]ximo|next)$/i) || main().querySelector('[data-testid*="continue" i]:not([disabled]), button[type=submit]:not([disabled])')
      // Telas de carregamento ("Preparando a avaliação"): espera os botões aparecerem.
      for (let i = 0; i < 30 && !next && !SENT.test(main().innerText); i++) {
        await sleep(500)
        if (document.querySelector('[data-testid=submit-application-button]')) break
        next = btn(/^(continuar|continue|revisar sua candidatura|review your application|pr[oó]ximo|next)$/i) || main().querySelector('[data-testid*="continue" i]:not([disabled]), button[type=submit]:not([disabled])')
      }
      if (!next && (document.querySelector('[data-testid=submit-application-button]') || SENT.test(main().innerText))) continue
      if (!next) return { ok: false, error: 'não achei o botão para continuar no formulário do Indeed' }
      const before = location.pathname + main().innerText.slice(0, 200)
      next.click()
      for (let i = 0; i < 25; i++) { await sleep(300); if (location.pathname + main().innerText.slice(0, 200) !== before) break }
      if (location.pathname + main().innerText.slice(0, 200) === before) {
        const err = [...document.querySelectorAll('[role=alert], [id*="error" i]')].map((e) => e.innerText.trim()).filter(Boolean)
        return { ok: false, error: `o Indeed não avançou${err.length ? `: ${err.slice(0, 2).join(' · ')}` : ''}` }
      }
    }
    return { ok: false, error: 'formulário longo demais' }
  }

  window.erIndeedApply = apply
  globalThis.chrome?.runtime?.onMessage?.addListener((msg, _s, reply) => {
    if (msg?.type !== 'indeedapply:run') return
    apply({ answers: msg.answers, cv: msg.cv, dryRun: !!msg.dryRun }).then(reply, (e) => reply({ ok: false, error: String(e) }))
    return true
  })
})()
