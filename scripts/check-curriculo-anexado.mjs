// Verificação do currículo enviado anexado (12/2026).
// Roda com `node scripts/check-curriculo-anexado.mjs`. Não precisa de
// navegador nem de rede: testa as funções puras em src/sentKit.js e
// src/queue.js e o conteúdo dos arquivos alterados.
//
// O problema: quando um envio era confirmado (manual, pelo Muse ou pela
// extensão), o item virava 'enviada' e o registro ia para Candidaturas —
// mas nada guardava QUAL currículo foi enviado, nem havia como abrir o PDF
// exato daquele envio a partir do registro.
//
// A correção: na confirmação, o item da fila e o registro em Candidaturas
// ganham `sentKit` — uma referência pequena do kit enviado, sem bytes e
// sem URL assinada (a URL do PDF expira em 1h, então não é guardada):
// servidor { source: 'server', jobId, kitId, contentHash, at } e local
// { source: 'local', adapted, at }. "Ver o currículo enviado" abre o PDF
// exato guardado no servidor (pdf_url) ou regenera o PDF a partir da
// descrição do kit — e, sem servidor, usa o PDF do navegador. O anexo
// nunca trava o envio: falha ou timeout confirma sem anexo. O anexo vive
// no registro local (localStorage + user_state); persistir no servidor é
// follow-up (exige migration + endpoint).
//
// Negativos incluídos: ref inválida não anexa nem quebra; item nulo
// devolve como está; nada de base64/dataUrl guardado em sentKit; nenhuma
// migration nova criada; confirmMuseSent e museSendable intactos.
import { readFileSync, readdirSync } from 'node:fs'
import {
  buildServerSentKit, buildLocalSentKit, isValidSentKitRef,
  attachSentKit, attachSentKitToApp, sentKitLabel,
  pickSentKitSource, sentKitMatches,
} from '../src/sentKit.js'
import { appRecord, migrateQueue, confirmMuseSent, museSendable } from '../src/queue.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')
const FIXED = new Date('2026-12-08T12:00:00.000Z')
const serverRef = buildServerSentKit({ jobId: 'job-1', kitId: 'kit-9', contentHash: 'abc123' }, FIXED)
const localAdapted = buildLocalSentKit({ adapted: true }, FIXED)
const localBase = buildLocalSentKit({ adapted: false }, FIXED)

// 1. buildServerSentKit: ref completa ou null.
check('server: ref válida tem source, jobId, kitId, contentHash e at', serverRef?.source === 'server' && serverRef.jobId === 'job-1' && serverRef.kitId === 'kit-9' && serverRef.contentHash === 'abc123' && serverRef.at === '2026-12-08T12:00:00.000Z')
check('server: sem jobId vira null', buildServerSentKit({ kitId: 'k', contentHash: 'c' }, FIXED) === null)
check('server: sem kitId vira null', buildServerSentKit({ jobId: 'j', contentHash: 'c' }, FIXED) === null)
check('server: sem contentHash vira null', buildServerSentKit({ jobId: 'j', kitId: 'k' }, FIXED) === null)
check('server: jobId vazio vira null', buildServerSentKit({ jobId: '  ', kitId: 'k', contentHash: 'c' }, FIXED) === null)
check('server: data inválida usa a hora atual', /^\d{4}-\d{2}-\d{2}T/.test(buildServerSentKit({ jobId: 'j', kitId: 'k', contentHash: 'c' }, new Date('inválida'))?.at || ''))

// 2. buildLocalSentKit: adaptado ou base, sempre com at.
check('local: adaptado true', localAdapted?.source === 'local' && localAdapted.adapted === true && localAdapted.at === '2026-12-08T12:00:00.000Z')
check('local: adaptado false (base)', localBase?.source === 'local' && localBase.adapted === false)
check('local: sem adapted vira base', buildLocalSentKit({}, FIXED)?.adapted === false)

