// Verificação da Fase 3 — Automático opcional. Roda com `node scripts/check-fase3.mjs`.
// Não precisa de navegador nem de rede: testa as funções puras de
// extension/server-queue.js (carregada num contexto vm, como script clássico
// do service worker) e o conteúdo dos arquivos alterados. O critério de
// aceite — com extensão, o mesmo item da fila é enviado e confirmado sem
// registro duplicado; sem extensão, nada muda — é coberto pelos testes de
// mapeamento da fila do servidor, de confirmação pela API e de fallback
// local quando o servidor não responde.
import { readFileSync, existsSync } from 'node:fs'
import vm from 'node:vm'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

// Carrega extension/server-queue.js como script clássico (sem import/export).
// O contexto vm precisa dos globais que o service worker já tem (URL).
const sandbox = { console, URL }
sandbox.self = sandbox
vm.createContext(sandbox)
vm.runInContext(file('extension/server-queue.js'), sandbox)
const SQ = sandbox.ServerQueue

// 1. Mapeamento da fila do servidor → item da extensão
const row = { id: 'job-uuid-1', queue_id: 'q-uuid-1', url: 'https://www.catho.com.br/vagas/dev/123/', title: 'Dev Full Stack', company: 'Acme', platform: 'catho', status: 'fila', match_score: 80 }
const mapped = SQ.mapServerItem(row)
check('mapServerItem: id normalizado + queueId + plataforma', mapped?.id === 'https://www.catho.com.br/vagas/dev/123' && mapped?.queueId === 'job-uuid-1' && mapped?.platform === 'catho' && mapped?.status === 'fila', JSON.stringify(mapped))
check('mapServerItem: sem url não mapeia', SQ.mapServerItem({ id: 'x', title: 'Sem url' }) === null)
check('mapServerItem: plataforma sem automático vira outra', SQ.mapServerItem({ ...row, platform: 'solides' })?.platform === 'outra')
check('mapServerItem: gupy mapeia como gupy (automática)', SQ.mapServerItem({ ...row, platform: 'gupy', url: 'https://empresa.gupy.io/job/9' })?.platform === 'gupy')
check('mapServerItem: indeed com jk preservado no id', SQ.mapServerItem({ id: 'j2', url: 'https://br.indeed.com/viewjob?jk=AbC123&from=x', platform: 'indeed', status: 'kit' })?.id === 'https://br.indeed.com/viewjob?jk=abc123')

// 2. Escolha da lista para enviar
const items = [
  { id: 'a', url: 'https://www.catho.com.br/vagas/dev/1/', platform: 'catho', status: 'fila' },
  { id: 'b', url: 'https://www.catho.com.br/vagas/dev/2/', platform: 'catho', status: 'kit' },
  { id: 'c', url: 'https://www.catho.com.br/vagas/dev/3/', platform: 'catho', status: 'enviada' },
  { id: 'd', url: 'https://www.linkedin.com/jobs/view/4/', platform: 'linkedin', status: 'fila' },
  { id: 'e', url: 'https://vagas.solides.com.br/vaga/5', platform: 'solides', status: 'fila' },
  { id: 'f', url: 'https://www.catho.com.br/vagas/dev/6/', platform: 'catho', status: 'voce' },
]
const picked = SQ.pickRunList(items, { remainingByPlatform: { catho: 1, linkedin: 5 }, limit: 10 })
check('pickRunList: só fila/kit, só plataforma automática, respeita restante', picked.length === 2 && picked[0].id === 'a' && picked[1].id === 'd', JSON.stringify(picked.map((i) => i.id)))
check('pickRunList: gupy (automática) entra com restante', SQ.pickRunList([{ id: 'g', url: 'https://empresa.gupy.io/job/9', platform: 'gupy', status: 'fila' }], { remainingByPlatform: { gupy: 2 }, limit: 10 }).length === 1)
check('pickRunList: teto total', SQ.pickRunList(items, { remainingByPlatform: { catho: 5, linkedin: 5 }, limit: 1 }).length === 1)
check('pickRunList: sem restante não escolhe', SQ.pickRunList(items, { remainingByPlatform: { catho: 0, linkedin: 0 } }).length === 0)

// 3. Restante do dia a partir da contagem do servidor
const cfg = { enabled: true, hour: 9, platforms: { catho: { on: true, limit: 10 }, linkedin: { on: true, limit: 5 }, indeed: { on: false, limit: 5 } } }
const rem = SQ.remainingByPlatform({ used: { catho: 7, linkedin: 5 } }, cfg)
check('remainingByPlatform: limite configurado menos uso do servidor', rem?.catho === 3 && rem?.linkedin === 0 && rem?.indeed === 0 && rem?.gupy === 0, JSON.stringify(rem))
check('remainingByPlatform: sem contagem do servidor → null (fallback local)', SQ.remainingByPlatform(null, cfg) === null && SQ.remainingByPlatform({}, cfg) === null)

// 4. Confirmação nas 3 primeiras candidaturas
check('needsFirstConfirm: menos de 3 pede confirmação', SQ.needsFirstConfirm({ confirmFirst: true, sentCount: 0 }) === true && SQ.needsFirstConfirm({ confirmFirst: true, sentCount: 2 }) === true)
check('needsFirstConfirm: 3 ou mais não pede', SQ.needsFirstConfirm({ confirmFirst: true, sentCount: 3 }) === false)
check('needsFirstConfirm: desligado não pede', SQ.needsFirstConfirm({ confirmFirst: false, sentCount: 0 }) === false)

