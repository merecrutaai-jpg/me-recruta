// Verificação do bug "Respostas prontas: enviando…" travado (07/12/2026).
// Roda com `node scripts/check-fila-travada.mjs`. Não precisa de navegador
// nem de rede: testa as funções puras de src/queue.js, o conteúdo dos
// arquivos alterados e o loop de envio da extensão (extension/background.js
// carregado num contexto vm, como script clássico do service worker, com o
// `chrome` falsificado — o mesmo padrão do check-fase3.mjs).
//
// O bug: "Respostas prontas: enviando…" não é um status — é uma nota escrita
// em src/ApplyQueue.jsx no onSend do questionário ANTES de saber se o envio
// foi aceito; se o envio morria (fila já em andamento, service worker
// dormindo, exceção no loop da extensão), nada desfazia a nota, o loop não
// tinha try/catch por item (e o finally zerava `pending`) e não havia
// reconciliação de "enviando" parado — nem o botão "Tentar de novo" aparecia,
// porque os itens travados estavam em status 'fila'.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import {
  SENDING_NOTE, STUCK_AFTER_MS, isStuckSending, recoverStuckSending,
  missingBatchResults, migrateQueueItem,
} from '../src/queue.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

const NOW = Date.now()
const iso = (ms) => new Date(ms).toISOString()

// 1. Recuperação de "enviando" parado: funções puras (src/queue.js).
check('SENDING_NOTE é o texto da nota travada', SENDING_NOTE === 'Respostas prontas: enviando…')
check('parado = mais de 30 min', STUCK_AFTER_MS === 30 * 60 * 1000)
const fresh = { status: 'fila', note: SENDING_NOTE, sendingAt: iso(NOW - 60 * 1000) }
const old = { status: 'fila', note: SENDING_NOTE, sendingAt: iso(NOW - 31 * 60 * 1000) }
const legacy = { status: 'fila', note: SENDING_NOTE } // sem carimbo: nota pré-correção
const other = { status: 'fila', note: 'Respostas prontas — tente enviar de novo.' }
const answered = { ...old, resultAt: iso(NOW - 20 * 60 * 1000) } // resultado depois do envio
check('enviando recente não está parado', isStuckSending(fresh, NOW) === false)
check('enviando com 31 min está parado', isStuckSending(old, NOW) === true)
check('nota legada sem carimbo está parada', isStuckSending(legacy, NOW) === true)
check('outra nota não é "enviando"', isStuckSending(other, NOW) === false)
check('resultado depois do envio não está parado', isStuckSending(answered, NOW) === false)
const cured = recoverStuckSending(old)
check('recuperação devolve para a fila com motivo e sem apagar nada', cured.status === 'fila' && cured.note === '' && cured.sendingAt === undefined && cured.failure?.code === 'envio-sem-resultado' && /Tente de novo/.test(cured.failure?.message || ''))
check('migração da fila preserva o carimbo sendingAt', migrateQueueItem({ status: 'fila', note: SENDING_NOTE, sendingAt: iso(NOW) }).sendingAt === iso(NOW))

// 2. Fechar o loop: itens do lote sem resultado (e sem pendência) viram falha.
const jobDone = { results: [{ id: 'a' }], pending: [{ id: 'c' }] }
check('lote sem resultado e sem pendência é falha', JSON.stringify(missingBatchResults(['a', 'b', 'c'], jobDone)) === JSON.stringify(['b']))
check('sem job, todo o lote está sem resultado', JSON.stringify(missingBatchResults(['a', 'b'], null)) === JSON.stringify(['a', 'b']))
check('lote vazio não marca nada', missingBatchResults([], jobDone).length === 0)

