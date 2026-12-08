// Verificação da Fase 2 — Fila única. Roda com `node scripts/check-fase2.mjs`.
// Não precisa de navegador nem de rede: testa as funções puras de src/queue.js
// e o conteúdo dos arquivos alterados.
import { readFileSync, existsSync } from 'node:fs'
import {
  QUEUE_STATUSES, QUEUE_LABEL, normalizeUrl, dedupeKey, migrateQueue,
  upsertQueueItems, failureReason, confirmOutcome, appRecord, queueCounts,
  paginate, usageToday, learnAnswer,
} from '../src/queue.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')
const today = new Date().toLocaleDateString('pt-BR')

// 1. Estados únicos
check('7 estados únicos', QUEUE_STATUSES.length === 7 && QUEUE_STATUSES.join(',') === 'fila,kit,aberta,enviada,nao-enviada,pulada,voce', QUEUE_STATUSES.join(','))
check('rótulos pt-BR', QUEUE_LABEL['nao-enviada'] === 'Não enviada' && QUEUE_LABEL.voce === 'Precisa de você' && QUEUE_LABEL.kit === 'Kit pronto')

// 2. Migração de estados antigos
const mig = migrateQueue([
  { id: 'a', url: 'https://www.catho.com.br/vagas/dev/1/', title: 'Dev', company: 'X', status: 'erro', note: 'falhou' },
  { id: 'b', url: 'https://www.catho.com.br/vagas/dev/2/', title: 'Dev', company: 'X', status: 'ja' },
  { id: 'c', url: 'https://www.catho.com.br/vagas/dev/3/', title: 'Dev', company: 'X', status: 'voce' },
])
check('erro → nao-enviada com failure', mig.items[0].status === 'nao-enviada' && mig.items[0].failure?.code === 'falha', JSON.stringify(mig.items[0]))
check('ja → enviada', mig.items[1].status === 'enviada' && /Já enviada antes/.test(mig.items[1].note || ''))
check('voce se mantém', mig.items[2].status === 'voce')

// 3. Deduplicação: mesma vaga 2 vezes (tracking, barra final, caixa)
check('normalizeUrl tira utm e barra final', normalizeUrl('https://www.Catho.com.br/vagas/dev/123/?utm_source=x') === 'https://www.catho.com.br/vagas/dev/123')
check('normalizeUrl preserva jk do Indeed', normalizeUrl('https://br.indeed.com/viewjob?jk=AbC123&from=search') === 'https://br.indeed.com/viewjob?jk=abc123')
const dup = migrateQueue([
  { id: '1', url: 'https://www.catho.com.br/vagas/dev/123/?utm_source=alerta', title: 'Desenvolvedor(a) Full Stack', company: 'Triple Nexus AI', status: 'fila' },
  { id: '2', url: 'https://www.catho.com.br/vagas/dev/123/', title: 'Desenvolvedor(a) Full Stack', company: 'Triple Nexus AI', status: 'enviada', confirmedAt: new Date().toISOString() },
  { id: '3', url: 'https://www.catho.com.br/vagas/dev/999/', title: 'Desenvolvedor(a) Full Stack', company: 'Triple Nexus AI', status: 'fila' },
])
check('duplicata some (3 → 2)', dup.items.length === 2 && dup.removed === 1, JSON.stringify(dup.items.map((i) => i.status)))
check('vencedor é o estado mais avançado', dup.items.find((i) => normalizeUrl(i.url).endsWith('/123'))?.status === 'enviada')
check('empresa diferente não duplica', dedupeKey({ url: 'https://x.com/1', title: 'Dev', company: 'A' }) !== dedupeKey({ url: 'https://x.com/1', title: 'Dev', company: 'B' }))
const up = upsertQueueItems(dup.items, [{ url: 'https://www.catho.com.br/vagas/dev/123/', title: 'Desenvolvedor(a) Full Stack', company: 'Triple Nexus AI', status: 'fila' }])
check('upsert não reinsere duplicata', up.length === 2)

// 4. Motivos de falha específicos
check('login', failureReason({ needs: 'login' }).code === 'login')
check('questionario', failureReason({ needs: 'questionario' }).code === 'questionario')
check('questionario-formato', failureReason({ needs: 'questionario', unknownFormat: true }).code === 'questionario-formato')
check('verificacao', failureReason({ needs: 'verificacao', error: 'captcha' }).code === 'verificacao')
check('tempo-esgotado', failureReason({ error: 'tempo esgotado (30s)' }).code === 'tempo-esgotado')
check('pagina-sem-resposta com contexto', failureReason({ error: 'a página não respondeu' }).message.includes('Recarregue a página da vaga'))
check('pulada preserva motivo', failureReason({ skipped: true, error: 'modalidade não aceita' }).message === 'modalidade não aceita')
check('nenhum motivo genérico sozinho', !Object.values([failureReason({}), failureReason({ error: '' })]).some((f) => f.message === 'a página não respondeu'))

