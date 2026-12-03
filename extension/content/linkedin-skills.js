// Competências do LinkedIn (layout dez/2026): leitura da lista completa e operações
// de adicionar/excluir, executadas SÓ quando o usuário aprova no painel do Me Recruta.
/* eslint-disable no-unused-vars */
const erSleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function erWaitFor(fn, timeout = 10000, step = 250) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeout) {
    const v = fn()
    if (v) return v
    await erSleep(step)
  }
  return null
}

const ER_EDIT_LABEL = /^(Editar|Edit)\s+(.+?)\s+(competência|skill)$/i

function erSkillLinks() {
  return [...document.querySelectorAll('main a[aria-label]')]
    .map((a) => ({ a, m: (a.getAttribute('aria-label') || '').match(ER_EDIT_LABEL) }))
    .filter((x) => x.m && /\/details\/skills\/edit\/forms\/\d+/.test(x.a.getAttribute('href') || ''))
}

// Rola a lista até não aparecerem novas competências.
async function erReadAllSkills() {
  await erWaitFor(() => erSkillLinks().length, 15000)
  let n = 0, stable = 0
  for (let i = 0; i < 60 && stable < 5; i++) {
    const links = erSkillLinks()
    links[links.length - 1]?.a.scrollIntoView({ block: 'end' })
    await erSleep(700)
    const c = erSkillLinks().length
    if (c === n) stable++
    else { stable = 0; n = c }
  }
  const seen = new Set()
  return erSkillLinks().map(({ a, m }) => ({ name: m[2].trim(), editUrl: new URL(a.getAttribute('href'), location.origin).href }))
    .filter((s) => (seen.has(s.name.toLowerCase()) ? false : seen.add(s.name.toLowerCase())))
}

function erSetInput(el, value) {
  el.focus()
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: value.slice(-1) || 'a' }))
}

function erButtonByText(re, root = document) {
  return [...root.querySelectorAll('button, [role=button]')].find((b) => re.test((b.textContent || '').trim()) && !b.disabled)
}

const erNorm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

// Página /details/skills/edit/forms/new/
async function erAddSkill(name, roles = []) {
  if (/número máximo|maximum number/i.test(document.body.innerText) && !document.querySelector('input[placeholder^="Competência"], input[placeholder^="Skill"]')) {
    return { ok: false, error: 'limite de 100 competências' }
  }
  const input = await erWaitFor(() => document.querySelector('input[placeholder^="Competência"], input[placeholder^="Skill"], input[aria-autocomplete="list"]'), 12000)
  if (!input) return { ok: false, error: 'formulário de adicionar não abriu' }
  erSetInput(input, name)
  const opt = await erWaitFor(() => {
    const opts = [...document.querySelectorAll('[role=option]')]
    if (!opts.length) return null
    return opts.find((o) => erNorm(o.textContent) === erNorm(name)) || opts[0]
  }, 8000)
  if (!opt) return { ok: false, error: 'LinkedIn não sugeriu essa competência' }
  const picked = opt.textContent.trim()
  opt.click()
  await erSleep(800)
  // Liga a competência às experiências indicadas (caixas "Nos diga onde você usa").
  for (const role of roles) {
    const box = [...document.querySelectorAll('input[type=checkbox]')].find((c) => {
      const label = (c.id && document.querySelector(`label[for="${CSS.escape(c.id)}"]`)) || c.closest('label') || c.parentElement
      return label && erNorm(label.textContent).includes(erNorm(role))
    })
    if (box && !box.checked) { box.click(); await erSleep(200) }
  }
  const save = erButtonByText(/^(Salvar|Save)$/)
  if (!save) return { ok: false, error: 'botão Salvar não encontrado' }
  save.click()
  const closed = await erWaitFor(() => !/\/edit\/forms\/new/.test(location.pathname) || !document.querySelector('input[placeholder^="Competência"], input[placeholder^="Skill"]'), 10000)
  return closed ? { ok: true, picked } : { ok: false, error: 'o LinkedIn não confirmou o salvamento' }
}

// Página /details/skills/edit/forms/<id>/
async function erDeleteSkill(name) {
  const title = await erWaitFor(() => [...document.querySelectorAll('h2, h1')].find((h) => /^(Editar|Edit)\s/.test(h.textContent.trim())), 12000)
  if (!title) return { ok: false, error: 'formulário de edição não abriu' }
  if (name && !erNorm(title.textContent).includes(erNorm(name))) return { ok: false, error: `a página abriu outra competência (${title.textContent.trim()})` }
  const del = erButtonByText(/^(Exclua a competência|Excluir competência|Delete skill)$/i)
  if (!del) return { ok: false, error: 'opção de excluir não encontrada' }
  del.click()
  const confirm = await erWaitFor(() => erButtonByText(/^(Excluir|Delete|Sim, excluir|Yes, delete)$/i), 6000)
  if (confirm) confirm.click()
  const gone = await erWaitFor(() => !/\/edit\/forms\/\d+/.test(location.pathname) || !erButtonByText(/^(Exclua a competência|Delete skill)$/i), 10000)
  return gone ? { ok: true } : { ok: false, error: 'o LinkedIn não confirmou a exclusão' }
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg?.type?.startsWith('liskills:')) return
  ;(async () => {
    if (msg.type === 'liskills:read') return { skills: await erReadAllSkills() }
    if (msg.type === 'liskills:add') return erAddSkill(msg.name, msg.roles || [])
    if (msg.type === 'liskills:delete') return erDeleteSkill(msg.name)
    return null
  })().then(reply).catch((e) => reply({ ok: false, error: String(e?.message || e) }))
  return true
})
