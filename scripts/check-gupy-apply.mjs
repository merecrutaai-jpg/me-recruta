// Verificação da candidatura automática da Gupy (07/12/2026).
// Roda com `node scripts/check-gupy-apply.mjs`. Não precisa de navegador
// nem de rede: testa o finder da extensão e o content script com mocks
// (vm), e o conteúdo dos arquivos alterados.
//
// Calibração: botão "Candidatar-se" (cabeçalho fixo e rodapé) e tela de
// login calibrados numa vaga pública em 07/12/2026, sem login. As telas
// atrás do login (perguntas, seleção do currículo, texto exato de
// confirmação) NÃO estão calibradas — o script marca SENT como não
// calibrado e o PR registra que o merge aguarda uma sessão ao vivo com a
// usuária logada na Gupy.
//
// Negativos incluídos: URL de outra plataforma não casa com APPLY_URL da
// Gupy; vaga já enviada não volta no finder; página de login não avança;
// vaga com teste não é enviada; sem o botão "Candidatar-se" o script para
// com erro (nunca envia às cegas).
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { AUTO_PLATFORMS } from '../src/autoApply.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

const bg = file('extension/background.js')
const gupyJs = file('extension/content/gupy-apply.js')
const manifest = JSON.parse(file('extension/manifest.json'))
const applyQueue = file('src/ApplyQueue.jsx')

// Avalia um literal do arquivo (ex.: a linha `const APPLY_URL = {...}`)
// num contexto isolado e devolve o valor — testa o regex real do arquivo,
// não uma cópia colada no teste.
function evalLiteral(source, declName) {
  const line = source.split('\n').find((l) => l.includes(`const ${declName} =`))
  const ctx = vm.createContext({})
  return vm.runInContext(`${line}\n${declName}`, ctx)
}

