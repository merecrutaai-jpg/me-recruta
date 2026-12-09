// Verificação do "Buscar vagas" — nova fila (09/12/2026). Roda com
// `node scripts/check-buscar-vagas-nova-fila.mjs`. Não precisa de navegador
// nem de rede: testa as funções puras e o conteúdo dos arquivos alterados.
//
// O problema: em Candidaturas não havia um "buscar vagas" para enviar os
// currículos criados em "Gerar perfis" — a busca do Modo Muse existia, mas
// enterrada no meio da página e sem apresentar-se como o início de uma nova
// fila de candidaturas.
//
// A correção: (1) seção "Buscar vagas" no topo de Candidaturas, visível com
// ou sem extensão, que busca vagas novas da Gupy pelo servidor e inicia um
// lote marcado dentro da fila única (batchId/batchAt + selo "nova fila" no
// cartão), sem apagar a fila antiga; (2) botão "Buscar vagas" ao lado de
// cada cargo com currículo criado em "Gerar perfis", que leva a Candidaturas
// e busca só aquele cargo; (3) queueItem movido de ApplyQueue.jsx para
// queue.js (é puro: usa só normalizeUrl + platformFromUrl).
import { readFileSync } from 'node:fs'
import {
  queueItem, startSearchBatch, batchLabel, migrateQueue, upsertQueueItems,
  BUSCAR_VAGAS_BATCH_KEY, BUSCAR_VAGAS_PEDIDO_KEY,
} from '../src/queue.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')
const aq = file('src/ApplyQueue.jsx')
const qjs = file('src/queue.js')
const gen = file('src/Generate.jsx')
const app = file('src/App.jsx')
const market = file('src/Market.jsx')

const NOW = '2026-12-08T14:40:00.000Z'
const job = (url, name, company) => ({ url, name, company, term: 'Engenheira de Software' })
const J1 = job('https://acme.gupy.io/job/1', 'Engenheira de Software', 'Acme')
const J2 = job('https://outra.gupy.io/job/2', 'Arquiteta de Software', 'Outra')
const MODES = ['remoto']

// 1. queueItem (movido para queue.js): constrói o item da fila.
{
  const it = queueItem({ url: 'https://ACME.gupy.io/job/1/', title: 'Engenheira', company: 'Acme', modes: MODES })
  check('queueItem: id é a URL normalizada', it.id === 'https://acme.gupy.io/job/1')
  check('queueItem: plataforma deduzida da URL', it.platform === 'gupy')
  check('queueItem: status fila e modos guardados', it.status === 'fila' && JSON.stringify(it.modes) === JSON.stringify(MODES))
  check('queueItem: título vazio cai para a URL', queueItem({ url: 'https://x.gupy.io/job/9', title: '', company: '' }).title === 'https://x.gupy.io/job/9')
  check('queueItem: queueId guardado quando existe', queueItem({ url: J1.url, title: 'E', company: 'Acme', queueId: 'job-1' }).queueId === 'job-1')
  check('queueItem: sem queueId não cria o campo', !('queueId' in queueItem({ url: J1.url, title: 'E', company: 'Acme' })))
}

// 2. startSearchBatch: sem item novo, não cria lote vazio.
{
  const r = startSearchBatch({ jobs: [], queue: [], apps: [], excluded: [], modes: MODES, terms: ['Engenheira de Software'], now: NOW })
  check('startSearchBatch: sem vagas → items [] e batch null', r.items.length === 0 && r.batch === null)
  check('startSearchBatch: sem vagas → skipped zerado', JSON.stringify(r.skipped) === JSON.stringify({ duplicadas: 0, excluidas: 0, jaEnviadas: 0, teste: 0 }))
}

// 3. startSearchBatch: vaga nova vira item do lote.
{
  const r = startSearchBatch({ jobs: [J1, J2], queue: [], apps: [], excluded: [], modes: MODES, terms: ['Engenheira de Software'], now: NOW })
  check('startSearchBatch: 2 vagas novas → 2 itens', r.items.length === 2)
  check('startSearchBatch: batch com found e added', r.batch && r.batch.found === 2 && r.batch.added === 2)
  check('startSearchBatch: batch guarda os termos', JSON.stringify(r.batch.terms) === JSON.stringify(['Engenheira de Software']))
  check('startSearchBatch: batch.at é o now passado', r.batch.at === NOW)
  check('startSearchBatch: item tem batchId/batchAt do lote', r.items.every((it) => it.batchId === r.batch.id && it.batchAt === NOW && it.addedAt === NOW))
  check('startSearchBatch: item é queueItem (status fila, plataforma)', r.items[0].status === 'fila' && r.items[0].platform === 'gupy')
  check('startSearchBatch: modos parciais vão para o item', JSON.stringify(r.items[0].modes) === JSON.stringify(MODES))
}

