// Verificação dos cartões de candidatura (08/12/2026). Roda com
// `node scripts/check-cartoes-candidatura.mjs`. Não precisa de navegador nem
// de rede: testa as funções puras e o conteúdo dos arquivos alterados.
//
// O problema: o cartão de cada candidatura mostrava os botões de ação
// ("Baixar / copiar kit", "Marquei como enviada", ...) espalhados, e a
// única marca de tempo era "Confirmada em <data>" (só a data, só para
// enviadas) — não dava para saber quando cada candidatura foi executada
// pela última vez.
//
// A correção: (1) cada cartão mostra a data E a hora da última execução
// (lastRunLabel: o evento mais recente do item — enviada, tentativa, kit
// pronto, pulada, precisa de você ou adicionada); (2) todos os botões de
// ação do cartão vivem num menu suspenso "Ações" — fora dele só aparece a
// tag da situação atual. O painel da rodada do Muse não muda (é a área de
// trabalho ativa), e o input inline de pulo e o botão "Editar resposta no
// banco" ficam onde estão.
import { readFileSync } from 'node:fs'
import { lastRunAt, lastRunLabel } from '../src/queue.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')
const fmt = (iso) => {
  const d = new Date(iso)
  return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
}
const A = '2026-12-08T08:00:00.000Z' // adicionada
const K = '2026-12-08T09:20:00.000Z' // kit pronto
const T = '2026-12-08T09:10:00.000Z' // tentativa
const E = '2026-12-08T09:35:00.000Z' // enviada / confirmada

// 1. lastRunAt: escolhe o evento mais recente, não a ordem dos campos.
check('lastRunAt: só addedAt → adicionada', JSON.stringify(lastRunAt({ status: 'fila', addedAt: A })) === JSON.stringify({ at: A, kind: 'adicionada' }))
check('lastRunAt: cvAt depois de addedAt → kit', lastRunAt({ status: 'kit', addedAt: A, cvAt: K })?.kind === 'kit')
check('lastRunAt: resultAt depois de cvAt → tentativa', lastRunAt({ status: 'nao-enviada', addedAt: A, cvAt: K, resultAt: '2026-12-08T09:30:00.000Z' })?.kind === 'tentativa')
check('lastRunAt: confirmedAt (enviada) depois de tudo → enviada', lastRunAt({ status: 'enviada', addedAt: A, cvAt: K, resultAt: T, confirmedAt: E })?.kind === 'enviada')
check('lastRunAt: o mais recente vence mesmo fora de ordem (cvAt mais novo que confirmedAt)', lastRunAt({ status: 'enviada', addedAt: A, cvAt: '2026-12-08T10:00:00.000Z', confirmedAt: E })?.kind === 'kit')
check('lastRunAt: resultAt mais novo que confirmedAt → tentativa', lastRunAt({ status: 'enviada', addedAt: A, resultAt: '2026-12-08T10:00:00.000Z', confirmedAt: E })?.kind === 'tentativa')
check('lastRunAt: addedAt mais novo que os outros → adicionada', lastRunAt({ status: 'fila', addedAt: '2026-12-08T10:00:00.000Z', cvAt: K })?.kind === 'adicionada')

// 2. Empate confirmedAt === resultAt (envio pela extensão) → enviada.
check('lastRunAt: empate confirmedAt === resultAt → enviada (desempate por prioridade)', lastRunAt({ status: 'enviada', addedAt: A, resultAt: E, confirmedAt: E })?.kind === 'enviada')
check('lastRunAt: empate cvAt === addedAt → kit (desempate por prioridade)', lastRunAt({ status: 'kit', addedAt: K, cvAt: K })?.kind === 'kit')

// 3. confirmedAt NÃO é só de enviada: pulada e voce têm kinds próprios.
check('lastRunAt: confirmedAt com status pulada → pulada (nunca "enviada")', lastRunAt({ status: 'pulada', addedAt: A, confirmedAt: E })?.kind === 'pulada')
check('lastRunAt: confirmedAt com status voce → voce (nunca "enviada")', lastRunAt({ status: 'voce', addedAt: A, confirmedAt: E })?.kind === 'voce')
check('lastRunAt: confirmedAt com status fila é ignorado (não é confirmação)', lastRunAt({ status: 'fila', addedAt: A, confirmedAt: E })?.kind === 'adicionada')

// 4. Datas inválidas são ignoradas; sem timestamp válido → null.
check('lastRunAt: data inválida ignorada, vale a válida', lastRunAt({ status: 'kit', addedAt: 'não é data', cvAt: K })?.kind === 'kit')
check('lastRunAt: todas inválidas → null', lastRunAt({ status: 'fila', addedAt: 'x', cvAt: 'y' }) === null)
check('lastRunAt: item vazio → null', lastRunAt({}) === null)
check('lastRunAt: item nulo → null', lastRunAt(null) === null && lastRunAt(undefined) === null)
check('lastRunAt: at devolvido é ISO normalizado', lastRunAt({ status: 'fila', addedAt: '2026-12-08T08:00:00Z' })?.at === '2026-12-08T08:00:00.000Z')