// 3. isValidSentKitRef: só refs com a forma certa.
check('válido: server', isValidSentKitRef(serverRef) === true)
check('válido: local', isValidSentKitRef(localAdapted) === true)
check('inválido: null', isValidSentKitRef(null) === false)
check('inválido: objeto vazio', isValidSentKitRef({}) === false)
check('inválido: server sem contentHash', isValidSentKitRef({ source: 'server', jobId: 'j', kitId: 'k', at: '2026-12-08T12:00:00.000Z' }) === false)
check('inválido: server com jobId vazio', isValidSentKitRef({ source: 'server', jobId: '', kitId: 'k', contentHash: 'c', at: '2026-12-08T12:00:00.000Z' }) === false)
check('inválido: local com adapted não-booleano', isValidSentKitRef({ source: 'local', adapted: 'sim', at: '2026-12-08T12:00:00.000Z' }) === false)
check('inválido: source desconhecido', isValidSentKitRef({ source: 'outro', at: '2026-12-08T12:00:00.000Z' }) === false)
check('inválido: sem at', isValidSentKitRef({ source: 'server', jobId: 'j', kitId: 'k', contentHash: 'c' }) === false)

// 4. attachSentKit / attachSentKitToApp: anexa válido, não toca o resto.
const item = { id: 'u', url: 'https://x/vaga', title: 'Arquiteta', status: 'enviada' }
const attached = attachSentKit(item, serverRef)
check('anexar: item ganha sentKit', attached.sentKit === serverRef)
check('anexar: preserva os demais campos', attached.title === 'Arquiteta' && attached.status === 'enviada')
check('anexar: não muta o original', !('sentKit' in item))
check('anexar: ref nula devolve o item sem tocar', attachSentKit(item, null) === item)
check('anexar: ref inválida devolve o item sem tocar', attachSentKit(item, {}) === item)
check('anexar: item nulo devolve como está', attachSentKit(null, serverRef) === null)
const rec = { id: 'r1', link: 'https://x/vaga', status: 'Enviada' }
check('anexar no registro: ganha sentKit', attachSentKitToApp(rec, localAdapted).sentKit === localAdapted)
check('anexar no registro: ref inválida não toca', attachSentKitToApp(rec, null) === rec)
check('anexar no registro: registro nulo devolve como está', attachSentKitToApp(null, serverRef) === null)

// 5. sentKitLabel: texto do botão, com a data.
check('rótulo server: kit da vaga com data', /Currículo enviado — kit da vaga \(\d{2}\/\d{2}\/\d{4}\)/.test(sentKitLabel(serverRef)))
check('rótulo local adaptado: PDF adaptado para a vaga', /PDF adaptado para a vaga/.test(sentKitLabel(localAdapted)))
check('rótulo local base: currículo base', /currículo base/.test(sentKitLabel(localBase)))
check('rótulo sem ref: vazio', sentKitLabel(null) === '')
check('rótulo com ref inválida: vazio', sentKitLabel({}) === '')

// 6. pickSentKitSource: de onde vem o PDF.
check('fonte: server + pdf_url → server-pdf', pickSentKitSource({ ref: serverRef, kitData: { pdf_url: 'https://x/p.pdf', job: { title: 'v' } }, extInstalled: false }) === 'server-pdf')
check('fonte: server + job sem pdf_url → server-regen', pickSentKitSource({ ref: serverRef, kitData: { job: { title: 'v', description: 'd' } }, extInstalled: false }) === 'server-regen')
check('fonte: server sem kitData + extensão → local-adapted', pickSentKitSource({ ref: serverRef, kitData: null, extInstalled: true }) === 'local-adapted')
check('fonte: server sem kitData + sem extensão → local-base', pickSentKitSource({ ref: serverRef, kitData: null, extInstalled: false }) === 'local-base')
check('fonte: local + extensão → local-adapted', pickSentKitSource({ ref: localAdapted, extInstalled: true }) === 'local-adapted')
check('fonte: local + sem extensão → local-base', pickSentKitSource({ ref: localBase, extInstalled: false }) === 'local-base')
check('fonte: sem ref → none', pickSentKitSource({ ref: null, extInstalled: true }) === 'none')
check('fonte: ref inválida → none', pickSentKitSource({ ref: {}, extInstalled: true }) === 'none')

