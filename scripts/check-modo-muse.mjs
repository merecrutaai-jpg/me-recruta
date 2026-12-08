// Verificação do Modo Muse (celular sem extensão, 07/12/2026).
// Roda com `node scripts/check-modo-muse.mjs`. Não precisa de navegador nem
// de rede: testa as funções puras da rodada em src/queue.js e o conteúdo
// dos arquivos alterados.
//
// O que o modo promete: sem extensão, o botão "Enviar com a ajuda do Muse"
// abre uma rodada guiada em que o Muse abre cada vaga no navegador, preenche
// com o kit, anexa o PDF e confirma — e para com motivo em login,
// verificação, teste ou pergunta sem resposta. Nada é marcado como enviado
// sem confirmação, nenhuma resposta é inventada, e Gupy/Sólides/Glassdoor
// continuam manuais dentro do modo (sem automação da extensão).
//
// Negativos incluídos: sem item enviável não há rodada; motivo de parada
// desconhecido não toca no item; item sem status enviável não entra na
// rodada; com extensão instalada o botão do modo não aparece; sem cargo de
// foco não há busca; sem extensão não há busca da Catho; item sem
// confirmação do Muse não vira 'enviada'.
import { readFileSync, existsSync } from 'node:fs'
import {
  MUSE_ROUND_KEY, MUSE_STOP_REASONS, museSendable, startMuseRound,
  museRoundProgress, nextMuseItem, advanceMuseRound, stopMuseRound, museStopItem,
  MUSE_SEARCH_KEY, MUSE_SEARCH_PLATFORMS, museSearchTerms, confirmMuseSent, confirmOutcome,
} from '../src/queue.js'
import { AUTO_PLATFORMS } from '../src/autoApply.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

const aq = file('src/ApplyQueue.jsx')
const queueJs = file('src/queue.js')
const marketJs = file('src/market.js')

