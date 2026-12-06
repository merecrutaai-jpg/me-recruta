// Me Recruta — edição do currículo na Catho pelos próprios formulários do site
// (sem chamar API com o token do usuário). Cada função age na página aberta.
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

  async function waitFor(fn, ms = 10000) {
    const t0 = Date.now()
    while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(200) }
    return null
  }

  // Campo controlado pelo React: usa o setter nativo e dispara os eventos.
  function setValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    el.dispatchEvent(new Event('blur', { bubbles: true }))
  }
  const field = (cy) => document.querySelector(`[data-cy="${cy}"]`)
  const button = (re, root = document) => [...root.querySelectorAll('button')].find((b) => re.test(b.innerText.trim()) || re.test(b.title || ''))
  const closeSuggest = () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

  async function confirmDialog() {
    const dlg = await waitFor(() => [...document.querySelectorAll('div')].filter((d) => /tem certeza/i.test(d.innerText) && d.querySelectorAll('button').length >= 2).pop(), 4000)
    if (!dlg) return false
    const ok = [...dlg.querySelectorAll('button')].find((b) => /confirmar/i.test(b.title) || /^excluir$/i.test(b.innerText.trim()))
    ok?.click()
    return !!ok
  }

  async function saved(prevUrl) {
    // Ao salvar, a Catho volta para /curriculo/<id>.
    return !!(await waitFor(() => location.href !== prevUrl && /\/curriculo\/\d+\/?$/.test(location.pathname), 10000))
  }

  // ---------- Leitura ----------
  function readResume() {
    const id = (location.pathname.match(/\/curriculo\/(\d+)/) || [])[1]
    const text = document.body.innerText
    const links = (re) => [...document.querySelectorAll('a[href]')].filter((a) => re.test(a.getAttribute('href')))
    const blockOf = (a) => { let n = a; for (let i = 0; i < 6 && n; i++) { n = n.parentElement; if (n && n.innerText.length > 40) break } return n?.innerText || '' }
    const pick = (re) => (text.match(re) || [])[1]?.trim() || ''
    return {
      id,
      goal: pick(/Cargo de interesse\s*\n+([^\n]+)/),
      salary: pick(/Pretens[aã]o salarial\s*\n+([^\n]+)/),
      experiences: links(/experiencia-profissional\/\d+/).map((a) => {
        const t = blockOf(a)
        return { editUrl: a.href, role: (t.match(/Cargo\s*\n+([^\n]+?)\s*-?\s*\n/) || [])[1]?.trim() || '', company: (t.match(/Empresa\s*\n+([^\n]+)/) || [])[1]?.trim() || '' }
      }),
      educations: links(/\/formacao\/\d+/).map((a) => {
        const t = blockOf(a)
        return { editUrl: a.href, course: (t.match(/Nome do curso\s*\n+([^\n]+?)\s*-?\s*\n/) || [])[1]?.trim() || '', school: (t.match(/Institui[cç][aã]o\s*\n+([^\n]+)/) || [])[1]?.trim() || '' }
      }),
      languages: links(/\/idiomas\/\d+/).map((a) => ({ editUrl: a.href, label: (a.parentElement?.innerText || '').replace(/Editar/g, '').trim() })),
      additional: pick(/Informa[cç][oõ]es adicionais\s*\n+([\s\S]*?)\n+editar informa/i),
      summary: pick(/Resumo das qualifica[cç][oõ]es\s*\n+([\s\S]*?)\n+editar resumo/i),
      percent: pick(/([\d.,]+%)\s*\n*preenchido/),
    }
  }

  // ---------- Ações (cada uma começa na página certa) ----------
  async function setGoal({ goal, salaryLabel }) {
    const input = await waitFor(() => document.querySelector('#goal'))
    if (!input) return { ok: false, error: 'formulário de objetivo não encontrado' }
    if (goal) { setValue(input, goal); await sleep(400); closeSuggest() }
    if (salaryLabel) {
      const sel = document.querySelector('#salaryRange')
      const opt = [...sel.options].find((o) => norm(o.textContent) === norm(salaryLabel))
      if (opt) setValue(sel, opt.value)
    }
    const prev = location.href
    button(/salvar/i, input.form).click()
    return { ok: await saved(prev) }
  }

  async function fillExperience({ role, company, current, start, end, description }) {
    const r = await waitFor(() => field('cv-role'))
    if (!r) return { ok: false, error: 'formulário de experiência não encontrado' }
    setValue(r, role); await sleep(300); closeSuggest()
    setValue(field('cv-company'), company); await sleep(300); closeSuggest()
    const cur = field('cv-currentJob')
    if (!!current !== cur.checked) { cur.click(); await sleep(300) }
    setValue(field('cv-dateInit'), start)
    if (!current && field('cv-dateEnd')) setValue(field('cv-dateEnd'), end)
    if (description) setValue(field('cv-description'), description.slice(0, 3000))
    await sleep(300)
    const prev = location.href
    field('cv-btn-save').click()
    const ok = await saved(prev)
    return ok ? { ok } : { ok, error: [...document.querySelectorAll('[aria-invalid=true]')].map((e) => e.id).join(', ') || 'não salvou' }
  }

  async function deleteHere(expect) {
    // Só exclui se a página aberta for o item esperado (proteção contra excluir o item errado).
    await waitFor(() => field('cv-btn-delete') || button(/^excluir$/i))
    const vals = [...document.querySelectorAll('form input[type=text], form select')].map((e) => norm(e.value || e.selectedOptions?.[0]?.textContent))
    if (expect && !vals.some((v) => v.includes(norm(expect)))) return { ok: false, error: `a página não é de "${expect}"` }
    const del = field('cv-btn-delete') || button(/^excluir$/i)
    if (!del) return { ok: false, error: 'botão Excluir não encontrado' }
    const prev = location.href
    del.click()
    if (!(await confirmDialog())) return { ok: false, error: 'confirmação não apareceu' }
    return { ok: await saved(prev) }
  }

  // Formulários de formação, idioma e textos: preenche por rótulo.
  function byLabel(re, root = document) {
    const lab = [...root.querySelectorAll('label')].find((l) => re.test(l.innerText))
    return lab ? (lab.htmlFor && document.getElementById(lab.htmlFor)) || lab.parentElement.querySelector('input,select,textarea') : null
  }
  async function fillForm(values) {
    const form = await waitFor(() => document.querySelector('form'))
    if (!form) return { ok: false, error: 'formulário não encontrado' }
    for (const [label, value] of values) {
      const el = byLabel(new RegExp(label, 'i'), form)
      if (!el) return { ok: false, error: `campo "${label}" não encontrado` }
      if (el.tagName === 'SELECT') {
        const opt = [...el.options].find((o) => norm(o.textContent) === norm(value)) || [...el.options].find((o) => norm(o.textContent).includes(norm(value)))
        if (!opt) return { ok: false, error: `opção "${value}" não existe em "${label}"` }
        setValue(el, opt.value)
      } else if (el.type === 'checkbox') {
        if (!!value !== el.checked) el.click()
      } else { setValue(el, value); await sleep(250); closeSuggest() }
      await sleep(250)
    }
    const prev = location.href
    button(/salvar/i, form).click()
    const ok = await saved(prev)
    return ok ? { ok } : { ok, error: [...form.querySelectorAll('[aria-invalid=true]')].map((e) => e.id || e.name).join(', ') || 'não salvou' }
  }

  async function openSection(re) {
    // Na página do currículo, clica em "adicionar …"/"editar …" da seção.
    const b = await waitFor(() => button(re))
    if (!b) return false
    b.click(); await sleep(1500); return true
  }

  window.erCatho = { readResume, setGoal, fillExperience, deleteHere, fillForm, openSection, describeForm }

  function describeForm() {
    const form = document.querySelector('form')
    if (!form) return null
    return [...form.querySelectorAll('label')].map((l) => {
      const el = (l.htmlFor && document.getElementById(l.htmlFor)) || l.parentElement.querySelector('input,select,textarea,button')
      return { label: l.innerText.replace(/\s*\*\s*$/, '').trim(), tag: el?.tagName, type: el?.type, value: el?.value, options: el?.tagName === 'SELECT' ? [...el.options].map((o) => o.textContent.trim()) : undefined }
    })
  }

  chrome.runtime?.onMessage?.addListener((msg, _s, reply) => {
    if (!msg?.type?.startsWith('catho:')) return
    const fn = { 'catho:read': async () => { await waitFor(() => /Objetivo profissional/.test(document.body.innerText) && document.querySelector('a[href*="/formacao/"], a[href*="experiencia-profissional/"], button'), 12000); await sleep(800); return readResume() }, 'catho:goal': () => setGoal(msg.data), 'catho:exp': () => fillExperience(msg.data),
      'catho:delete': () => deleteHere(msg.data?.expect), 'catho:form': () => fillForm(msg.data.values), 'catho:open': () => openSection(new RegExp(msg.data.re, 'i')),
      'catho:describe': () => describeForm() }[msg.type]
    Promise.resolve(fn ? fn() : { ok: false, error: 'ação desconhecida' }).then(reply, (e) => reply({ ok: false, error: String(e) }))
    return true
  })
})()