// 7. sentKitMatches: é o kit exato desta vaga?
check('match: jobId e contentHash iguais', sentKitMatches(serverRef, 'job-1', 'abc123') === true)
check('match: jobId diferente não casa', sentKitMatches(serverRef, 'job-2', 'abc123') === false)
check('match: contentHash diferente não casa', sentKitMatches(serverRef, 'job-1', 'zzz') === false)
check('match: ref local nunca casa', sentKitMatches(localAdapted, 'job-1', 'abc123') === false)
check('match: ref nula não casa', sentKitMatches(null, 'job-1', 'abc123') === false)

// 8. appRecord carrega o sentKit para Candidaturas.
const withKit = appRecord({ platform: 'gupy', company: 'ACME', title: 'Arquiteta', url: 'https://gupy.io/job/1', sentKit: serverRef })
check('appRecord: carrega sentKit', withKit.sentKit === serverRef)
check('appRecord: continua Enviada', withKit.status === 'Enviada')
const withoutKit = appRecord({ platform: 'gupy', company: 'ACME', title: 'Arquiteta', url: 'https://gupy.io/job/1' })
check('appRecord: sem sentKit não cria o campo', !('sentKit' in withoutKit))

// 9. migrateQueue: a mescla de duplicatas preserva o sentKit.
const dupLoser = { id: 'https://gupy.io/job/1', url: 'https://gupy.io/job/1', title: 'Arquiteta', company: 'ACME', status: 'enviada', sentKit: serverRef }
const dupWinnerNoKit = { id: 'https://gupy.io/job/1', url: 'https://gupy.io/job/1', title: 'Arquiteta', company: 'ACME', status: 'enviada' }
const merged = migrateQueue([dupLoser, dupWinnerNoKit]).items
check('mescla: sentKit do perdedor sobrevive quando o vencedor não tem', merged.length === 1 && merged[0].sentKit === serverRef, JSON.stringify(merged.map((m) => m.sentKit)))
const merged2 = migrateQueue([dupWinnerNoKit, { ...dupLoser, sentKit: localAdapted }]).items
check('mescla: sentKit do vencedor é mantido', merged2.length === 1 && merged2[0].sentKit === localAdapted)
const merged3 = migrateQueue([{ ...dupWinnerNoKit }, { ...dupWinnerNoKit }]).items
check('mescla: sem sentKit em nenhuma cópia, não cria o campo', merged3.length === 1 && !('sentKit' in merged3[0]))

