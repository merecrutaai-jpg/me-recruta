// Me Recruta — candidatura na Catho pelo botão "Quero me candidatar" da própria vaga.
// Questionário: só responde com respostas aprovadas pela pessoa (por pergunta ou do banco de respostas
// que ela aprovou antes). Faltando alguma, para e devolve as perguntas para o app.
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const SUCCESS = /(candidatura (foi )?(realizada|enviada|efetuada|conclu[ií]da)|voc[eê] (j[aá] )?se candidatou|curr[ií]culo (foi )?enviado|cv enviado|enviamos seu curr[ií]culo|candidatado com sucesso|j[aá] se candidatou)/i
  const LOGIN = /(fa[cç]a login|entre na sua conta|crie sua conta|cadastre-se|criar conta|cadastro gratuito)/i
  const UPSELL = /pule posi|destaque|assine|plano|pagamento|pular na frente/i
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
  const visible = (el) => !!el && el.offsetParent !== null
  const visibleDialogs = () => [...document.querySelectorAll('[role=dialog], [aria-modal=true], .modal, [class*="Modal"], [class*="modal"], [data-content-popup]')]
    .filter((d) => visible(d) && d.innerText.trim().length > 0)

  // Lê o questionário em formato estruturado.
  function readQuestions() {
    const form = document.querySelector('#form-apply-kq')
    const root = visible(form) ? form : visibleDialogs().find((d) => !UPSELL.test(d.innerText) && d.querySelector('textarea, input:not([type=hidden]), select'))
    if (!root) return null
    const blocks = [...root.querySelectorAll('input[name$=".IdKillerQuestion"]')].map((h) => h.parentElement)
    const fromBlocks = blocks.map((b, i) => {
      const label = (b.querySelector('label, legend')?.innerText || '').replace(/\s*\*\s*$/, '').trim()
      const ta = b.querySelector('textarea, input[type=text]')
      const sel = b.querySelector('select')
      const radios = [...b.querySelectorAll('input[type=radio], input[type=checkbox]')]
      const kind = ta ? 'texto' : sel ? 'escolha' : radios.length ? (radios[0].type === 'checkbox' ? 'multipla' : 'escolha') : 'texto'
      const options = sel ? [...sel.options].map((o) => o.textContent.trim()).filter((t) => t && !/^selecione/i.test(t))
        : radios.map((r) => (r.labels?.[0]?.innerText || r.value || '').trim())
      return {
        id: b.querySelector('input[name$=".IdKillerQuestion"]')?.value || String(i), type: b.querySelector('input[name$=".IdKillerQuestionType"]')?.value || '',
        label, kind, options, min: ta?.minLength > 0 ? ta.minLength : 0, max: ta?.maxLength > 0 ? ta.maxLength : 0, required: !!(ta || sel || radios[0])?.required || /\*/.test(b.innerText),
      }
    }).filter((q) => q.label)
    if (fromBlocks.length) return { root, questions: fromBlocks }
    // Formato desconhecido: devolve rótulos para a pessoa responder na página.
    const qs = [...root.querySelectorAll('label, legend')].map((l, i) => ({ id: `q${i}`, label: l.innerText.replace(/\s*\*\s*$/, '').trim(), kind: 'texto', options: [], unknownFormat: true })).filter((q) => q.label)
    return qs.length ? { root, questions: qs, unknownFormat: true } : null
  }

  function answerFor(q, answers) {
    const byId = answers?.byId || {}, bank = answers?.bank || {}
    if (byId[q.id] != null && String(byId[q.id]).trim()) return String(byId[q.id]).trim()
    const b = bank[norm(q.label)]
    return b != null && String(b).trim() ? String(b).trim() : null
  }

  async function fillAndSubmit(root, questions, answers) {
    const blocks = [...root.querySelectorAll('input[name$=".IdKillerQuestion"]')].map((h) => h.parentElement)
    for (const q of questions) {
      const a = answerFor(q, answers)
      const b = blocks.find((x) => x.querySelector('input[name$=".IdKillerQuestion"]')?.value === q.id)
      if (!b || a == null) return { ok: false, error: `sem resposta para: ${q.label}` }
      if (q.kind === 'texto') {
        if (q.min && a.length < q.min) return { ok: false, error: `resposta curta demais para: ${q.label}` }
        const ta = b.querySelector('textarea, input[type=text]')
        const proto = ta.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(ta, a.slice(0, q.max || 500))
        ta.dispatchEvent(new Event('input', { bubbles: true })); ta.dispatchEvent(new Event('change', { bubbles: true }))
      } else {
        const sel = b.querySelector('select')
        if (sel) {
          const o = [...sel.options].find((x) => norm(x.textContent) === norm(a))
          if (!o) return { ok: false, error: `opção "${a}" não existe em: ${q.label}` }
          sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true }))
        } else {
          const wanted = q.kind === 'multipla' ? a.split(/\s*;\s*/).map(norm) : [norm(a)]
          let hit = 0
          for (const r of b.querySelectorAll('input[type=radio], input[type=checkbox]')) {
            if (wanted.includes(norm(r.labels?.[0]?.innerText || r.value))) { if (!r.checked) r.click(); hit++ }
          }
          if (!hit) return { ok: false, error: `opção "${a}" não existe em: ${q.label}` }
        }
      }
    }
    const before = document.body.innerText
    const submit = root.querySelector('button[type=submit], [data-apply]')
    if (!submit) return { ok: false, error: 'botão de envio do questionário não encontrado' }
    submit.click()
    return waitResult(before, true)
  }

  async function waitResult(before, afterQuestions) {
    for (let i = 0; i < 60; i++) {
      await sleep(250)
      const t = document.body.innerText
      if (SUCCESS.test(t) && !SUCCESS.test(before)) return { ok: true, evidence: (t.match(SUCCESS) || [])[0], answered: afterQuestions }
      if (!afterQuestions) { const q = readQuestions(); if (q) return { questionnaire: q } }
      if (LOGIN.test(t) && !LOGIN.test(before)) return { ok: false, needs: 'login', error: 'a Catho pediu login/cadastro' }
      if (!/\/vagas\//.test(location.pathname) && !/\/apply/.test(location.pathname)) return { ok: false, needs: 'redirect', error: `a Catho levou para ${location.pathname}` }
    }
    if (afterQuestions) {
      const invalid = [...document.querySelectorAll('#form-apply-kq [aria-invalid=true], #form-apply-kq [class*="error"]')].map((e) => e.innerText || e.name).filter(Boolean)
      return { ok: false, error: invalid.length ? `a Catho recusou: ${invalid.join('; ')}` : 'sem confirmação depois do questionário' }
    }
    return { ok: false, error: 'sem confirmação da Catho após o clique', after: document.body.innerText.slice(0, 600) }
  }

  async function apply(answers) {
    const pageText = () => document.body.innerText
    if (SUCCESS.test(pageText())) return { ok: true, already: true, evidence: (pageText().match(SUCCESS) || [])[0] }
    let btn = null
    for (let i = 0; i < 30; i++) { btn = document.querySelector('button[data-apply]') || [...document.querySelectorAll('button')].find((x) => /quero me candidatar/i.test(x.innerText)); if (btn) break; await sleep(300) }
    if (!btn) return { ok: false, error: 'botão "Quero me candidatar" não encontrado' }
    if (btn.disabled) return { ok: false, error: 'botão de candidatura desabilitado' }
    const before = pageText()
    btn.click()
    const r = await waitResult(before, false)
    if (!r.questionnaire) return r
    const { root, questions, unknownFormat } = r.questionnaire
    const missing = questions.filter((q) => answerFor(q, answers) == null)
    if (unknownFormat || missing.length) {
      ;(root.closest('[data-content-popup]') || document).querySelector('[data-modal-close], [aria-label=Fechar]')?.click()
      return { ok: false, needs: 'questionario', questions, missing: missing.map((q) => q.id), unknownFormat: !!unknownFormat }
    }
    return fillAndSubmit(root, questions, answers)
  }

  // Depois do envio a Catho oferece planos pagos ("Pule posições", "Destaque"): sempre recusa.
  async function dismissUpsell() {
    for (let i = 0; i < 12; i++) {
      await sleep(250)
      const no = [...document.querySelectorAll('button, a')].find((b) => visible(b) && /^(agora n[aã]o|n[aã]o, obrigad[oa]|fechar|pular)$/i.test(b.innerText.trim()) && !/pular na frente/i.test(b.innerText))
      if (no) { no.click(); return true }
    }
    return false
  }

  window.erCathoApply = apply
  chrome.runtime?.onMessage?.addListener((msg, _s, reply) => {
    if (msg?.type !== 'cathoapply:run') return
    apply(msg.answers).then(async (r) => { if (r.ok) r.upsellDismissed = await dismissUpsell(); reply(r) }, (e) => reply({ ok: false, error: String(e) }))
    return true
  })
})()