// 4. startSearchBatch: todos os modos aceitos → modes [].
{
  const r = startSearchBatch({ jobs: [J1], queue: [], apps: [], excluded: [], modes: ['remoto', 'hibrido', 'presencial'], now: NOW })
  check('startSearchBatch: todos os modos → modes []', JSON.stringify(r.items[0].modes) === JSON.stringify([]))
}

// 5. startSearchBatch: filtros, nesta ordem.
{
  const bad = job('nota-url', 'Sem URL', 'SemUrl')
  const r = startSearchBatch({ jobs: [bad, J1], queue: [], apps: [], excluded: [], modes: MODES, now: NOW })
  check('startSearchBatch: URL inválida fica fora (sem contar)', r.items.length === 1 && r.batch.added === 1 && JSON.stringify(r.skipped) === JSON.stringify({ duplicadas: 0, excluidas: 0, jaEnviadas: 0, teste: 0 }))
  const r2 = startSearchBatch({ jobs: [J1], queue: [], apps: [], excluded: ['Acme'], modes: MODES, now: NOW })
  check('startSearchBatch: empresa excluída → excluidas', r2.items.length === 0 && r2.batch === null && r2.skipped.excluidas === 1)
  const fake = job('https://teste.gupy.io/job/1', 'Analista de Suporte Júnior', 'Empresa Fictícia Teste')
  const r3 = startSearchBatch({ jobs: [fake], queue: [], apps: [], excluded: [], modes: MODES, now: NOW })
  check('startSearchBatch: vaga fictícia → teste', r3.items.length === 0 && r3.batch === null && r3.skipped.teste === 1)
  const inQueue = [queueItem({ url: J1.url, title: J1.name, company: J1.company })]
  const r4 = startSearchBatch({ jobs: [J1], queue: inQueue, apps: [], excluded: [], modes: MODES, now: NOW })
  check('startSearchBatch: já na fila → duplicadas', r4.items.length === 0 && r4.batch === null && r4.skipped.duplicadas === 1)
  const r5 = startSearchBatch({ jobs: [J1, J1], queue: [], apps: [], excluded: [], modes: MODES, now: NOW })
  check('startSearchBatch: duplicada dentro do lote → duplicadas', r5.items.length === 1 && r5.skipped.duplicadas === 1)
  const r6 = startSearchBatch({ jobs: [J1], queue: [], apps: [{ link: J1.url, status: 'Enviada' }], excluded: [], modes: MODES, now: NOW })
  check('startSearchBatch: já registrada em Candidaturas → jaEnviadas', r6.items.length === 0 && r6.batch === null && r6.skipped.jaEnviadas === 1)
  const r7 = startSearchBatch({ jobs: [{ url: J1.url, title: J1.name, company: J1.company }], queue: [], apps: [], excluded: [], modes: MODES, now: NOW })
  check('startSearchBatch: aceita title quando não há name', r7.items.length === 1 && r7.items[0].title === J1.name)
}