// 5. Confirmação em 1 clique
const item = { id: 'u1', url: 'https://www.catho.com.br/vagas/dev/5/', title: 'Dev', company: 'X', platform: 'catho', status: 'fila' }
const sent = confirmOutcome(item, 'enviada')
check('confirmar enviada: status + data + modo', sent.status === 'enviada' && !!sent.confirmedAt && sent.confirmedMode === 'manual', JSON.stringify(sent))
check('appRecord alimenta Painel/relatório', appRecord(sent).status === 'Enviada' && appRecord(sent).link === sent.url && appRecord(sent).date === today)
const skipped = confirmOutcome(item, 'pulada', 'fora da faixa salarial')
check('pular guarda motivo', skipped.status === 'pulada' && skipped.skipReason === 'fora da faixa salarial')
check('precisa de ajuda', confirmOutcome(item, 'voce').status === 'voce')

// 6. Filtros, paginação e contagens
const forty = Array.from({ length: 40 }, (_, i) => ({ id: `q${i}`, url: `https://www.catho.com.br/vagas/dev/${i}/`, title: `Vaga ${i}`, company: 'X', platform: i % 2 ? 'catho' : 'linkedin', status: i < 10 ? 'enviada' : i < 20 ? 'fila' : 'voce' }))
check('contagens por status', queueCounts(forty).enviada === 10 && queueCounts(forty).voce === 20 && queueCounts(forty).fila === 10, JSON.stringify(queueCounts(forty)))
const pg = paginate(forty, 1, 10)
check('40 itens → 4 páginas de 10', pg.pages === 4 && pg.pageItems.length === 10 && pg.total === 40)
check('paginação prende na última página', paginate(forty, 99, 10).page === 4)

// 7. Uso do dia
const usage = usageToday({
  queue: [{ url: 'https://www.catho.com.br/vagas/dev/1/', platform: 'catho', status: 'enviada', confirmedAt: new Date().toISOString() }],
  apps: [{ link: 'https://www.linkedin.com/jobs/view/9/', platform: 'linkedin', status: 'Enviada', date: today }],
  prefs: { autoApply: { enabled: true, hour: 9, platforms: { catho: { on: true, limit: 20 }, linkedin: { on: true, limit: 5 }, indeed: { on: true, limit: 5 } } } },
})
check('uso do dia: catho 1/20, linkedin 1/5', usage.rows.find((r) => r.id === 'catho')?.used === 1 && usage.rows.find((r) => r.id === 'catho')?.limit === 20 && usage.rows.find((r) => r.id === 'linkedin')?.used === 1, JSON.stringify(usage.rows))
check('gupy pronta, solides em breve', usage.rows.find((r) => r.id === 'gupy')?.ready === true && usage.rows.find((r) => r.id === 'solides')?.ready === false)

// 8. Aprender resposta
check('learnAnswer ok', learnAnswer('Quantos anos de React?', '3 anos').ok === true && learnAnswer('Quantos anos de React?', '3 anos').key === 'quantos anos de react')
check('learnAnswer vazia rejeitada', learnAnswer('Pergunta?', '').ok === false)
check('learnAnswer CPF rejeitada', learnAnswer('Qual seu CPF?', '123').ok === false)

// 9. Arquivos e fiação
check('arquivos novos existem', existsSync(new URL('../src/queue.js', import.meta.url)) && existsSync(new URL('../src/Usage.jsx', import.meta.url)) && existsSync(new URL('../functions/api/qa-learn.js', import.meta.url)) && existsSync(new URL('../functions/api/usage.js', import.meta.url)) && existsSync(new URL('../scripts/check-fase2.mjs', import.meta.url)))
const aq = file('src/ApplyQueue.jsx')
check('fila usa estados únicos + filtros + paginação', /QUEUE_STATUSES/.test(aq) && /statusFilter/.test(aq) && /paginate\(/.test(aq) && /Marquei como enviada/.test(aq) && /Salvar respostas no banco/.test(aq) && /Editar resposta no banco/.test(aq))
check('fila usa dedupe e migração', /migrateQueue/.test(aq) && /dedupeKey/.test(aq) && /upsertQueueItems/.test(aq))
check('fila sem estados antigos', !/status === 'erro'/.test(aq) && !/status === 'ja'/.test(aq) && !/\bLABEL\[q\.status\]/.test(aq))
const app = file('src/App.jsx')
check('Candidaturas: filtro por status + paginação', /statusFilter/.test(app) && /Todos os status/.test(app) && /PAGE_SIZE/.test(app))
check('banco: edição direta vinda da fila', /bankEdit/.test(app) && /onEditBankAnswer/.test(app))
const qa = file('functions/api/qa-learn.js')
check('qa-learn exige login e rejeita dado pessoal', /requireUser|authUser/.test(qa) && /dado_pessoal/.test(qa))
const us = file('functions/api/usage.js')
check('usage exige login e não promete cota da Cloudflare', /requireUser|authUser/.test(us) && !/cota da Cloudflare.*\d+/.test(us))
const bg = file('extension/background.js')
check('extensão: erro específico com ação e tentativas', /depois de .* tentativas/.test(bg) && !/não respondeu ao pedido “\$\{msg/.test(bg))
const market = file('src/Market.jsx')
check('Mercado usa dedupeKey', /dedupeKey/.test(market))

if (failures) { console.error(`\n${failures} verificação(ões) falharam.`); process.exit(1) }
console.log('\nFase 2: todas as verificações passaram.')