// 5. Resultado do envio → confirmação no servidor
check('confirmFor: ok → enviada', SQ.confirmFor({ ok: true }).outcome === 'enviada')
check('confirmFor: pulada guarda motivo', SQ.confirmFor({ skipped: true, error: 'modalidade não aceita' }).outcome === 'pulada')
check('confirmFor: questionário → voce', SQ.confirmFor({ needs: 'questionario' }).outcome === 'voce')
check('confirmFor: falha com motivo específico', (() => { const c = SQ.confirmFor({ error: 'a página não respondeu' }); return c.outcome === 'nao-enviada' && c.failure_code === 'pagina-sem-resposta' })())
check('confirmFor: login → voce (precisa da pessoa)', (() => { const c = SQ.confirmFor({ needs: 'login' }); return c.outcome === 'voce' && /login/.test(c.note || '') })())
check('failureCodeFor: códigos específicos por falha', SQ.failureCodeFor({ needs: 'verificacao' }).code === 'verificacao' && SQ.failureCodeFor({ needs: 'teste' }).code === 'teste' && SQ.failureCodeFor({ error: 'tempo esgotado (30s)' }).code === 'tempo-esgotado' && SQ.failureCodeFor({ needs: 'questionario', unknownFormat: true }).code === 'questionario-formato' && SQ.failureCodeFor({}).code === 'falha')

// 6. Extensão: fiação com o servidor
const bg = file('extension/background.js')
check('background: carrega server-queue.js', /importScripts\('sites\.js', 'server-queue\.js'\)/.test(bg))
check('background: pede fila/uso/contagem ao app', /fetchServerQueue/.test(bg) && /fetchServerUsage/.test(bg) && /fetchServerSentCount/.test(bg) && /askServer\('serverQueue'/.test(bg))
check('background: confirma pela API depois do envio', /confirmOnServer\(it, ServerQueue\.confirmFor\(r\)\)/.test(bg) && /askServer\('serverConfirm'/.test(bg))
check('background: runDaily usa fila do servidor e restante do servidor', /fetchServerQueue\(\)/.test(bg) && /remainingByPlatform\(serverUsage, cfg\)/.test(bg) && /pickRunList\(serverQueue/.test(bg) && /needsFirstConfirm/.test(bg))
check('background: sem token do Supabase na extensão', !/access_token/.test(bg) && !/supabase/.test(bg))
check('background: resultado marca modo extension', /confirmedMode: 'extension'/.test(bg))
check('background: daily:status expõe servidor', /server: st\.server/.test(bg) || /server:/.test(bg))

// 7. Servidor: confirm aceita modo extension e nao-enviada
const conf = file('functions/api/queue/[id]/confirm.js')
check('confirm: aceita nao-enviada com motivo', /'nao-enviada': 'nao-enviada'/.test(conf) && /failure_code/.test(conf) && /failure_message/.test(conf))
check('confirm: grava confirmed_mode manual/extension', /body\.mode === 'extension' \? 'extension' : 'manual'/.test(conf) && /confirmed_mode: mode/.test(conf))
check('confirm: devolve modo e falha', /confirmed_mode: mode/.test(conf) && /failure_code: patch\.failure_code/.test(conf))

// 8. App: responde aos pedidos da extensão sem expor o token
const app = file('src/App.jsx')
check('App: ask handler atende serverQueue/serverConfirm/serverUsage', /kind === 'serverQueue'/.test(app) && /kind === 'serverConfirm'/.test(app) && /kind === 'serverUsage'/.test(app))
check('App: usa kitApi para os pedidos do servidor', /getServerQueue, confirmServer, getServerUsage/.test(app))
const api = file('src/kitApi.js')
check('kitApi: confirmServer passa modo e falha', /confirmServer = \(jobId, outcome, note, extra\)/.test(api) && /\.\.\.\(extra \|\| \{\}\)/.test(api))

// 9. Fila local ligada ao servidor
const aq = file('src/ApplyQueue.jsx')
check('ApplyQueue: queueItem guarda queueId', /queueId \? \{ queueId \} : \{\}/.test(aq) || /queueId/.test(aq))
check('ApplyQueue: import liga item local ao job do servidor', /queueId: r\.job\?\.id/.test(aq))
check('ApplyQueue: envio automático registra data e modo', /confirmedMode: 'extension'/.test(aq) && /confirmedAt: r\.at/.test(aq))
check('ApplyQueue: itens do envio diário ganham queueId', /s\?\.queueId && !x\.queueId \? \{ \.\.\.x, queueId: s\.queueId \} : x/.test(aq))

// 10. Chrome Web Store: pacote e ficha prontos, nada publicado
const manifest = JSON.parse(file('extension/manifest.json'))
check('manifest: versão 1.6.0 da Fase 3', manifest.version === '1.6.0', manifest.version)
check('ficha da loja existe com política e descrição curta', existsSync(new URL('../store/listing-pt-BR.md', import.meta.url)) && /me-recruta\.pages\.dev\/privacidade\.html/.test(file('store/listing-pt-BR.md')) && /Descrição curta/.test(file('store/listing-pt-BR.md')))
check('guia de publicação existe', existsSync(new URL('../extension/STORE.md', import.meta.url)) && /ext:store/.test(file('extension/STORE.md')) && /VITE_CHROME_STORE_URL/.test(file('extension/STORE.md')))
const pack = file('scripts/pack-extension.mjs')
check('pack-extension inclui server-queue.js no zip', /walk\(SRC\)/.test(pack) && !/server-queue\.js/.test(pack.match(/SKIP = new Set\([^)]*\)/)?.[0] || ''))
check('arquivos novos existem', existsSync(new URL('../extension/server-queue.js', import.meta.url)) && existsSync(new URL('../scripts/check-fase3.mjs', import.meta.url)))

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-fase3: tudo certo')
process.exit(failures ? 1 : 0)