// 6. batchLabel: texto do lote.
{
  const d = new Date(NOW)
  const when = `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  check('batchLabel: "Nova fila iniciada em … · 12 vagas novas"', batchLabel({ id: 'bv-1', at: NOW, added: 12 }) === `Nova fila iniciada em ${when} · 12 vagas novas`)
  check('batchLabel: singular "1 vaga nova"', batchLabel({ id: 'bv-1', at: NOW, added: 1 }) === `Nova fila iniciada em ${when} · 1 vaga nova`)
  check('batchLabel: sem lote → vazio', batchLabel(null) === '')
}

// 7. batchId/batchAt sobrevivem à migração da fila; duplicata não ganha marcador.
{
  const r = startSearchBatch({ jobs: [J1], queue: [], apps: [], excluded: [], modes: MODES, now: NOW })
  const migrated = migrateQueue(r.items)
  check('migrateQueue: preserva batchId/batchAt', migrated.items[0].batchId === r.batch.id && migrated.items[0].batchAt === NOW)
  const kept = upsertQueueItems([queueItem({ url: J1.url, title: J1.name, company: J1.company })], r.items)
  check('upsertQueueItems: duplicata existente não ganha marcador', kept.length === 1 && !('batchId' in kept[0]))
}

// 8. Chaves de persistência.
check('chaves: BUSCAR_VAGAS_BATCH_KEY', BUSCAR_VAGAS_BATCH_KEY === 'er.buscarVagasBatch')
check('chaves: BUSCAR_VAGAS_PEDIDO_KEY', BUSCAR_VAGAS_PEDIDO_KEY === 'er.buscarVagasPedido')

// 9. Fiação em ApplyQueue.jsx.
check('ApplyQueue: importa startSearchBatch e batchLabel de ./queue', /startSearchBatch, batchLabel/.test(aq) && aq.includes("from './queue'"))
check('ApplyQueue: importa as chaves do lote e do pedido', aq.includes('BUSCAR_VAGAS_BATCH_KEY') && aq.includes('BUSCAR_VAGAS_PEDIDO_KEY'))
check('ApplyQueue: seção "Buscar vagas" no topo', aq.includes('<h3 className="text-sm font-medium">Buscar vagas</h3>'))
check('ApplyQueue: seção antes dos painéis da rodada', aq.indexOf('Buscar vagas</h3>') < aq.indexOf('{museActive && museCurrent'))
check('ApplyQueue: seção fora do bloco só-sem-extensão', aq.indexOf('Buscar vagas</h3>') < aq.indexOf('{!ext.installed && ('))
check('ApplyQueue: botão Buscar vagas em destaque', aq.includes('Buscar vagas') && /onClick=\{\(\) => searchNewBatch\(\)\}/.test(aq))
check('ApplyQueue: mensagem persistente do lote', aq.includes('{batchLabel(buscarVagasBatch)} — toque em “Preparar fila” para gerar os kits.'))
check('ApplyQueue: selo "nova fila" no cartão', aq.includes('>nova fila</span>') && aq.includes('q.batchId === buscarVagasBatch.id'))
check('ApplyQueue: consome o pedido de Gerar perfis e busca o cargo', aq.includes('buscarVagasPedido?.role') && aq.includes('searchNewBatch([buscarVagasPedido.role])'))
check('ApplyQueue: texto de perfil de foco (com e sem)', aq.includes('currículos de foco já gerados') && aq.includes('Nenhum currículo de foco foi gerado ainda'))
check('ApplyQueue: lista os termos buscados', aq.includes('Cargos buscados:'))
check('ApplyQueue: parágrafo lusófono preservado', aq.includes('Escopo lusófono ligado (Configurações)'))
check('ApplyQueue: seção antiga removida (sem duplicar a busca)', aq.includes('MUSE_SEARCH_PLATFORMS.map') && aq.split('MUSE_SEARCH_PLATFORMS.map').length - 1 === 1)
check('ApplyQueue: título antigo da busca não existe mais', !aq.includes('Buscar novas vagas com a ajuda do Muse</h3>'))
check('ApplyQueue: MuseDailyPrompt e MuseProfile ficam onde estão', aq.includes('<MuseDailyPrompt prefs={prefs} />') && aq.includes('<MuseProfile museProfile={museProfile}'))
check('ApplyQueue: queueItem não é mais definido aqui', !aq.includes('export function queueItem'))
check('ApplyQueue: importa queueItem de ./queue', /queueItem/.test(aq) && aq.includes("from './queue'"))

// 10. Fiação em Generate.jsx, App.jsx e Market.jsx.
check('Generate: botão Buscar vagas por cargo com currículo', gen.includes('Buscar vagas') && gen.includes('item?.has_kit') && gen.includes('goTo &&'))
check('Generate: escreve o pedido na chave certa e navega', gen.includes('BUSCAR_VAGAS_PEDIDO_KEY') && gen.includes("goTo?.('Candidaturas')"))
check('App: Generate recebe goTo={setTab}', app.includes('<Generate') && app.includes('goTo={setTab}'))
check('Market: queueItem vem de ./queue', market.includes("import { dedupeKey, queueItem } from './queue'"))
check('queue.js: queueItem exportado daqui', qjs.includes('export function queueItem'))

if (failures) { console.log(`\n${failures} FALHA(S)`); process.exit(1) }
console.log('\ncheck-buscar-vagas-nova-fila: todas as verificações passaram')
