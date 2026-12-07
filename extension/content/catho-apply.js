// Me Recruta — candidatura na Catho pelo botão "Quero me candidatar" da própria vaga.
// Para (sem responder nada) se aparecer questionário, login ou cadastro novo: a pessoa decide.
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const SUCCESS = /(candidatura (foi )?(realizada|enviada|efetuada|conclu[ií]da)|voc[eê] (j[aá] )?se candidatou|curr[ií]culo (foi )?enviado|cv enviado|enviamos seu curr[ií]culo|candidatado com sucesso|j[aá] se candidatou)/i
  const LOGIN = /(fa[cç]a login|entre na sua conta|crie sua conta|cadastre-se|criar conta|cadastro gratuito)/i

  const visibleDialogs = () => [...document.querySelectorAll('[role=dialog], [aria-modal=true], .modal, [class*="Modal"], [class*="modal"]')]
    .filter((d) => d.offsetParent !== null && d.innerText.trim().length > 0)

  function questionnaire() {
    for (const d of visibleDialogs()) {
      if (/pule posi|destaque|assine|plano|pagamento|pular na frente/i.test(d.innerText)) continue
      const fields = [...d.querySelectorAll('input:not([type=hidden]), textarea, select')].filter((f) => f.offsetParent !== null)
      if (fields.length) {
        const questions = [...d.querySelectorAll('label, legend, h3, h4, p')].map((x) => x.innerText.trim()).filter((t) => t && t.length < 300).slice(0, 15)
        return { questions, text: d.innerText.trim().slice(0, 1500) }
      }
    }
    return null
  }

  async function apply() {
    const pageText = () => document.body.innerText
    if (SUCCESS.test(pageText())) return { ok: true, already: true, evidence: (pageText().match(SUCCESS) || [])[0] }
    const btn = await (async () => { for (let i = 0; i < 30; i++) { const b = document.querySelector('button[data-apply]') || [...document.querySelectorAll('button')].find((x) => /quero me candidatar/i.test(x.innerText)); if (b) return b; await sleep(300) } return null })()
    if (!btn) return { ok: false, error: 'botão "Quero me candidatar" não encontrado' }
    if (btn.disabled) return { ok: false, error: 'botão de candidatura desabilitado' }
    const before = pageText()
    btn.click()
    for (let i = 0; i < 60; i++) { // até ~15s
      await sleep(250)
      const t = pageText()
      if (SUCCESS.test(t) && !SUCCESS.test(before)) return { ok: true, evidence: (t.match(SUCCESS) || [])[0] }
      const q = questionnaire()
      if (q) return { ok: false, needs: 'questionario', ...q }
      if (LOGIN.test(t) && !LOGIN.test(before)) return { ok: false, needs: 'login', error: 'a Catho pediu login/cadastro' }
      if (!/\/vagas\//.test(location.pathname)) return { ok: false, needs: 'redirect', error: `a Catho levou para ${location.pathname}` }
    }
    // Sem confirmação visível: confere se o botão mudou de estado.
    const b2 = document.querySelector('button[data-apply]')
    if (b2 && /candidatad|enviad/i.test(b2.innerText)) return { ok: true, evidence: b2.innerText.trim() }
    return { ok: false, error: 'sem confirmação da Catho após o clique', after: pageText().slice(0, 600) }
  }

  // Depois do envio a Catho oferece planos pagos ("Pule posições", "Destaque"): sempre recusa.
  async function dismissUpsell() {
    for (let i = 0; i < 12; i++) {
      await sleep(250)
      const no = [...document.querySelectorAll('button, a')].find((b) => b.offsetParent !== null && /^(agora n[aã]o|n[aã]o, obrigad[oa]|fechar|pular)$/i.test(b.innerText.trim()) && !/pular na frente/i.test(b.innerText))
      if (no) { no.click(); return true }
    }
    return false
  }

  window.erCathoApply = apply
  chrome.runtime?.onMessage?.addListener((msg, _s, reply) => {
    if (msg?.type !== 'cathoapply:run') return
    apply().then(async (r) => { if (r.ok) r.upsellDismissed = await dismissUpsell(); reply(r) }, (e) => reply({ ok: false, error: String(e) }))
    return true
  })
})()
