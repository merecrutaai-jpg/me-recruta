// Ajustes aprovados no perfil do Indeed (profile.indeed.com/preferences).
// Só roda quando o app manda um passo aprovado pela pessoa. Cada ação abre o editor do Indeed,
// preenche e clica em "Salvar"; devolve o que ficou na página para conferência.
;(() => {
  if (window.__erIndeedProfile) return
  window.__erIndeedProfile = true
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
  const visible = (el) => !!el && el.getClientRects().length > 0
  async function waitFor(fn, ms = 8000) { for (let t = 0; t < ms; t += 250) { const v = fn(); if (v) return v; await sleep(250) } return null }
  const byLabel = (re) => [...document.querySelectorAll('button, [role=button], a')].find((b) => visible(b) && re.test(b.getAttribute('aria-label') || ''))
  const byText = (re) => [...document.querySelectorAll('button, [role=button], [role=radio], [role=option], label, a')].find((b) => visible(b) && re.test((b.innerText || '').trim()))
  function setVal(el, v) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  async function save() {
    const b = await waitFor(() => byText(/^salvar$/i))
    if (!b) return false
    b.click()
    await waitFor(() => !byText(/^salvar$/i), 8000)
    await sleep(1200)
    return true
  }
  // O editor abre fora do <main> (camada própria do Indeed).
  const TITLE_INPUT = 'input[aria-label*="cargos sugeridos" i], input[aria-label*="job title" i]'
  const summary = () => (document.querySelector('main') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 1500)

  async function typeTitle(input, title) {
    input.focus(); setVal(input, title)
    // Prefere a sugestão do próprio Indeed com o mesmo nome; senão fica o texto digitado.
    // (a lista de sugestões às vezes fica com a busca anterior: o valor digitado já vale)
    const opt = await waitFor(() => [...document.querySelectorAll('[role=option]')].find((o) => visible(o) && norm(o.innerText) === norm(title)), 2500)
    if (opt) opt.click()
    else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await sleep(500)
  }

  async function setTitles({ titles }) {
    const list = (titles || []).map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
    if (!list.length) return { ok: false, error: 'nenhum cargo' }
    const edit = byLabel(/^editar cargo$/i) || byLabel(/^adicionar cargo/i)
    if (!edit) return { ok: false, error: 'não achei o editor de cargos' }
    edit.click()
    await waitFor(() => document.querySelector(TITLE_INPUT))
    // Tira os cargos antigos que não estão na lista aprovada.
    for (const rm of [...document.querySelectorAll('[aria-label^="Remover "]')]) {
      const name = (rm.getAttribute('aria-label') || '').replace(/^Remover\s+/, '')
      if (!list.some((t) => norm(t) === norm(name))) { rm.click(); await sleep(400) }
    }
    const current = () => [...document.querySelectorAll(TITLE_INPUT)].map((i) => i.value).filter(Boolean)
    for (const t of list) {
      if (current().some((v) => norm(v) === norm(t))) continue
      let input = [...document.querySelectorAll(TITLE_INPUT)].find((i) => !i.value)
      if (!input) { const add = byText(/^adicionar outro$/i); if (!add) break; add.click(); input = await waitFor(() => [...document.querySelectorAll(TITLE_INPUT)].find((i) => !i.value)) }
      if (!input) break
      await typeTitle(input, t)
    }
    const filled = current()
    if (!(await save())) return { ok: false, error: 'não achei o botão Salvar' }
    return { ok: true, filled, page: summary() }
  }

  async function setRemote({ mode }) {
    const open = byLabel(/preferência de trabalho remoto/i)
    if (!open) return { ok: false, error: 'não achei a preferência de trabalho remoto' }
    open.click()
    const opt = await waitFor(() => byText(mode === 'remoto' ? /^apenas remoto$/i : /^apenas presencial ou h[ií]brido$/i))
    if (!opt) return { ok: false, error: 'opção não encontrada' }
    opt.click(); await sleep(400)
    if (!(await save())) return { ok: false, error: 'não achei o botão Salvar' }
    return { ok: true, page: summary() }
  }

  async function setSalary({ value }) {
    const v = String(value || '').replace(/\D/g, '')
    if (!v) return { ok: false, error: 'sem valor' }
    const open = byLabel(/^editar sal[aá]rio/i)
    if (!open) return { ok: false, error: 'não achei o editor de salário' }
    open.click()
    const input = await waitFor(() => [...document.querySelectorAll('input[type=text]')].find(visible))
    if (!input) return { ok: false, error: 'campo de salário não abriu' }
    setVal(input, Number(v).toLocaleString('pt-BR'))
    if (!(await save())) return { ok: false, error: 'não achei o botão Salvar' }
    return { ok: true, page: summary() }
  }

  const ACTIONS = { titles: setTitles, remote: setRemote, salary: setSalary }
  globalThis.chrome?.runtime?.onMessage?.addListener((msg, _s, reply) => {
    if (msg?.type !== 'indeedprofile:run') return
    const fn = ACTIONS[msg.action]
    if (!fn) { reply({ ok: false, error: 'ação desconhecida' }); return }
    fn(msg.data || {}).then(reply, (e) => reply({ ok: false, error: String(e) }))
    return true
  })
  window.erIndeedProfile = ACTIONS
})()