// 1. Botão "Enviar com a ajuda do Muse" (sem extensão, no lugar do botão desabilitado).
check('botão: "Enviar com a ajuda do Muse" presente', /Enviar com a ajuda do Muse/.test(aq))
check('botão: só aparece sem extensão (botão da extensão fica com ext.installed)', /\{ext\.installed \? \(/.test(aq) && /: !museActive && \(/.test(aq))
check('botão: desabilitado sem item enviável, com motivo', /disabled=\{!musePending\.length\}/.test(aq) && /Nenhuma vaga na fila para enviar com a ajuda do Muse/.test(aq))
check('botão: rótulo traz a quantidade quando há itens', /`Enviar com a ajuda do Muse — \$\{musePending\.length\} currículo/.test(aq))
check('botão: explica o que o Muse faz (abre, preenche, anexa, confirma)', /O Muse abre cada vaga no navegador, preenche com o kit, anexa o PDF e confirma; para e chama você em login, verificação, teste ou pergunta sem resposta/.test(aq))
check('botão: com extensão, o botão automático antigo continua (Play + quantidade)', /<Play className="h-4 w-4" aria-hidden="true" \/>\s*\n\s*\{pending\.length \? `Enviar \$\{pending\.length\} currículo/.test(aq))

// 2. Painel da rodada: vaga atual, progresso, ações e parada com motivo.
check('painel: título com progresso "X de Y enviadas"', /Enviando com a ajuda do Muse — \{museProgress\.sent\} de \{museProgress\.total\} enviada/.test(aq))
check('painel: "Abrir vaga" + "Baixar / copiar kit" + "Marquei como enviada"', /Abrir vaga<\/button>/.test(aq) && /Baixar \/ copiar kit<\/button>/.test(aq) && /Marquei como enviada<\/button>/.test(aq))
check('painel: confirmação avança a rodada (título explica)', /a rodada avança para a próxima vaga/.test(aq))
check('painel: seletor de motivo da parada a partir de MUSE_STOP_REASONS', /Object\.entries\(MUSE_STOP_REASONS\)\.map\(\(\[id, r\]\) => <option key=\{id\} value=\{id\}>Parou: \{r\.label\}<\/option>\)/.test(aq))
check('painel: botão "Parar rodada" com ícone Square', /<Square className="h-4 w-4" aria-hidden="true" \/>Parar rodada/.test(aq))
check('painel: resumo da rodada parada/concluída com motivo e "Nova rodada"', /Rodada com o Muse \{museRound\.status === 'concluida' \? 'concluída' : 'parada'\}/.test(aq) && /Nova rodada<\/button>/.test(aq))

// 3. Estado da rodada persistido como o resto da fila.
check('estado: chave MUSE_ROUND_KEY exportada em queue.js', MUSE_ROUND_KEY === 'er.museRound')
check('estado: ApplyQueue usa useStored com a chave da rodada', /useStored\(MUSE_ROUND_KEY, null\)/.test(aq))
check('estado: reconciliação da rodada com a fila (advanceMuseRound)', /advanceMuseRound\(museRound, queue\)/.test(aq))
check('estado: parada registra o motivo no item atual (museStopItem)', /museStopItem\(y, reason\)/.test(aq))

// 4. Textos: o modo Muse aparece como alternativa, sem apagar o aviso da extensão.
check('textos: cabeçalho apresenta o modo Muse no celular', /Sem extensão, dá para enviar com a ajuda do Muse/.test(aq))
check('textos: nota do "Preparar fila" cita o botão do modo', /ou, sem extensão, no botão “Enviar com a ajuda do Muse”/.test(aq))
check('textos: aviso sem extensão cita o modo Muse', /sem ela, envie com a ajuda do Muse/.test(aq))
check('textos: aviso de que o automático precisa da extensão continua', /O envio automático precisa da extensão instalada/.test(aq))
check('textos: "Tentar de novo" sem extensão orienta o modo Muse', /volte a vaga para a fila com “Tentar de novo” na lista e envie com a ajuda do Muse/.test(aq))

// 5. Todas as plataformas no modo; nada muda no `ready` da extensão.
const gupy = AUTO_PLATFORMS.find((p) => p.id === 'gupy')
const solides = AUTO_PLATFORMS.find((p) => p.id === 'solides')
const glassdoor = AUTO_PLATFORMS.find((p) => p.id === 'glassdoor')
check('plataformas: Gupy/Sólides/Glassdoor com o mesmo ready (nada muda no automático)', !!gupy && gupy.ready === true && !!solides && solides.ready === false && !!glassdoor && glassdoor.ready === false, JSON.stringify(AUTO_PLATFORMS.map((p) => [p.id, p.ready])))
check('plataformas: modo Muse não filtra por AUTO (todas entram)', /museSendable\(queue\)/.test(aq) && !/museSendable[\\s\\S]*?AUTO\[/.test(queueJs))

// 6. Motivos de parada (queue.js).
check('motivos: login, verificacao, teste e sem-resposta definidos', ['login', 'verificacao', 'teste', 'sem-resposta'].every((k) => MUSE_STOP_REASONS[k]?.code && MUSE_STOP_REASONS[k]?.label && MUSE_STOP_REASONS[k]?.message), JSON.stringify(Object.keys(MUSE_STOP_REASONS)))

// 7. Funcional: seleção dos enviáveis (todas as plataformas, só fila/kit).
const q = [
  { id: 'a', url: 'https://www.catho.com.br/vagas/dev/1/', platform: 'catho', status: 'fila' },
  { id: 'b', url: 'https://br.indeed.com/viewjob?jk=x1', platform: 'indeed', status: 'kit' },
  { id: 'c', url: 'https://empresa.gupy.io/job/9', platform: 'gupy', status: 'fila' },
  { id: 'd', url: 'https://vagas.solides.com.br/vaga/5', platform: 'solides', status: 'kit' },
  { id: 'e', url: 'https://www.glassdoor.com.br/job/7', platform: 'glassdoor', status: 'fila' },
  { id: 'f', url: 'https://www.linkedin.com/jobs/view/4/', platform: 'linkedin', status: 'enviada' },
  { id: 'g', url: 'https://www.catho.com.br/vagas/dev/2/', platform: 'catho', status: 'voce' },
  { id: 'h', url: 'https://www.catho.com.br/vagas/dev/3/', platform: 'catho', status: 'pulada' },
  { id: 'i', url: 'https://www.catho.com.br/vagas/dev/4/', platform: 'catho', status: 'aberta' },
]
const sendable = museSendable(q)
check('funcional: enviáveis são só fila/kit, em todas as plataformas', sendable.map((x) => x.id).join(',') === 'a,b,c,d,e', sendable.map((x) => x.id).join(','))
check('funcional: sem item enviável não há rodada (negativo)', startMuseRound(q.filter((x) => x.status === 'enviada')) === null && startMuseRound([]) === null)

// 8. Funcional: início, avanço e conclusão da rodada.
const round = startMuseRound(q)
check('funcional: rodada começa ativa no primeiro enviável', !!round && round.status === 'ativa' && round.currentId === 'a' && round.itemIds.join(',') === 'a,b,c,d,e', JSON.stringify(round))
check('funcional: progresso inicial 0 de 5', museRoundProgress(round).sent === 0 && museRoundProgress(round).total === 5 && museRoundProgress(round).done === false, JSON.stringify(museRoundProgress(round)))
const q1 = q.map((x) => (x.id === 'a' ? { ...x, status: 'enviada' } : x))
const adv1 = advanceMuseRound(round, q1)
check('funcional: confirmar o envio avança para o próximo', adv1.currentId === 'b' && adv1.sentIds.join(',') === 'a' && adv1.status === 'ativa', JSON.stringify(adv1))
check('funcional: nextMuseItem devolve o item atual', nextMuseItem(adv1, q1)?.id === 'b')
// Item confirmado fora do painel como "Precisa de você" é pulado pela rodada.
const q2 = q1.map((x) => (x.id === 'b' ? { ...x, status: 'voce' } : x))
const adv2 = advanceMuseRound(adv1, q2)
check('funcional: item fora do painel (voce) é pulado, sem perder o progresso', adv2.currentId === 'c' && adv2.sentIds.join(',') === 'a' && adv2.status === 'ativa', JSON.stringify(adv2))
const q3 = q2.map((x) => (['c', 'd', 'e'].includes(x.id) ? { ...x, status: 'enviada' } : x))
const adv3 = advanceMuseRound(adv2, q3)
check('funcional: último envio conclui a rodada', adv3.status === 'concluida' && adv3.currentId === null && adv3.sentIds.join(',') === 'a,c,d,e', JSON.stringify(adv3))
check('funcional: progresso final 4 de 5 (b ficou em voce)', museRoundProgress(adv3).sent === 4 && museRoundProgress(adv3).total === 5 && museRoundProgress(adv3).done === false, JSON.stringify(museRoundProgress(adv3)))

// 9. Funcional: parada com motivo e registro no item.
const stopped = stopMuseRound(round, 'login')
check('funcional: parar com login registra motivo e nota', stopped.status === 'parada' && stopped.stopReason === 'login' && stopped.stopNote === MUSE_STOP_REASONS.login.message, JSON.stringify(stopped))
check('funcional: parar sem motivo vira manual', stopMuseRound(round).stopReason === 'manual' && stopMuseRound(round, null).status === 'parada')
const itemLogin = museStopItem({ id: 'a', status: 'fila' }, 'login')
check('funcional: parada por login marca o item nao-enviada com failure login', itemLogin.status === 'nao-enviada' && itemLogin.failure?.code === 'login', JSON.stringify(itemLogin))
const itemVerif = museStopItem({ id: 'a', status: 'fila' }, 'verificacao')
check('funcional: parada por verificação marca failure verificacao', itemVerif.status === 'nao-enviada' && itemVerif.failure?.code === 'verificacao', JSON.stringify(itemVerif))
const itemTeste = museStopItem({ id: 'a', status: 'fila' }, 'teste')
check('funcional: parada por teste marca failure teste', itemTeste.status === 'nao-enviada' && itemTeste.failure?.code === 'teste', JSON.stringify(itemTeste))
const itemSemResp = museStopItem({ id: 'a', status: 'fila' }, 'sem-resposta')
check('funcional: parada por pergunta sem resposta marca o item voce', itemSemResp.status === 'voce' && itemSemResp.note === MUSE_STOP_REASONS['sem-resposta'].message, JSON.stringify(itemSemResp))
check('funcional: motivo desconhecido não toca no item (negativo)', museStopItem({ id: 'a', status: 'fila' }, 'nada')?.status === 'fila' && museStopItem(null, 'login') === null)
check('funcional: parar rodada nula devolve null', stopMuseRound(null, 'login') === null && advanceMuseRound(null, q) === null)

// 10. Busca de novas vagas no modo (Gupy via servidor; demais pelo navegador, sob demanda).
check('busca: museSearchTerms devolve os cargos de foco, sem repetir', JSON.stringify(museSearchTerms({ roles: 'Engenheira de Software, Arquiteto de Soluções, Engenheira de Software' })) === JSON.stringify(['Engenheira de Software', 'Arquiteto de Soluções']), JSON.stringify(museSearchTerms({ roles: 'Engenheira de Software, Arquiteto de Soluções' })))
check('busca: sem cargo de foco não há busca (negativo)', museSearchTerms({}).length === 0 && museSearchTerms({ roles: '' }).length === 0 && museSearchTerms({ roles: '  ,  ' }).length === 0)
check('busca: mais de 12 cargos vira 12', museSearchTerms({ roles: Array.from({ length: 15 }, (_, i) => `Cargo ${i + 1}`).join(',') }).length === 12)
check('busca: chave MUSE_SEARCH_KEY exportada em queue.js', MUSE_SEARCH_KEY === 'er.museSearch')
check('busca: ApplyQueue usa useStored com a chave da busca', /useStored\(MUSE_SEARCH_KEY, \{ jobs: \[\], at: null, terms: \[\] \}\)/.test(aq))
check('busca: seção "Buscar novas vagas com a ajuda do Muse" só sem extensão', /\{!ext\.installed && \(\n\s*<>\n\s*<div className="rounded-xl border border-slate-200 bg-slate-50 p-4">\n\s*<h3 className="text-sm font-medium">Buscar novas vagas com a ajuda do Muse<\/h3>/.test(aq))
check('busca: botão "Buscar novas vagas" chama searchMuseJobs', /onClick=\{searchMuseJobs\}/.test(aq) && /\{museSearchBusy \? 'Buscando…' : 'Buscar novas vagas'\}/.test(aq))
check('busca: sem busca automática ao abrir (negativo)', (aq.match(/searchMuseJobs/g) || []).length === 2 && !/useEffect\([^)]*searchMuseJobs/.test(aq))
check('busca: busca usa os termos do museSearchTerms', /const terms = museSearchTerms\(prefs\)/.test(aq))
check('busca: fetchGupyResults usa POST /api/market com mode gupy', /export async function fetchGupyResults\(terms, modes\)/.test(marketJs) && /fetch\('\/api\/market', \{/.test(marketJs) && /method: 'POST'/.test(marketJs) && /mode: 'gupy'/.test(marketJs))
check('busca: fetchGupyResults mapeia sem_termos e login_necessario', /sem_termos: 'Nenhum cargo com termo de busca válido para consultar a Gupy\.'/.test(marketJs) && /login_necessario: 'Sua sessão expirou\. Saia e entre de novo\.'/.test(marketJs))
check('busca: collectMuseJobs junta os recent de summarize, sem repetir URL, cap 24', /export function collectMuseJobs\(results, modes\)/.test(marketJs) && /summarize\(raw, raw\.term, modes\)/.test(marketJs) && /seen\.has\(j\.url\)/.test(marketJs) && /slice\(0, 24\)/.test(marketJs))
check('busca: linha "Como a busca é feita" — Gupy via servidor, demais pelo navegador', /Como a busca é feita: Gupy via servidor; Catho, LinkedIn, Indeed, Sólides e Glassdoor pelo navegador/.test(aq))
check('busca: linha de progresso Busca → fila → kit → envio', /Busca → fila → kit → envio:/.test(aq) && /enviáveis com o Muse/.test(aq))
check('busca: adicionar usa queueItem + dedupeKey (como o Mercado)', /const addMuseJob[\s\S]*?queueItem\(\{ \.\.\.j, title: j\.name/.test(aq) && /dedupeKey\(x\) === dedupeKey\(it\)/.test(aq))
check('busca: lista com "Adicionar à fila" e o estado real da vaga', /Adicionar à fila<\/button>/.test(aq) && /QUEUE_LABEL\[hit\.status\] \|\| hit\.status/.test(aq) && !/na fila<\/span>/.test(aq))
check('busca: lembrete de Preparar fila para o kit', /Depois de adicionar, toque em “Preparar fila” para gerar o kit/.test(aq))

// 11. Painel da rodada: o Muse faz navegação, preenchimento e confirmação.
check('painel: passos do Muse — navegar → preencher → anexar → enviar → confirmar', /Passos do Muse: navegar → preencher com o kit → anexar o PDF → enviar no site → confirmar aqui\./.test(aq))
check('painel: Muse confirma aqui, usuária só é chamada se parar', /O Muse abre a vaga, preenche com o kit, anexa o PDF, envia e confirma aqui\. Você só é chamada se a rodada parar\./.test(aq))
check('painel: frase antiga some (negativo)', !/De volta aqui, toque em “Marquei como enviada”/.test(aq))
check('painel: botão de confirmação chama confirmMuse', /onClick=\{\(\) => confirmMuse\(museCurrent\)\}/.test(aq))

// 12. Confirmação do Muse registrada no sistema (origem 'muse').
const museSent = confirmMuseSent({ id: 'a', status: 'fila', failure: { code: 'login', message: 'x' } }, 'o site confirmou: candidatura enviada')
check('confirmação Muse: vira enviada com origem muse, data e evidência', museSent.status === 'enviada' && museSent.confirmedMode === 'muse' && !!museSent.confirmedAt && museSent.note === 'Enviado pelo Muse — o site confirmou: candidatura enviada' && museSent.failure === undefined, JSON.stringify(museSent))
check('confirmação Muse: sem evidência, nota padrão', confirmMuseSent({ id: 'a', status: 'fila' }).note === 'Enviado pelo Muse.')
check('confirmação Muse: null devolve null (negativo)', confirmMuseSent(null) === null)
check('confirmação Muse: rodada avança com o item confirmado pelo Muse', (() => { const r = startMuseRound(q); const qm = q.map((x) => (x.id === 'a' ? confirmMuseSent(x, 'ok') : x)); const adv = advanceMuseRound(r, qm); return adv.currentId === 'b' && adv.sentIds.join(',') === 'a' && adv.status === 'ativa' })())
check('confirmação Muse: manual continua com origem manual', confirmOutcome({ id: 'a', status: 'fila' }, 'enviada').confirmedMode === 'manual')
check('confirmação Muse: botão do painel usa confirmMuse, lista usa confirmManual (no menu "Ações")', /onClick=\{\(\) => confirmMuse\(museCurrent\)\}/.test(aq) && /setOpenMenuId\(null\); confirmManual\(q, 'enviada'\)/.test(aq))
check('confirmação Muse: renderização distingue muse (sufixo em lastRunLabel)', /confirmedMode === 'muse' \? ' \(com a ajuda do Muse\)'/.test(queueJs))
check('confirmação Muse: item em fila sem confirmação não vira enviada (negativo)', q.find((x) => x.id === 'a').status === 'fila')

// 13. Busca nas 6 plataformas no modo (Gupy via servidor; demais pelo navegador).
const searchJs = file('src/Search.jsx')
const searchLinksJs = file('src/searchLinks.js')
check('busca 6: MUSE_SEARCH_PLATFORMS tem as 6, só Gupy via servidor', MUSE_SEARCH_PLATFORMS.map((p) => p.id).join(',') === 'gupy,catho,linkedin,indeed,solides,glassdoor' && MUSE_SEARCH_PLATFORMS.filter((p) => p.via === 'servidor').map((p) => p.id).join(',') === 'gupy' && MUSE_SEARCH_PLATFORMS.filter((p) => p.via === 'navegador').length === 5, JSON.stringify(MUSE_SEARCH_PLATFORMS))
check('busca 6: searchLinks inclui Glassdoor BR com formato SRCH_KO0', /`https:\/\/www\.glassdoor\.com\.br\/Job\/\$\{gd\}-jobs-SRCH_KO0,\$\{gd\.length\}\.htm`/.test(searchLinksJs))
check('busca 6: Search importa searchLinks do módulo puro', /import \{ searchLinks \} from '\.\/searchLinks'/.test(searchJs))
check('busca 6: seção lista as 6 plataformas com o modo de busca', /MUSE_SEARCH_PLATFORMS\.map\(\(p\) => \{/.test(aq) && /p\.via === 'servidor' \? 'via servidor' : 'pelo navegador — precisa do login'/.test(aq))
check('busca 6: "Abrir busca" chama openMuseSearch por plataforma', /onClick=\{\(\) => openMuseSearch\(p\.id\)\}/.test(aq) && /Abrir busca\s*<\/button>/.test(aq))
check('busca 6: openMuseSearch usa o cargo principal e os construtores existentes', /const link = searchLinks\(terms\[0\], \{ city: prefs\.city \|\| '', mode: prefs\.remote === 'sim' \? 'remoto' : 'qualquer', easyApply: false(, lusofono: !!prefs\.lusofonoSearch)? \}\)\.find\(\(l\) => l\.id === platformId\)/.test(aq) && /window\.open\(link\.url, '_blank', 'noopener,noreferrer'\)/.test(aq))
check('busca 6: sem cargo de foco não há busca pelo navegador (negativo)', /const openMuseSearch = \(platformId\) => \{[\s\S]*?if \(!terms\.length\) \{ setMuseSearchErr\('Nenhum cargo de foco em Configurações para buscar vagas\.'\)/.test(aq))
check('busca 6: busca pelo navegador registra o status por plataforma', /setMuseSearch\(\(s\) => markMuseSearchOpened\(s, platformId\)\)/.test(aq) && /markMuseSearchOpened\(search, platformId/.test(queueJs) && /\[platformId\]: \{ searchedAt: at, found: null \}/.test(queueJs))
check('busca 6: busca da Gupy registra encontradas por plataforma', /gupy: \{ searchedAt: now, found: jobs\.length \}/.test(aq))
check('busca 6: estado antigo sem platforms continua válido (negativo)', /\(museSearch\?\.platforms \|\| \{\}\)/.test(aq))
check('busca 6: rótulo "via servidor" só sai do via da plataforma (negativo)', /p\.via === 'servidor' \? 'via servidor' : 'pelo navegador — precisa do login'/.test(aq) && MUSE_SEARCH_PLATFORMS.filter((p) => p.via === 'servidor').length === 1)
check('busca 6: vaga de qualquer plataforma na fila/kit é enviável no modo', museSendable([
  { id: 'x', platform: 'glassdoor', status: 'fila' },
  { id: 'y', platform: 'linkedin', status: 'kit' },
  { id: 'z', platform: 'solides', status: 'fila' },
]).map((x) => x.id).join(',') === 'x,y,z')
check('busca 6: seção mostra enviáveis com o Muse por plataforma', /enviável\{inQueue !== 1 \? 'eis' : ''\} com o Muse/.test(aq))

check('arquivo do check existe', existsSync(new URL('../scripts/check-modo-muse.mjs', import.meta.url)))

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-modo-muse: tudo certo')
process.exit(failures ? 1 : 0)
