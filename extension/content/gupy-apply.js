// Me Recruta — "Candidatar-se na Gupy" (etapa por etapa).
// Mesmas regras do Indeed: só respostas aprovadas; documentos e data de
// nascimento nunca automáticos; faltando resposta, para (sem enviar) e
// devolve as perguntas para o app; teste e verificação param e chamam a
// usuária — nunca são resolvidos pelo script.
//
// CALIBRAÇÃO (07/12/2026, vaga pública, sem login — ver PR):
// - Botão "Candidatar-se" duas vezes na página da vaga (cabeçalho fixo e
//   rodapé). O clique navega para /candidates/jobs/<id>/apply e, deslogado,
//   redireciona para /candidates/signin ("Entrar com sua conta", campos
//   "E-mail ou CPF" e "Senha", botões "Acessar conta", "Entrar sem senha",
//   "Entrar com Google", "Entrar com LinkedIn", "Criar conta").
// - NÃO CALIBRADO (só atrás do login): as telas do formulário de
//   candidatura (perguntas, seleção do currículo, upload), o texto exato de
//   confirmação e as telas de teste. Os padrões SENT/NEXT/SUBMIT abaixo são
//   a melhor estimativa a partir do padrão do Indeed e PRECISAM de validação
//   numa sessão ao vivo com a usuária logada na Gupy antes do merge.
// - A Gupy é um SPA React: o clique em "Candidatar-se" pode navegar por
//   transição de rota (sem recarregar a página) ou por carregamento
//   completo — o loop abaixo aguenta os dois casos, e o runItem reenvia a
//   mensagem se o contexto for destruído pela navegação.
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
  // NÃO CALIBRADO — texto exato de confirmação só aparece após login e
  // envio; validar ao vivo antes do merge (ver PR).
  const SENT = /(candidatura enviada|inscri[cç][aã]o (realizada|enviada|conclu[ií]da)|sua candidatura foi enviada|inscri[cç][aã]o enviada com sucesso)/i
  const ALREADY = /você já se candidatou/i
  const ID_DOC = /\b(cpf|rg|documento de identidade|data de nascimento|nascimento|date of birth|passaporte|passport)\b/i
  const SENSITIVE = /(orienta[cç][aã]o|sexual|cor\s*\/?\s*ra[cç]a|\bra[cç]a\b|etnia|g[eê]nero|pronome|defici[eê]ncia|\bpcd\b|religi|sal[aá]rio atual|remunera[cç][aã]o atual)/i
  const LOGIN_TEXT = /entrar com sua conta|faça login para continuar|acesse sua conta gupy/i
  const TEST_BTN = /^(iniciar|fazer|come[cç]ar|realizar)\b.*\bteste/i
  const TEST_TEXT = /(você (precisa|deve) (fazer|realizar|concluir) (o|um) teste|concluir (o|a) (teste|avalia[cç][aã]o)|teste (de |do |da )?(fit|l[oó]gica|ingl[eê]s|personalidade|comportamental|racioc[ií]nio))/i
  const CAPTCHA_TEXT = /(não sou um robô|verifique (se )?você é humano|captcha|verificação de segurança)/i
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

  // Tela de login da Gupy (calibrada 07/12/2026): /candidates/signin, título
  // "Entrar com sua conta", campos "E-mail ou CPF" + "Senha".
  function isLoginPage() {
    if (/\/candidates\/signin/.test(location.pathname)) return true
    const pwd = document.querySelector('input[type=password]')
    if (pwd && visible(pwd) && LOGIN_TEXT.test(main().innerText.slice(0, 2000))) return true
    return false
  }

  function captchaPresent() {
    return !!document.querySelector('[data-testid=captcha] iframe, iframe[title*="captcha" i], iframe[src*="recaptcha"], iframe[src*="hcaptcha"]') || CAPTCHA_TEXT.test(main().innerText.slice(0, 3000))
  }

  // Teste no fluxo (fit cultural, lógica, idiomas...): cronometrado e só a
  // candidata pode fazer — o script para e chama a usuária, nunca resolve.
  function testPresent() {
    if (btn(TEST_BTN)) return true
    const t = main().innerText
    return TEST_TEXT.test(t.slice(0, 4000))
  }

  async function apply({ answers, cv, dryRun } = {}) {
    let uploaded = false
    let clickedApply = false
    let clickedStep = -1
    const asked = []
    for (let step = 0; step < 15; step++) {
      await sleep(1200)
      const text = main().innerText
      if (SENT.test(text)) return { ok: true, evidence: (text.match(SENT) || [])[0], answered: asked.length > 0, uploaded }
      if (ALREADY.test(text)) return { ok: true, already: true, evidence: 'você já se candidatou a esta vaga', answered: false, uploaded }
      if (isLoginPage()) return { ok: false, needs: 'login', error: 'não logado na Gupy — entre na sua conta Gupy no Chrome e tente de novo.' }
      if (captchaPresent()) return { ok: false, needs: 'verificacao', error: 'a Gupy pediu uma verificação; o Me Recruta não resolve verificações. Abra a vaga, complete a verificação e envie.' }
      if (testPresent()) return { ok: false, needs: 'teste', error: 'a vaga inclui um teste (avaliação) que só você pode fazer; o Me Recruta não faz testes. Abra a vaga e faça o teste.' }
      // Página da vaga: clicar em "Candidatar-se" (calibrado: cabeçalho fixo
      // e rodapé). A navegação pode ser por transição de rota (SPA, o loop
      // continua) ou por carregamento completo (o contexto morre e o runItem
      // reenvia a mensagem na nova página).
      if (/\/job\//.test(location.pathname)) {
        const applyBtn = btn(/^candidatar-se$/i)
        if (!applyBtn) return { ok: false, error: 'não achei o botão “Candidatar-se” na vaga da Gupy' }
        if (!clickedApply) { applyBtn.click(); clickedApply = true; clickedStep = step }
        else if (step - clickedStep >= 5) return { ok: false, error: 'cliquei em “Candidatar-se”, mas a Gupy não abriu o formulário (talvez precise de login na página da vaga)' }
        continue
      }
      // Formulário de candidatura (/candidates/jobs/<id>/apply).
      if (/curr[ií]culo|resume/i.test(location.pathname + text.slice(0, 300)) && !uploaded && main().querySelector('input[type=file]')) uploaded = await uploadCv(cv)
      const qs = emptyFields()
      const missing = []
      for (const q of qs) { const a = answerFor(q, answers); if (a == null || !fill(q, a)) missing.push(q); else asked.push(q.id) }
      if (missing.length) return { ok: false, needs: 'questionario', questions: qs.map(({ el, ...q }) => q), missing: missing.map((q) => q.id) }
      let submit = btn(/^(enviar candidatura|finalizar candidatura|confirmar candidatura|enviar)$/i)
      if (submit && dryRun) return { ok: false, dry: true, wouldSubmit: true }
      if (submit && submit.disabled) {
        for (let i = 0; i < 30 && submit.disabled; i++) await sleep(500)
        if (submit.disabled) {
          return captchaPresent()
            ? { ok: false, needs: 'verificacao', error: 'a Gupy pediu uma verificação; o Me Recruta não resolve verificações. Abra a vaga, complete a verificação e envie.' }
            : { ok: false, error: 'o botão de enviar da Gupy ficou desabilitado' }
        }
      }
      if (submit) {
        submit.click()
        for (let i = 0; i < 40; i++) { await sleep(400); const t = main().innerText; if (SENT.test(t)) return { ok: true, evidence: (t.match(SENT) || [])[0], answered: asked.length > 0, uploaded } }
        return { ok: false, error: 'enviei, mas a Gupy não confirmou' }
      }
      let next = btn(/^(continuar|pr[oó]ximo|avançar|salvar e continuar|revisar candidatura|review your application)$/i) || main().querySelector('button[type=submit]:not([disabled])')
      for (let i = 0; i < 30 && !next && !SENT.test(main().innerText); i++) {
        await sleep(500)
        next = btn(/^(continuar|pr[oó]ximo|avançar|salvar e continuar|revisar candidatura|review your application)$/i) || main().querySelector('button[type=submit]:not([disabled])')
      }
      if (!next && SENT.test(main().innerText)) continue
      if (!next) return { ok: false, error: 'não achei o botão para continuar no formulário da Gupy' }
      const before = location.pathname + main().innerText.slice(0, 200)
      next.click()
      for (let i = 0; i < 25; i++) { await sleep(300); if (location.pathname + main().innerText.slice(0, 200) !== before) break }
      if (location.pathname + main().innerText.slice(0, 200) === before) {
        const err = [...document.querySelectorAll('[role=alert], [id*="error" i]')].map((e) => e.innerText.trim()).filter(Boolean)
        return { ok: false, error: `a Gupy não avançou${err.length ? `: ${err.slice(0, 2).join(' · ')}` : ''}` }
      }
    }
    return { ok: false, error: 'formulário longo demais' }
  }

  // Reentrância: se a página navegar por transição de rota o contexto
  // sobrevive; se o runItem reenviar a mensagem, não roda duas vezes.
  let running = null
  window.erGupyApply = apply
  globalThis.chrome?.runtime?.onMessage?.addListener((msg, _s, reply) => {
    if (msg?.type !== 'gupyapply:run') return
    if (!running) running = apply({ answers: msg.answers, cv: msg.cv, dryRun: !!msg.dryRun }).finally(() => { running = null })
    running.then(reply, (e) => reply({ ok: false, error: String(e) }))
    return true
  })
})()