// 1. Fiação estática.
check('finder da Gupy presente em FINDERS', /gupy: findGupyJobs/.test(bg) && /async function findGupyJobs\(roles, modes, limit\)/.test(bg))
check('finder da Gupy usa a API pública do portal', /portal\.gupy\.io\/api\/job-search\/jobs\?jobName=/.test(bg))
check('finder da Gupy respeita vagas já enviadas', /findGupyJobs[\s\S]*?applied\.has\(cvKey\(x\.jobUrl\)\)/.test(bg))
const APPLY_URL = evalLiteral(bg, 'APPLY_URL')
check('APPLY_URL da Gupy casa com a URL calibrada', APPLY_URL.gupy.test('https://deliverit.gupy.io/job/eyJqb2JJZCI6MTI5OTk4MDksInNvdXJjZSI6Imd1cHlfcG9ydGFsIn0=?jobBoardSource=gupy_portal'))
check('APPLY_URL da Gupy NÃO casa com outra plataforma (negativo)', !APPLY_URL.gupy.test('https://vagas.solides.com.br/vaga/123') && !APPLY_URL.gupy.test('https://www.catho.com.br/vagas/dev/1/'))
const APPLY_MSG = evalLiteral(bg, 'APPLY_MSG')
check('APPLY_MSG da Gupy é gupyapply:run', APPLY_MSG.gupy === 'gupyapply:run')
check('sendToTab descreve o pedido da Gupy', /'gupyapply:run': 'candidatar na Gupy'/.test(bg))
check('autoCfgBg tem padrão da Gupy (5/dia)', /gupy: \{ on: true, limit: 5 \}/.test(bg))
const gupyAuto = AUTO_PLATFORMS.find((p) => p.id === 'gupy')
check('Gupy em AUTO_PLATFORMS com ready: true e limite 5/dia', !!gupyAuto && gupyAuto.ready === true && gupyAuto.limit === 5, JSON.stringify(gupyAuto))
const gupyEntry = (manifest.content_scripts || []).find((e) => (e.js || []).includes('content/gupy-apply.js'))
check('manifest registra gupy-apply.js na página da vaga e no fluxo de candidatura', !!gupyEntry && (gupyEntry.matches || []).includes('https://*.gupy.io/job/*') && (gupyEntry.matches || []).includes('https://*.gupy.io/candidates/*'), JSON.stringify(gupyEntry?.matches))
const AUTO = evalLiteral(applyQueue, 'AUTO')
check('lote manual (ApplyQueue AUTO) inclui a Gupy', AUTO.gupy.test('https://deliverit.gupy.io/job/abc'))
const sq = file('extension/server-queue.js')
check('fila do servidor (SENDABLE) inclui a Gupy', /const SENDABLE = \[[^\]]*'gupy'[^\]]*\]/.test(sq))
check('fila do servidor (SENDABLE) continua sem Glassdoor', !/const SENDABLE = \[[^\]]*'glassdoor'[^\]]*\]/.test(sq))
check('failureCodeFor mapeia teste para código próprio', /if \(r\.needs === 'teste'\) return \{ code: 'teste'/.test(sq))

// 2. O content script: proteções.
check('script para em login (needs login)', /needs: 'login'/.test(gupyJs) && /não logado na Gupy/.test(gupyJs))
check('script para em teste (needs teste, nunca resolve)', /needs: 'teste'/.test(gupyJs) && /não faz testes/.test(gupyJs))
check('script para em verificação (needs verificacao)', /needs: 'verificacao'/.test(gupyJs))
check('script devolve questionário sem enviar', /needs: 'questionario'/.test(gupyJs))
check('script só marca enviada ao detectar confirmação', /if \(SENT\.test\(text\)\) return \{ ok: true/.test(gupyJs))
check('script detecta candidatura já feita (already)', /ALREADY\.test\(text\)/.test(gupyJs) && /already: true/.test(gupyJs))
check('script clica em "Candidatar-se" (texto calibrado)', /btn\(\/\^candidatar-se\$\/i\)/.test(gupyJs))
check('script não tenta logar sozinho (só fetch do anexo)', (gupyJs.match(/fetch\(/g) || []).length === 1 && /fetch\(file\.dataUrl\)/.test(gupyJs))
check('confirmação marcada como NÃO CALIBRADA no código', /NÃO CALIBRADO/.test(gupyJs))
check('script tem guarda de reentrância', /let running = null/.test(gupyJs) && /if \(!running\) running = apply\(/.test(gupyJs))
check('script respeita dryRun antes de enviar', /if \(submit && dryRun\) return \{ ok: false, dry: true/.test(gupyJs))

// 3. Funcional: o finder da Gupy (background.js em vm, chrome falsificado).
const store = new Map()
const chromeMock = {
  storage: {
    local: {
      get: async (k) => {
        const o = {}
        if (typeof k === 'string') { if (store.has(k)) o[k] = store.get(k) }
        else if (Array.isArray(k)) { for (const key of k) if (store.has(key)) o[key] = store.get(key) }
        else if (k && typeof k === 'object') { for (const key of Object.keys(k)) o[key] = store.has(key) ? store.get(key) : k[key] }
        return o
      },
      set: async (o) => { for (const [k, v] of Object.entries(o)) store.set(k, v) },
    },
  },
  tabs: {
    create: async () => { throw new Error('tabs.create não mockado') },
    update: async () => {}, remove: async () => {}, query: async () => [],
    sendMessage: async () => { throw new Error('sendMessage não mockado') },
    onUpdated: { addListener: () => {}, removeListener: () => {} },
  },
  scripting: { executeScript: async () => { throw new Error('executeScript não mockado') } },
  runtime: {
    onInstalled: { addListener: () => {} }, onStartup: { addListener: () => {} },
    onMessage: { addListener: () => {} },
    sendMessage: async () => { throw new Error('sendMessage não mockado') },
  },
  alarms: { onAlarm: { addListener: () => {} }, create: () => {} },
  notifications: { onClicked: { addListener: () => {} } },
  cookies: { onChanged: { addListener: () => {} } },
}
const gupyApiData = [
  { name: 'Desenvolvedor Backend Sênior', careerPageName: 'Deliver IT', jobUrl: 'https://deliverit.gupy.io/job/eyJqb2JJZCI6MTI5OTk4MDksInNvdXJjZSI6Imd1cHlfcG9ydGFsIn0=', city: 'São Paulo', state: 'SP', workplaceType: 'remote', publishedDate: '2026-12-07', type: 'Efetivo' },
  { name: 'Analista de Suporte Júnior', careerPageName: 'Suporte SA', jobUrl: 'https://suportesa.gupy.io/job/abc123', city: 'São Paulo', state: 'SP', workplaceType: 'remote', publishedDate: '2026-12-07', type: 'Efetivo' },
]
const fetchUrls = []
const bgSandbox = { console, URL, chrome: chromeMock, fetch: async (url) => { fetchUrls.push(String(url)); return { json: async () => ({ data: gupyApiData }) } }, setTimeout: (fn) => { fn(); return 0 }, clearTimeout: () => {} }
bgSandbox.self = bgSandbox
bgSandbox.importScripts = (...files) => { for (const f of files) vm.runInContext(readFileSync(new URL(`../extension/${f}`, import.meta.url), 'utf-8'), bgSandbox) }
vm.createContext(bgSandbox)
vm.runInContext(file('extension/background.js'), bgSandbox)
store.set('jobs', [{ url: 'https://suportesa.gupy.io/job/abc123', appliedAt: '2026-12-07T00:00:00Z' }])
const found = await bgSandbox.findGupyJobs(['Desenvolvedor Backend'], [], 5)
check('finder: devolve a vaga da Gupy no formato dos demais finders', found.length === 1 && found[0].platform === 'gupy' && found[0].url === gupyApiData[0].jobUrl && found[0].title === 'Desenvolvedor Backend Sênior' && found[0].company === 'Deliver IT', JSON.stringify(found))
check('finder: URL devolvida casa com APPLY_URL', found.length === 1 && APPLY_URL.gupy.test(found[0].url))
check('finder: título fora do cargo é descartado (negativo)', !found.some((f) => /Suporte/.test(f.title)))
check('finder: vaga já enviada não volta (negativo)', !found.some((f) => f.url === 'https://suportesa.gupy.io/job/abc123'))
fetchUrls.length = 0
await bgSandbox.findGupyJobs(['Desenvolvedor Backend'], ['remoto'], 5)
check('finder: modalidade remota filtra na API (workplaceType=remote)', fetchUrls.some((u) => /workplaceType=remote/.test(u)), fetchUrls.join(' | '))

// 4. Funcional: o content script com DOM falsificado.
function matchSimple(el, part) {
  const notM = part.match(/:not\(([^)]+)\)$/)
  let not = null
  if (notM) { not = notM[1]; part = part.slice(0, notM.index) }
  if (not && matchSimple(el, not)) return false
  const m = part.match(/^([a-zA-Z][a-zA-Z0-9]*)?((?:\[[^\]]+\])*)$/)
  if (!m) return false
  const [, tag, attrsPart] = m
  if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false
  const attrRe = /\[([a-zA-Z-]+)(?:([*~^$]?=)"?([^"\]]*)"?\s*i?)?\]/g
  let am
  while ((am = attrRe.exec(attrsPart))) {
    const [, name, op, val] = am
    const actual = name === 'type' ? (el.type || '') : name === 'disabled' ? (el.disabled ? '' : null) : (el._attrs[name] ?? null)
    if (!op) { if (actual == null || actual === '') return false }
    else if (op === '=') { if (actual !== val) return false }
    else if (op === '*=') { if (actual == null || !String(actual).toLowerCase().includes(String(val).toLowerCase())) return false }
    else return false
  }
  return true
}
const matches = (el, sel) => String(sel).split(',').map((s) => s.trim()).some((part) => matchSimple(el, part))
class El {
  constructor({ tag = 'div', text = '', type = '', value = '', checked = false, disabled = false, visible = true, attrs = {}, children = [], options = [], onClick = null } = {}) {
    this.tagName = tag.toUpperCase()
    this._text = text
    this.type = type
    this._value = value
    this.checked = checked
    this.disabled = disabled
    this._visible = visible
    this._attrs = attrs
    this.children = children
    this.options = options
    this._onClick = onClick
    this.labels = []
    this.parentElement = null
    for (const c of children) c.parentElement = this
  }
  get value() { return this._value }
  set value(v) { this._value = v }
  get innerText() {
    if (this.children.length) return this.children.map((c) => c.innerText).filter(Boolean).join('\n')
    return this._text
  }
  set innerText(v) { this._text = v; this.children = [] }
  get offsetParent() { return this._visible ? (this.parentElement || this) : null }
  getAttribute(n) { return this._attrs[n] ?? null }
  setAttribute(n, v) { this._attrs[n] = v }
  closest(sel) { let n = this; while (n) { if (matches(n, sel)) return n; n = n.parentElement } return null }
  click() { if (this._onClick) this._onClick() }
  dispatchEvent() { return true }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null }
  querySelectorAll(sel) {
    const out = []
    const walk = (el) => { for (const c of el.children) { if (matches(c, sel)) out.push(c); walk(c) } }
    walk(this)
    return out
  }
}
const bodyEl = new El({ tag: 'body' })
const mainEl = new El({ tag: 'main' })
bodyEl.children = [mainEl]; mainEl.parentElement = bodyEl
const locationStub = { pathname: '/job/abc', href: 'https://deliverit.gupy.io/job/abc' }
const documentStub = {
  body: bodyEl,
  querySelector: (sel) => (sel === 'main' ? mainEl : bodyEl.querySelector(sel)),
  querySelectorAll: (sel) => bodyEl.querySelectorAll(sel),
  getElementById: (id) => {
    let foundEl = null
    const walk = (el) => { if (foundEl) return; if (el._attrs.id === id) { foundEl = el; return }; for (const c of el.children) walk(c) }
    walk(bodyEl)
    return foundEl
  },
}
let gupyListener = null
const gupySandbox = {
  console, URL, location: locationStub, document: documentStub,
  setTimeout: (fn) => { fn(); return 0 }, clearTimeout: () => {},
  fetch: async () => ({ blob: async () => ({}) }),
  Event: class Event { constructor() {} },
  DataTransfer: class { constructor() { this.items = { add: () => {} }; this.files = [] } },
  File: class { constructor(parts, name, opts) { this.name = name; this.type = opts?.type } },
  chrome: { runtime: { onMessage: { addListener: (fn) => { gupyListener = fn } } } },
}
gupySandbox.window = gupySandbox
gupySandbox.HTMLInputElement = El
gupySandbox.HTMLTextAreaElement = El
gupySandbox.HTMLSelectElement = El
vm.createContext(gupySandbox)
vm.runInContext(file('extension/content/gupy-apply.js'), gupySandbox)
const runGupy = (answers) => new Promise((resolve) => { gupyListener({ type: 'gupyapply:run', answers, cv: null }, {}, resolve) })
function setMain(children) { mainEl.children = children; for (const c of children) c.parentElement = mainEl }

// Cenário A: página de login → para sem enviar (negativo).
locationStub.pathname = '/candidates/signin'
setMain([
  new El({ tag: 'h1', text: 'Entrar com sua conta' }),
  new El({ tag: 'input', type: 'email', attrs: { placeholder: 'E-mail ou CPF' } }),
  new El({ tag: 'input', type: 'password' }),
])
const rLogin = await runGupy({ byId: {}, bank: {} })
check('funcional: sem login, para com needs login e não envia', rLogin.ok === false && rLogin.needs === 'login' && /não logado na Gupy/.test(rLogin.error || ''), JSON.stringify(rLogin))

// Cenário B: vaga → candidatura → pergunta respondida pelo banco → confirmação.
const confirmEl = new El({ tag: 'h1', text: 'Candidatura enviada com sucesso!' })
const whyLabel = new El({ tag: 'label', text: 'Por que você quer esta vaga? *' })
const whyField = new El({ tag: 'input', type: 'text', value: '' })
whyField.required = true
whyField.labels = [whyLabel]
const submitBtn = new El({ tag: 'button', text: 'Enviar candidatura', onClick: () => setMain([confirmEl]) })
const applyBtn = new El({ tag: 'button', text: 'Candidatar-se', onClick: () => {
  locationStub.pathname = '/candidates/jobs/12999809/apply'
  setMain([new El({ tag: 'h2', text: 'Candidatura' }), whyLabel, whyField, submitBtn])
} })
locationStub.pathname = '/job/eyJqb2JJZCI6MTI5OTk4MDksInNvdXJjZSI6Imd1cHlfcG9ydGFsIn0='
setMain([new El({ tag: 'h1', text: 'Desenvolvedor Backend Sênior - NodeJS/Java/Python' }), applyBtn])
const rOk = await runGupy({ byId: {}, bank: { 'por que voce quer esta vaga': 'Quero crescer como desenvolvedora backend.' } })
check('funcional: vaga → candidatura com resposta do banco → enviada', rOk.ok === true && /Candidatura enviada/.test(rOk.evidence || '') && whyField.value === 'Quero crescer como desenvolvedora backend.', JSON.stringify(rOk))

// Cenário C: pergunta sem resposta no banco → devolve questionário, não envia.
const whyField2 = new El({ tag: 'input', type: 'text', value: '' })
whyField2.required = true
whyField2.labels = [new El({ tag: 'label', text: 'Por que você quer esta vaga? *' })]
locationStub.pathname = '/candidates/jobs/12999809/apply'
setMain([new El({ tag: 'h2', text: 'Candidatura' }), whyField2.labels[0], whyField2, new El({ tag: 'button', text: 'Enviar candidatura' })])
const rQ = await runGupy({ byId: {}, bank: {} })
check('funcional: pergunta sem resposta vira questionário, sem enviar', rQ.ok === false && rQ.needs === 'questionario' && (rQ.questions || []).length === 1 && (rQ.missing || []).includes('por que voce quer esta vaga'), JSON.stringify(rQ))

// Cenário D: teste no fluxo → para e chama a usuária (negativo).
locationStub.pathname = '/candidates/jobs/12999809/apply'
setMain([
  new El({ tag: 'h2', text: 'Etapa: Teste' }),
  new El({ tag: 'p', text: 'Você precisa fazer o teste de fit cultural para continuar.' }),
  new El({ tag: 'button', text: 'Iniciar teste' }),
])
const rTest = await runGupy({ byId: {}, bank: {} })
check('funcional: teste no fluxo para com needs teste e não envia', rTest.ok === false && rTest.needs === 'teste' && /não faz testes/.test(rTest.error || ''), JSON.stringify(rTest))

// Cenário E: já candidatado → ok com already, sem reenviar.
locationStub.pathname = '/job/abc'
setMain([new El({ tag: 'h1', text: 'Desenvolvedor Backend Sênior' }), new El({ tag: 'p', text: 'Você já se candidatou a esta vaga.' })])
const rAlready = await runGupy({ byId: {}, bank: {} })
check('funcional: já candidatado volta ok/already sem reenviar', rAlready.ok === true && rAlready.already === true, JSON.stringify(rAlready))

// Cenário F: sem o botão "Candidatar-se" → para com erro, nunca envia às cegas.
locationStub.pathname = '/job/abc'
setMain([new El({ tag: 'h1', text: 'Desenvolvedor Backend Sênior' })])
const rNoBtn = await runGupy({ byId: {}, bank: {} })
check('funcional: sem botão de candidatura, para com erro (negativo)', rNoBtn.ok === false && /não achei o botão “Candidatar-se”/.test(rNoBtn.error || ''), JSON.stringify(rNoBtn))

if (failures) { console.log(`\n${failures} verificação(ões) falharam`); process.exit(1) }
console.log('\ncheck-gupy-apply: tudo ok')
