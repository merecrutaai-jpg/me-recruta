// Verificação dos bugs "Kit pronto em 0" e "aderência 0%" (07/12/2026).
// Roda com `node scripts/check-kit-pronto.mjs`. Não precisa de navegador
// nem de rede: testa as funções puras e o conteúdo dos arquivos alterados.
//
// Bug 1 (dois golpes juntos): (a) o prepareFila nunca refletia o resultado
// do servidor na fila local — o contador e o filtro leem a fila local, não
// a do servidor — então a vaga continuava "Na fila" e "Kit pronto" ficava
// em 0 mesmo com o kit gerado; (b) migrateQueueItem usava LEGACY_STATUS
// como passagem para todo estado válido e o mapa não tinha 'kit',
// 'aberta' nem 'nao-enviada' — então mesmo com o status aplicado ele
// voltaria para 'fila' no carregamento seguinte da fila.
//
// Bug 2 (não é bug): a aderência 0% do kit da vaga de teste é o resultado
// correto — a vaga fictícia ("atendimento ao cliente, organização, Excel")
// não cita nenhuma competência do currículo de desenvolvedora. Este check
// fixa esse comportamento para ninguém "corrigir" o 0% depois.
import { readFileSync } from 'node:fs'
import { migrateQueue, queueCounts, applyPrepareResults } from '../src/queue.js'
import { matchScore } from '../lib/kit.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

// 1. A migração não apaga os estados atuais: 'kit', 'aberta' e
// 'nao-enviada' sobrevivem ao carregamento da fila.
const stored = [
  { id: 'a', status: 'kit', title: 'Vaga com kit' },
  { id: 'b', status: 'aberta', title: 'Vaga aberta' },
  { id: 'c', status: 'nao-enviada', title: 'Vaga falhou' },
  { id: 'd', status: 'fila', title: 'Vaga na fila' },
  { id: 'e', status: 'ja', title: 'Vaga antiga enviada' },
]
const migrated = migrateQueue(stored)
check('migração mantém kit pronto', migrated.items.find((i) => i.id === 'a')?.status === 'kit', JSON.stringify(migrated.items.map((i) => i.status)))
check('migração mantém aberta', migrated.items.find((i) => i.id === 'b')?.status === 'aberta')
check('migração mantém não enviada', migrated.items.find((i) => i.id === 'c')?.status === 'nao-enviada')
check('estado antigo ja continua virando enviada', migrated.items.find((i) => i.id === 'e')?.status === 'enviada')

// 2. O resultado do prepare vira status 'kit' na fila local, pelo queueId.
const local = [
  { id: '', queueId: 'job-teste', status: 'fila', title: 'Analista de Suporte Júnior', match_score: null },
  { id: 'https://br.indeed.com/viewjob?jk=abc', status: 'fila', title: 'Vaga só local' },
  { id: 'https://www.catho.com.br/vagas/x/1', queueId: 'job-falhou', status: 'fila', title: 'Vaga que falhou' },
  { id: 'https://br.indeed.com/viewjob?jk=def', queueId: 'job-voce', status: 'voce', title: 'Vaga que precisa de você' },
]
const results = [
  { job_id: 'job-teste', status: 'kit', match_score: 0 },
  { job_id: 'job-falhou', status: 'falhou', error: 'erro' },
  { job_id: 'job-voce', status: 'pulado', error: 'limite zerado' },
]
const updated = applyPrepareResults(local, results)
check('vaga com kit no servidor vira Kit pronto no local', updated[0].status === 'kit', updated[0].status)
check('match_score do servidor é guardado no item local', updated[0].match_score === 0, String(updated[0].match_score))
check('vaga só local continua Na fila', updated[1].status === 'fila')
check('vaga que falhou continua Na fila', updated[2].status === 'fila')
check('vaga que precisa de você não muda de status', updated[3].status === 'voce')
check('contador Kit pronto vai a 1', queueCounts(updated).kit === 1, JSON.stringify(queueCounts(updated)))
check('sem resultados com kit, a fila não muda', applyPrepareResults(local, [{ job_id: 'job-teste', status: 'pulado' }]) === local)

// 3. O front aplica o resultado do prepare (e o servidor também marca
// o item em cache como 'kit').
const applyQueue = file('src/ApplyQueue.jsx')
check('prepareFila aplica o resultado na fila local', /setQueue\(\(q\) => applyPrepareResults\(q, r\.results\)\)/.test(applyQueue))
const prepare = file('functions/api/queue/prepare.js')
check('prepare em cache também marca o item como kit no servidor', /prev\?\.status === 'concluido'\) \{[\s\S]*?queue_items\?id=eq\.\$\{item\.id\}[\s\S]*?status: 'kit'/.test(prepare))

// 4. Bug 2: 0% é o comportamento correto quando a vaga não cita nenhuma
// competência do currículo — e o cálculo funciona quando cita.
const resumeDev = `Karolaine
Engenheira de Software
Competências
JavaScript, TypeScript, React, Node.js, SQL, Git, AWS, Docker, HTML, CSS
Experiência Profissional
Desenvolvedora Full Stack — Empresa X
2022 – atual
Competências: JavaScript, React, Node.js, SQL
`
const textoVagaTeste = `Vaga de teste: Analista de Suporte Júnior — Empresa Fictícia Teste. Requisitos: atendimento ao cliente, organização, noções de Excel. Regime híbrido, São Paulo.`
const rTeste = matchScore(textoVagaTeste, resumeDev)
check('vaga de teste x currículo dev dá 0% (nenhuma competência em comum)', rTeste.score === 0 && rTeste.matched.length === 0, JSON.stringify(rTeste))
const rDev = matchScore('Buscamos desenvolvedora com JavaScript e React, experiência com Node.js e SQL. Trabalho remoto.', resumeDev)
check('vaga dev x currículo dev dá mais que 0% (o cálculo funciona)', rDev.score > 0 && rDev.matched.length > 0, JSON.stringify(rDev))
check('descrição curta demais devolve null, nunca inventa número', matchScore('Vaga curta.', resumeDev).score === null)

if (failures) { console.log(`\ncheck-kit-pronto: ${failures} falha(s).`); process.exit(1) }
console.log('\ncheck-kit-pronto: todas as verificações passaram.')