// 3. O front (src/ApplyQueue.jsx): nota só após confirmação, recuperação e retry.
const aq = file('src/ApplyQueue.jsx')
check('onSend aguarda a resposta do envio antes de marcar', /const r = await start\(\[it\]\)/.test(aq))
check('nota "enviando…" só é escrita quando o envio foi aceito', /if \(r\?\.ok\) \{\s*setQueue\(\(x\) => x\.map\(\(y\) => \(y\.id === it\.id \? \{ \.\.\.y, status: 'fila', note: 'Respostas prontas: enviando…', sendingAt: new Date\(\)\.toISOString\(\) \} : y\)\)\)/.test(aq))
check('nota "enviando…" não é mais escrita antes do start', !/\.\.\.answering, answers, status: 'fila', note: 'Respostas prontas: enviando…'/.test(aq))
check('envio recusado desfaz a nota', /note: 'Respostas prontas — tente enviar de novo\.'/.test(aq))
check('front usa a recuperação de "enviando" parado', /isStuckSending\(it\)/.test(aq) && /recoverStuckSending\(it\)/.test(aq))
check('front fecha o loop do lote sem resultado', /missingBatchResults\(batch, job\)/.test(aq) && /O envio terminou sem registrar o resultado desta vaga/.test(aq))
check('"Tentar de novo" aparece também para item com falha', /\|\| q\.failure\) && <button/.test(aq))
check('start registra o lote enviado e devolve a resposta', /lastBatchRef\.current = go\.map\(\(i\) => i\.id\)/.test(aq) && /return r\n  \}/.test(aq))

// 4. A extensão (extension/background.js): try/catch por item, sem zerar pending.
const bg = file('extension/background.js')
check('applyJobs: runItem dentro de try/catch por item', /try \{\s*r = await runItem\(it, profile, accepted\)/.test(bg))
check('applyJobs: exceção vira resultado não-enviada com motivo', /catch \(e\) \{\s*r = \{ ok: false, error: `erro ao enviar esta vaga:/.test(bg))
check('applyJobs: finally não zera pending', !/if \(!job\.stopped\) job\.pending = \[\]/.test(bg))
check('applyJobs: bumpLog não pode travar a fila', /try \{ await bumpLog\(it\.platform\) \} catch/.test(bg))

// 5. Funcional: o loop da extensão com o `chrome` falsificado.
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
const sandbox = { console, URL, chrome: chromeMock, setTimeout: (fn) => { fn(); return 0 }, clearTimeout: () => {} }
sandbox.self = sandbox
sandbox.importScripts = (...files) => { for (const f of files) vm.runInContext(readFileSync(new URL(`../extension/${f}`, import.meta.url), 'utf-8'), sandbox) }
vm.createContext(sandbox)
vm.runInContext(file('extension/background.js'), sandbox)

const items = [
  { id: 'a', url: 'https://www.catho.com.br/vagas/dev/1/', title: 'Dev A', company: 'Acme', platform: 'catho' },
  { id: 'b', url: 'https://www.catho.com.br/vagas/dev/2/', title: 'Dev B', company: 'Acme', platform: 'catho' },
  { id: 'c', url: 'https://www.catho.com.br/vagas/dev/3/', title: 'Dev C', company: 'Acme', platform: 'catho' },
]
// Cenário A: exceção no item do meio — o loop continua e o item vira falha.
sandbox.waitCtl = async () => 'run'
sandbox.closeAppTab = async () => {}
let bumped = 0
sandbox.bumpLog = async () => { bumped++ }
sandbox.runItem = async (it) => {
  if (it.id === 'b') throw new Error('a aba travou (simulado)')
  return { ok: true }
}
const jobA = await sandbox.applyJobs(items)
check('funcional: exceção num item vira nao-enviada com motivo e o loop continua', jobA.results.length === 3 && jobA.results[1].ok === false && /a aba travou/.test(jobA.results[1].error || '') && jobA.results[0].ok === true && jobA.results[2].ok === true && jobA.done === 3, JSON.stringify(jobA.results))
check('funcional: pending vazio só depois de tudo processado', Array.isArray(jobA.pending) && jobA.pending.length === 0 && jobA.running === false && !!jobA.finishedAt)
check('funcional: log só conta os envios com ok', bumped === 2, String(bumped))
// Cenário B: parada no meio — os não processados continuam em pending.
let ctlCalls = 0
sandbox.waitCtl = async () => (++ctlCalls === 1 ? 'run' : 'stop')
sandbox.runItem = async () => ({ ok: true })
const jobB = await sandbox.applyJobs(items)
check('funcional: parada mantém os não processados em pending', jobB.stopped === true && jobB.results.length === 1 && jobB.pending.length === 2 && jobB.pending[0].id === 'b' && jobB.pending[1].id === 'c', JSON.stringify({ stopped: jobB.stopped, results: jobB.results.length, pending: jobB.pending.map((p) => p.id) }))

if (failures) { console.log(`\n${failures} verificação(ões) falharam`); process.exit(1) }
console.log('\ncheck-fila-travada: tudo ok')
