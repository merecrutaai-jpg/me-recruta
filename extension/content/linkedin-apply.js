// Me Recruta — "Candidatura simplificada" do LinkedIn, página por página.
// Preenche só com respostas aprovadas pela pessoa (da vaga ou do banco de respostas). Documentos (CPF/RG),
// data de nascimento e afins nunca são preenchidos automaticamente. Faltando resposta: descarta o rascunho
// e devolve as perguntas para o app.
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
  const SENT = /(sua candidatura foi enviada|candidatura enviada|you applied|application (was )?sent|voc[eê] se candidatou|candidatou-se)/i
  const ID_DOC = /\b(cpf|rg|documento de identidade|data de nascimento|nascimento|date of birth|passaporte|passport)\b/i
  const SENSITIVE = /(orienta[cç][aã]o|sexual|cor\s*\/?\s*ra[cç]a|\bra[cç]a\b|etnia|g[eê]nero|pronome|defici[eê]ncia|\bpcd\b|religi|sal[aá]rio atual|remunera[cç][aã]o atual|bonifica[cç][aã]o)/i
  const visible = (el) => !!el && el.offsetParent !== null
  const dialog = () => [...document.querySelectorAll('dialog, [role=dialog]')].find((d) => (d.open || visible(d)) && /candidat|apply to|aplicar/i.test(d.innerText) && !/salvar esta candidatura|save this application/i.test(d.innerText))
  const btn = (root, re) => [...root.querySelectorAll('button')].find((b) => visible(b) && re.test(`${b.innerText.trim()} ${b.getAttribute('aria-label') || ''}`))

  function setVal(el, v) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('blur', { bubbles: true }))
  }
  const tidy = (t) => String(t || '').replace(/\s+/g, ' ').replace(/\s*\*\s*$/, '').trim()
  const byIds = (ids) => String(ids || '').split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ')
  // Enunciado: <label>, aria-label/labelledby, legend; senão a 1ª linha de texto do bloco ao redor
  // (o LinkedIn às vezes não associa o rótulo ao campo).
  function contextLabel(el, groupNodes) {
    let n = groupNodes ? el : el.parentElement
    for (let i = 0; i < 7 && n; i++, n = n.parentElement) {
      const lines = n.innerText.split('\n').map((l) => l.trim()).filter((l) => l && !/^\d+\s*\/\s*\d+$|caracteres|characters/i.test(l))
      const opts = new Set((groupNodes || []).map((g) => optionText(g)))
      const q = lines.find((l) => !opts.has(l) && (l.length > 3))
      if (q && lines.length >= 1 + (groupNodes ? groupNodes.length : 0)) return tidy(q)
    }
    return ''
  }
  // Texto da opção: <label> com texto; senão o menor bloco ao redor que contém só esta opção
  // (o LinkedIn põe o "Sim"/"Não" fora do <label> vazio e repete a pergunta no aria-label).
  function optionText(r) {
    const own = tidy(r.labels?.[0]?.innerText || byIds(r.getAttribute('aria-labelledby')))
    if (own) return own
    let n = r.parentElement
    for (let i = 0; i < 4 && n; i++, n = n.parentElement) {
      if ([...n.querySelectorAll('input[type=radio], input[type=checkbox]')].length > 1) break
      const t = tidy(n.innerText)
      if (t) return t
    }
    return tidy(r.getAttribute('aria-label') || (r.value !== 'on' ? r.value : ''))
  }
  const labelOf = (el) => tidy(el.labels?.[0]?.innerText || el.getAttribute('aria-label') || byIds(el.getAttribute('aria-labelledby')) || el.closest('fieldset')?.querySelector('legend')?.innerText) || contextLabel(el)

  // Campos obrigatórios ainda vazios desta página.
  function prefilledQuestions(root) {
    const out = [], seen = new Set()
    for (const el of root.querySelectorAll('input[type=text], input[type=number], input:not([type]), textarea, input[type=radio]:checked')) {
      if (el.type === 'radio') {
        if (seen.has(el.name)) continue
        seen.add(el.name)
        const radios = [...root.querySelectorAll(`input[type=radio][name="${CSS.escape(el.name)}"]`)]
        const box = el.closest('fieldset') || radios.reduce((a, r) => { let x = a; while (x && !x.contains(r)) x = x.parentElement; return x }, radios[0]?.parentElement)
        if (!box || /\.(pdf|docx?)\b/i.test(box.innerText)) continue
        const label = tidy(el.closest('fieldset')?.querySelector('legend')?.innerText) || contextLabel(box, radios)
        if (!/\?$/.test(label)) continue
        out.push({ el: box, label, kind: 'escolha', options: radios.map(optionText), prefilled: optionText(el) })
        continue
      }
      if (!visible(el) || !String(el.value || '').trim()) continue
      const label = labelOf(el)
      if (!/\?$/.test(label)) continue // só perguntas; contato (e-mail, celular) fica como está
      out.push({ el, label, kind: el.type === 'number' ? 'numero' : 'texto', options: [], prefilled: String(el.value).trim() })
    }
    return out.map((f) => ({ ...f, id: norm(f.label).slice(0, 120), idDoc: ID_DOC.test(f.label), sensitive: ID_DOC.test(f.label) || SENSITIVE.test(f.label) }))
  }

  function emptyFields(root) {
    const out = []
    const seenGroups = new Set()
    for (const el of root.querySelectorAll('input:not([type=hidden]):not([type=file]), select, textarea')) {
      if (!visible(el) && el.type !== 'radio') continue
      const required = el.required || el.getAttribute('aria-required') === 'true' || /\*/.test(el.labels?.[0]?.innerText || '') || /\*/.test(el.closest('fieldset')?.querySelector('legend')?.innerText || '')
      if (el.type === 'radio') {
        const fs = el.closest('fieldset')
        const name = el.name || fs?.id || el.id
        if (seenGroups.has(name)) continue
        seenGroups.add(name)
        const radios = el.name ? [...root.querySelectorAll(`input[type=radio][name="${CSS.escape(el.name)}"]`)] : [...(fs || el.parentElement).querySelectorAll('input[type=radio]')]
        const box = fs || radios.reduce((a, r) => { let x = a; while (x && !x.contains(r)) x = x.parentElement; return x }, radios[0]?.parentElement) || el.parentElement
        // Lista de currículos do LinkedIn também é radio: não é pergunta.
        if (/\.(pdf|docx?)\b/i.test(box.innerText) || box.querySelector('[data-test-document], [class*="document"]')) continue
        if (radios.some((r) => r.checked)) continue
        const label = tidy(fs?.querySelector('legend')?.innerText) || contextLabel(box, radios)
        out.push({ el: box, label, kind: 'escolha', options: radios.map(optionText), required: true })
        continue
      }
      if (el.type === 'checkbox') continue
      const empty = el.tagName === 'SELECT' ? !el.value || /^selecion|^select/i.test(el.selectedOptions[0]?.text || '') : !String(el.value || '').trim()
      if (!empty || !required) continue
      const label = labelOf(el)
      out.push({ el, label, kind: el.tagName === 'SELECT' ? 'escolha' : el.type === 'number' || el.inputMode === 'numeric' ? 'numero' : 'texto',
        options: el.tagName === 'SELECT' ? [...el.options].map((o) => o.text.trim()).filter((t) => t && !/^selecion|^select/i.test(t)) : [], required: true })
    }
    return out.filter((f) => f.label).map((f) => ({ ...f, id: norm(f.label).slice(0, 120), idDoc: ID_DOC.test(f.label), sensitive: ID_DOC.test(f.label) || SENSITIVE.test(f.label) }))
  }

  function answerFor(q, answers) {
    const byId = answers?.byId || {}, bank = answers?.bank || {}
    if (byId[q.id] != null && String(byId[q.id]).trim()) return String(byId[q.id]).trim()
    if (q.idDoc) return null // nunca do banco
    const b = bank[q.id]
    return b != null && String(b).trim() ? String(b).trim() : null
  }

  function fill(q, a) {
    if (q.kind === 'escolha' && q.el.tagName === 'SELECT') {
      const o = [...q.el.options].find((x) => norm(x.text) === norm(a)); if (!o) return false
      setVal(q.el, o.value); return true
    }
    if (q.kind === 'escolha') {
      const r = [...q.el.querySelectorAll('input[type=radio]')].find((x) => norm(optionText(x)) === norm(a)); if (!r) return false
      r.click(); return true
    }
    setVal(q.el, a); return true
  }

  async function uploadCv(root, file) {
    const input = root.querySelector('input[type=file]')
    if (!input || !file?.dataUrl) return false
    const blob = await (await fetch(file.dataUrl)).blob()
    const dt = new DataTransfer(); dt.items.add(new File([blob], file.name, { type: file.type || 'application/pdf' }))
    input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }))
    for (let i = 0; i < 40; i++) { await sleep(250); if (root.innerText.includes(file.name.replace(/\.pdf$/i, ''))) break }
    // Seleciona o arquivo recém-enviado.
    const radio = [...root.querySelectorAll('input[type=radio]')].find((r) => (r.labels?.[0]?.innerText || r.closest('label, div')?.innerText || '').includes(file.name.replace(/\.pdf$/i, '')))
    if (radio && !radio.checked) radio.click()
    return true
  }

  async function discard() {
    const root = dialog(); if (!root) return
    ;(btn(root, /fechar|dismiss|close/i))?.click()
    for (let i = 0; i < 12; i++) {
      await sleep(250)
      const confirm = [...document.querySelectorAll('dialog, [role=dialog], [role=alertdialog]')].find((d) => (d.open || visible(d)) && /salvar esta candidatura|save this application|descartar/i.test(d.innerText))
      const b = confirm && btn(confirm, /^\s*(descartar|discard)\b/i)
      if (b) { b.click(); return }
    }
  }

  async function apply({ answers, cv, dryRun } = {}) {
    const page = () => (document.querySelector('main') || document.body).innerText
    if (SENT.test(page().slice(0, 4000))) return { ok: true, already: true, evidence: (page().match(SENT) || [])[0] }
    let start = null
    for (let i = 0; i < 30; i++) { start = [...document.querySelectorAll('button')].find((b) => visible(b) && /candidatura simplificada|easy apply/i.test(`${b.innerText} ${b.getAttribute('aria-label') || ''}`)); if (start) break; await sleep(300) }
    if (!start) return { ok: false, skipped: true, error: 'vaga sem Candidatura simplificada (candidatura no site da empresa)' }
    start.click()
    let root = null
    for (let i = 0; i < 30; i++) { await sleep(300); root = dialog(); if (root) break }
    if (!root) return { ok: false, error: 'o formulário do LinkedIn não abriu' }
    const asked = []
    let uploaded = false
    for (let step = 0; step < 12; step++) {
      await sleep(900)
      root = dialog()
      if (!root) { if (SENT.test(page())) return { ok: true, evidence: (page().match(SENT) || [])[0] }; return { ok: false, error: 'o formulário fechou sem confirmação' } }
      if (SENT.test(root.innerText)) { (btn(root, /conclu|done|fechar|dismiss/i))?.click(); return { ok: true, evidence: (root.innerText.match(SENT) || [])[0], answered: asked.length > 0 } }
      // Currículo: envia o PDF atual (da vaga ou do currículo base) uma vez.
      if (!uploaded && root.querySelector('input[type=file]') && /curr[ií]culo|resume|cv/i.test(root.innerText)) uploaded = await uploadCv(root, cv)
      // Não seguir a empresa automaticamente.
      for (const c of root.querySelectorAll('input[type=checkbox]')) if (c.checked && (/follow/i.test(c.id || '') || /seguir|follow/i.test(c.labels?.[0]?.innerText || c.closest('label, div')?.innerText || ''))) { c.click(); if (c.checked) { c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })) } }
      const qs = emptyFields(root)
      const missing = []
      for (const q of qs) { const a = answerFor(q, answers); if (a == null || !fill(q, a)) missing.push(q); else asked.push(q.id) }
      // Respostas que o LinkedIn já preenche sozinho (de candidaturas antigas) não foram conferidas
      // pela pessoa: sem resposta aprovada no Me Recruta, a candidatura volta para ela revisar.
      for (const q of prefilledQuestions(root)) {
        const a = answerFor(q, answers)
        if (a == null) { qs.push(q); missing.push(q) } else if (norm(a) !== norm(q.prefilled)) { if (fill(q, a)) asked.push(q.id); else { qs.push(q); missing.push(q) } }
      }
      if (missing.length) {
        const questions = qs.map(({ el, ...q }) => q)
        await discard()
        return { ok: false, needs: 'questionario', questions, missing: missing.map((q) => q.id) }
      }
      const submit = btn(root, /enviar candidatura|submit application/i)
      if (submit && dryRun) { await discard(); return { ok: false, dry: true, wouldSubmit: true, pages: step + 1 } }
      if (submit) {
        submit.click()
        for (let i = 0; i < 40; i++) {
          await sleep(300)
          const d = dialog(); const t = (d?.innerText || '') + page().slice(0, 3000)
          if (SENT.test(t)) { if (d) (btn(d, /conclu|done|fechar|dismiss/i))?.click(); return { ok: true, evidence: (t.match(SENT) || [])[0], answered: asked.length > 0, uploaded } }
        }
        return { ok: false, error: 'enviei, mas o LinkedIn não confirmou' }
      }
      const next = btn(root, /^\s*(avan[cç]ar|pr[oó]ximo|next|continuar|continue|revisar|review|avaliar)\b/i)
      if (!next) { await discard(); return { ok: false, error: 'não achei o botão para avançar no formulário' } }
      next.click()
      await sleep(700)
      // Erro de validação na mesma página: pergunta que o sistema não entendeu.
      const err = [...(dialog()?.querySelectorAll('[role=alert], .artdeco-inline-feedback--error, [class*="error"]') || [])].map((e) => e.innerText.trim()).filter(Boolean)
      if (err.length && dialog() && emptyFields(dialog()).length === 0 && step > 0 && /inv[aá]lid|obrigat|required|enter a valid/i.test(err.join(' '))) {
        await discard(); return { ok: false, error: `o LinkedIn recusou uma resposta: ${err.slice(0, 2).join(' · ')}` }
      }
    }
    await discard()
    return { ok: false, error: 'formulário longo demais (mais de 12 páginas)' }
  }

  window.erLinkedinApply = apply
  globalThis.chrome?.runtime?.onMessage?.addListener((msg, _s, reply) => {
    if (msg?.type !== 'liapply:run') return
    apply({ answers: msg.answers, cv: msg.cv, dryRun: !!msg.dryRun }).then(reply, (e) => reply({ ok: false, error: String(e) }))
    return true
  })
})()