// 5. lastRunLabel: textos com data e hora, sufixos de modo.
check('lastRunLabel: enviada (muse)', lastRunLabel({ status: 'enviada', confirmedAt: E, confirmedMode: 'muse', addedAt: A }) === `Enviada em ${fmt(E)} (com a ajuda do Muse)`)
check('lastRunLabel: enviada (manual)', lastRunLabel({ status: 'enviada', confirmedAt: E, confirmedMode: 'manual', addedAt: A }) === `Enviada em ${fmt(E)} (manual)`)
check('lastRunLabel: enviada (extensão)', lastRunLabel({ status: 'enviada', confirmedAt: E, confirmedMode: 'extension', addedAt: A }) === `Enviada em ${fmt(E)} (automática)`)
check('lastRunLabel: enviada sem modo → automática (como antes)', lastRunLabel({ status: 'enviada', confirmedAt: E, addedAt: A }) === `Enviada em ${fmt(E)} (automática)`)
check('lastRunLabel: tentativa', lastRunLabel({ status: 'nao-enviada', addedAt: A, resultAt: T }) === `Última tentativa em ${fmt(T)}`)
check('lastRunLabel: kit pronto', lastRunLabel({ status: 'kit', addedAt: A, cvAt: K }) === `Kit pronto em ${fmt(K)}`)
check('lastRunLabel: pulada', lastRunLabel({ status: 'pulada', addedAt: A, confirmedAt: E }) === `Pulada em ${fmt(E)}`)
check('lastRunLabel: precisa de você', lastRunLabel({ status: 'voce', addedAt: A, confirmedAt: E }) === `Marcada como precisa de você em ${fmt(E)}`)
check('lastRunLabel: adicionada', lastRunLabel({ status: 'fila', addedAt: A }) === `Adicionada em ${fmt(A)}`)
check('lastRunLabel: sem timestamp → vazio', lastRunLabel({}) === '' && lastRunLabel(null) === '')
check('lastRunLabel: data inválida → vazio', lastRunLabel({ status: 'fila', addedAt: 'x' }) === '')
check('lastRunLabel: nunca rotula pulada/voce como enviada', !/Enviada em/.test(lastRunLabel({ status: 'pulada', addedAt: A, confirmedAt: E })) && !/Enviada em/.test(lastRunLabel({ status: 'voce', addedAt: A, confirmedAt: E })))

// 6. Fiação no cartão (conteúdo de ApplyQueue.jsx).
const aq = file('src/ApplyQueue.jsx')
const qjs = file('src/queue.js')
check('ui: cartão usa lastRunLabel (importado de queue.js)', /prepareLocalSummary, lastRunLabel,/.test(aq) && /lastRunLabel\(q\)/.test(aq))
check('ui: linha antiga "Confirmada em {data}" sem hora não existe mais', !/Confirmada em \{new Date\(q\.confirmedAt\)\.toLocaleDateString\('pt-BR'\)\}/.test(aq))
check('ui: estado do menu (um aberto por vez)', /const \[openMenuId, setOpenMenuId\] = useState\(null\)/.test(aq))
check('ui: gatilho "Ações" com aria-haspopup/aria-expanded', /aria-haspopup="menu"/.test(aq) && /aria-expanded=\{openMenuId === q\.id\}/.test(aq) && />Ações<\/button>/.test(aq))
check('ui: overlay fixo fecha o menu ao tocar fora', /fixed inset-0 z-10/.test(aq) && /onClick=\{\(\) => setOpenMenuId\(null\)\}/.test(aq))
check('ui: menu com role="menu"', /role="menu"/.test(aq))
const menuAt = aq.indexOf('role="menu"')
check('ui: menu contém todos os botões de ação', menuAt > 0 && ['Baixar / copiar kit', 'Ver o currículo enviado', 'Responder', 'Salvar respostas no banco', 'Marquei como enviada', 'Pulei', 'Precisa de ajuda', 'Tentar de novo', 'Tirar'].every((label) => aq.indexOf(`>${label}</button>`, menuAt) > menuAt))
check('ui: cada item do menu fecha o menu antes da ação', /setOpenMenuId\(null\); openKit\(q\)/.test(aq) && /setOpenMenuId\(null\); confirmManual\(q, 'enviada'\)/.test(aq) && /setOpenMenuId\(null\); viewSentKit\(q\)/.test(aq) && /setOpenMenuId\(null\); setSkipFor\(q\.id\)/.test(aq))
check('ui: "Ver o currículo enviado" saiu da coluna esquerda e foi para o menu', !/<span className="block">\s*<button onClick=\{\(\) => viewSentKit\(q\)\}/.test(aq) && aq.indexOf('viewSentKit(q)', menuAt) > menuAt)
check('ui: fora do menu só tag de status + gatilho (nenhum botão de ação direto na fileira)', !/QUEUE_LABEL\[q\.status\][\s\S]{0,200}onClick=\{\(\) => openKit\(q\)\}/.test(aq))
check('ui: condição do "Tentar de novo" preservada exatamente', /\(q\.status !== 'fila' && q\.status !== 'kit' && q\.status !== 'enviada' \|\| q\.failure\)/.test(aq))
check('ui: input inline de pulo fica onde está', /Confirmar pulo/.test(aq) && /skipFor === q\.id/.test(aq))
check('ui: "Editar resposta no banco" fica na linha de perguntas', /Editar resposta no banco/.test(aq))
check('ui: painel da rodada do Muse não muda (botões visíveis)', /onClick=\{\(\) => openKit\(museCurrent\)\}/.test(aq) && /onClick=\{\(\) => confirmMuse\(museCurrent\)\}/.test(aq) && /markOpened\(museCurrent\)/.test(aq))

// 7. Não-regressão.
check('nregress: confirmOutcome/confirmMuseSent/museSendable intactos', /export function confirmOutcome/.test(qjs) && /export function confirmMuseSent/.test(qjs) && /export function museSendable/.test(qjs))
check('nregress: lastRunAt/lastRunLabel exportados de queue.js', /export function lastRunAt/.test(qjs) && /export function lastRunLabel/.test(qjs))

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-cartoes-candidatura: tudo certo')
process.exit(failures ? 1 : 0)