// 10. Fiação em src/ApplyQueue.jsx.
const aq = file('src/ApplyQueue.jsx')
check('ApplyQueue importa os helpers de sentKit', /from '\.\/sentKit'/.test(aq))
check('ApplyQueue: resolveSentKitRef existe com timeout', /const resolveSentKitRef = async \(q, \{ timeoutMs = 4000 \}/.test(aq))
check('ApplyQueue: resolveSentKitRef usa getKit(queueId)', /getKit\(q\.queueId\)/.test(aq))
check('ApplyQueue: resolveSentKitRef cai para o PDF local', /buildLocalSentKit\(\{ adapted: !!\(q\?\.cvHighlights\?\.length \|\| q\?\.cvAt\) \}\)/.test(aq))
check('ApplyQueue: confirmManual virou async', /const confirmManual = async \(q, outcome/.test(aq))
check('ApplyQueue: confirmManual resolve e anexa só para enviada', /if \(outcome === 'enviada'\) \{\s*\n?\s*const ref = await resolveSentKitRef\(q\)\s*\n?\s*if \(ref\) updated = attachSentKit\(updated, ref\)/.test(aq))
check('ApplyQueue: confirmMuse virou async e anexa', /const confirmMuse = async \(q, evidence/.test(aq) && /attachSentKit\(updated, ref\)/.test(aq))
check('ApplyQueue: upsert em apps preserva o sentKit', /sentKit: rec\.sentKit/.test(aq))
check('ApplyQueue: efeito da extensão resolve o sentKit dos enviados', /q\.status === 'enviada' && q\.confirmedMode === 'extension' && q\.queueId && !q\.sentKit/.test(aq))
check('ApplyQueue: patch da extensão tem guarda !prev.sentKit', /!y\.sentKit \? attachSentKit\(y, ref\)/.test(aq) && /!x\.sentKit \? attachSentKitToApp\(x, ref\)/.test(aq))
check('ApplyQueue: openKit faz backfill do enviado antigo', /q\.status === 'enviada' && !q\.sentKit && r\.kit/.test(aq))
check('ApplyQueue: viewSentKit existe e abre o pdf_url', /const viewSentKit = async \(q\)/.test(aq) && /window\.open\(r\.pdf_url, '_blank', 'noopener,noreferrer'\)/.test(aq))
check('ApplyQueue: viewSentKit regenera o PDF do kit quando não há pdf_url', /jobPdf\(resume, r\.job\.description \|\| '', r\.job\.title \|\| q\.title\)/.test(aq))
check('ApplyQueue: viewSentKit não muda status (sem setJobCv)', !/viewSentKit[\s\S]{0,2000}setJobCv/.test(aq))
check('ApplyQueue: cartão do enviado tem "Ver o currículo enviado" (no menu "Ações")', /q\.status === 'enviada' && q\.sentKit && <button role="menuitem" onClick=\{\(\) => \{ setOpenMenuId\(null\); viewSentKit\(q\) \}\}/.test(aq) && /Ver o currículo enviado/.test(aq))
check('ApplyQueue: botão usa o rótulo do sentKit', /title=\{sentKitLabel\(q\.sentKit\)\}/.test(aq))
check('ApplyQueue: falha ao abrir mostra mensagem no item', /Não consegui abrir o currículo enviado agora\. Tente abrir o kit da vaga\./.test(aq))

// 11. Fiação em src/App.jsx (tabela Candidaturas registradas).
const app = file('src/App.jsx')
check('App.jsx importa getKit', /getServerQueue, confirmServer, getServerUsage, getKit \} from '\.\/kitApi'/.test(app))
check('App.jsx passa resume ao Applications', /<Applications apps=\{apps\} setApps=\{setApps\} excluded=\{exclusionList\(prefs, resume\)\.all\} ext=\{ext\} resume=\{resume\} \/>/.test(app))
check('App.jsx: Applications recebe resume', /function Applications\(\{ apps, setApps, excluded, ext, resume \}\)/.test(app))
check('App.jsx: Applications tem viewSentKit', /const viewSentKit = async \(a\)/.test(app))
check('App.jsx: tabela ganha a coluna Currículo', /'Currículo'/.test(app))
check('App.jsx: colSpan da linha vazia é 8', /colSpan="8"/.test(app))
check('App.jsx: linha tem o botão com o rótulo', /title=\{sentKitLabel\(a\.sentKit\)\}/.test(app) && /Ver o currículo enviado/.test(app))

// 12. Negativos: nada de bytes no anexo, nenhuma migration nova.
const sentKitSrc = file('src/sentKit.js')
check('sentKit.js: nada de base64/dataUrl guardado', !/base64|dataUrl/.test(sentKitSrc))
const queueSrc = file('src/queue.js')
check('queue.js appRecord: nada de dataUrl', !/appRecord[\s\S]{0,800}dataUrl/.test(queueSrc))
const migrations = readdirSync(new URL('../supabase/migrations', import.meta.url))
check('nenhuma migration nova para o anexo', !migrations.some((m) => /sent_kit|curriculo|anexo/i.test(m)), migrations.join(', '))

// 13. Não-regressão: confirmação do Muse e enviáveis intactos.
check('confirmMuseSent continua marcando enviada (muse)', confirmMuseSent({ id: 'u', status: 'fila' })?.status === 'enviada' && confirmMuseSent({ id: 'u', status: 'fila' })?.confirmedMode === 'muse')
check('confirmMuseSent sem item devolve null', confirmMuseSent(null) === null)
check('museSendable intacto (fila ou kit)', museSendable([{ status: 'fila' }, { status: 'kit' }, { status: 'enviada' }]).length === 2)
check('queue.js: confirmMuseSent com confirmedMode muse', /confirmedMode: 'muse'/.test(queueSrc))
check('queue.js: appRecord carrega sentKit do item', /sentKit: item\.sentKit/.test(queueSrc))
check('queue.js: mescla carrega sentKit do perdedor', /sentKit: winner\.sentKit \|\| loser\.sentKit/.test(queueSrc))

check('arquivo do check existe', true)

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-curriculo-anexado: tudo certo')
process.exit(failures ? 1 : 0)
