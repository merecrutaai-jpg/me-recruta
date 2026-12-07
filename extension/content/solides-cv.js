// Ajustes aprovados no currículo da Sólides (perfil.vagas.solides.com.br/curriculo).
// Cada ação abre o formulário da própria Sólides, preenche com o texto do currículo base e salva.
;(() => {
  if (window.__erSolidesCv) return
  window.__erSolidesCv = true
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
  const visible = (el) => !!el && el.getClientRects().length > 0
  async function waitFor(fn, ms = 8000) { for (let t = 0; t < ms; t += 250) { const v = fn(); if (v) return v; await sleep(250) } return null }
  const button = (root, re) => [...(root || document).querySelectorAll('button')].find((b) => visible(b) && re.test((b.innerText || '').trim()))
  const dialog = () => [...document.querySelectorAll('[role=dialog]')].find(visible)

  function setVal(el, v) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('blur', { bubbles: true }))
  }
  const field = (root, suffix) => root.querySelector(`[name$=".${suffix}"]`)
  function selectByText(sel, text) {
    const o = [...sel.options].find((x) => norm(x.text) === norm(text)) || [...sel.options].find((x) => norm(x.text).includes(norm(text)))
    if (!o) return false
    setVal(sel, o.value); return true
  }
  function setCheck(el, on) { if (el && el.checked !== on) el.click() }

  // Botão "Editar"/"Excluir" do cartão que contém o texto (menor bloco com um só botão daquele tipo).
  function cardButton(text, re) {
    for (const b of [...document.querySelectorAll('button')].filter((x) => visible(x) && re.test((x.innerText || '').trim()))) {
      let n = b, card = null
      while ((n = n.parentElement)) {
        if ([...n.querySelectorAll('button')].filter((x) => re.test((x.innerText || '').trim())).length > 1) break
        card = n
      }
      if (card && norm(card.innerText).includes(norm(text))) return b
    }
    return null
  }

  async function submitDialog(d, re) {
    const b = button(d, re)
    if (!b) return { ok: false, error: 'não achei o botão de salvar do formulário' }
    b.click()
    const closed = await waitFor(() => !dialog(), 8000)
    if (!closed) {
      const errs = [...d.querySelectorAll('[class*=error i], [role=alert], .Mui-error')].map((e) => e.innerText.trim()).filter(Boolean)
      return { ok: false, error: `a Sólides não aceitou${errs.length ? `: ${errs.slice(0, 3).join(' · ')}` : ''}` }
    }
    await sleep(800)
    return { ok: true }
  }

  async function about({ text }) {
    const ta = await waitFor(() => document.querySelector('textarea[name$="about"]'))
    if (!ta) return { ok: false, error: 'não achei o resumo profissional' }
    setVal(ta, String(text || '').slice(0, 5000))
    return { ok: true, needsPageSave: true }
  }

  async function fillExperience(d, x) {
    setVal(field(d, 'occupation'), x.role)
    setVal(field(d, 'company'), x.company)
    setVal(field(d, 'startDate'), x.start)
    setCheck(field(d, 'current'), !!x.current)
    await sleep(200)
    const end = field(d, 'endDate')
    if (end && !x.current) setVal(end, x.end)
    if (x.description != null && field(d, 'description')) setVal(field(d, 'description'), String(x.description).slice(0, 2000))
  }

  async function addExperience(x) {
    const add = button(document, /^adicionar experi[eê]ncia$/i)
    if (!add) return { ok: false, error: 'não achei "Adicionar experiência"' }
    add.click()
    const d = await waitFor(dialog)
    if (!d) return { ok: false, error: 'o formulário não abriu' }
    await fillExperience(d, x)
    return submitDialog(d, /^salvar experi/i)
  }

  async function editExperience(x) {
    const b = cardButton(x.company, /^editar$/i)
    if (!b) return { ok: false, error: `não achei a experiência ${x.company}` }
    b.click()
    const d = await waitFor(dialog)
    if (!d) return { ok: false, error: 'o formulário não abriu' }
    setVal(field(d, 'startDate'), x.start)
    setCheck(field(d, 'current'), !!x.current)
    await sleep(200)
    if (!x.current && field(d, 'endDate')) setVal(field(d, 'endDate'), x.end)
    return submitDialog(d, /^salvar experi/i)
  }

  async function deleteExperience(x) {
    const b = cardButton(x.company, /^excluir$/i)
    if (!b) return { ok: false, error: `não achei a experiência ${x.company}` }
    b.click()
    const d = await waitFor(dialog, 3000)
    if (d) { const yes = button(d, /^(excluir|sim|confirmar)/i); if (yes) { yes.click(); await waitFor(() => !dialog(), 6000) } }
    await sleep(800)
    return { ok: !cardButton(x.company, /^excluir$/i) }
  }

  async function addEducation(x) {
    const add = button(document, /^adicionar forma[cç][aã]o$/i)
    if (!add) return { ok: false, error: 'não achei "Adicionar formação"' }
    add.click()
    const d = await waitFor(dialog)
    if (!d) return { ok: false, error: 'o formulário não abriu' }
    setVal(field(d, 'course'), x.course)
    setVal(field(d, 'college'), x.college)
    if (!selectByText(field(d, 'level'), x.level)) return { ok: false, error: `nível “${x.level}” não existe na Sólides` }
    setVal(field(d, 'endDate'), x.endYear || '')
    return submitDialog(d, /^salvar forma/i)
  }

  async function editEducationYear(x) {
    const b = cardButton(x.course, /^editar$/i)
    if (!b) return { ok: false, error: `não achei a formação ${x.course}` }
    b.click()
    const d = await waitFor(dialog)
    if (!d) return { ok: false, error: 'o formulário não abriu' }
    setVal(field(d, 'endDate'), x.year)
    return submitDialog(d, /^salvar forma/i)
  }

  async function addCourse(x) {
    const add = button(document, /^adicionar curso/i)
    if (!add) return { ok: false, error: 'não achei "Adicionar curso ou certificação"' }
    add.click()
    const d = await waitFor(dialog)
    if (!d) return { ok: false, error: 'o formulário não abriu' }
    setVal(field(d, 'course'), x.course)
    setVal(field(d, 'college'), x.college)
    selectByText(field(d, 'level'), x.level || 'Curso')
    setVal(field(d, 'endDate'), x.endYear || '')
    return submitDialog(d, /^salvar$/i)
  }

  // Aba Habilidades: remove um idioma (o bloco do idioma tem o botão "Remover idioma").
  async function removeLanguage({ language }) {
    const lab = await waitFor(() => [...document.querySelectorAll('label')].find((l) => norm(l.innerText) === norm(language)))
    if (!lab) return { ok: true, already: true }
    let n = lab, block = null
    while ((n = n.parentElement)) { if ([...n.querySelectorAll('button')].filter((b) => /^remover idioma$/i.test(b.innerText.trim())).length === 1) block = n; else if (block) break }
    const rm = block && button(block, /^remover idioma$/i)
    if (!rm) return { ok: false, error: 'não achei "Remover idioma"' }
    rm.click(); await sleep(1200)
    const d = dialog(); if (d) { const y = button(d, /^(remover|sim|confirmar|excluir)/i); if (y) { y.click(); await sleep(1200) } }
    return { ok: ![...document.querySelectorAll('label')].some((l) => norm(l.innerText) === norm(language)), needsPageSave: true }
  }

  // Botão da página: grava o currículo inteiro (o resumo só vale depois dele).
  async function savePage() {
    const b = button(document, /^salvar curr[ií]culo$/i)
    if (!b) return { ok: false, error: 'não achei "Salvar currículo"' }
    b.click()
    await sleep(3000)
    return { ok: true, text: document.body.innerText.slice(0, 300) }
  }

  const ACTIONS = { removeLanguage, about, addExperience, editExperience, deleteExperience, addEducation, editEducationYear, addCourse, savePage }
  globalThis.chrome?.runtime?.onMessage?.addListener((msg, _s, reply) => {
    if (msg?.type !== 'solidescv:run') return
    const fn = ACTIONS[msg.action]
    if (!fn) { reply({ ok: false, error: 'ação desconhecida' }); return }
    fn(msg.data || {}).then(reply, (e) => reply({ ok: false, error: String(e) }))
    return true
  })
  window.erSolidesCv = ACTIONS
})()
