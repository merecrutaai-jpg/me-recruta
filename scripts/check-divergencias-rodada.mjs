// Verificação das divergências da rodada de busca e envio de 08/12/2026.
// Roda com `node scripts/check-divergencias-rodada.mjs`. Não precisa de
// navegador nem de rede: testa as funções puras e o conteúdo dos arquivos
// alterados.
//
// 1. "Baixar PDF do kit" não produzia arquivo para vagas fora do servidor:
//    makeCv dependia da extensão (jobText, até 120s sem resposta), engolia
//    o erro e o diálogo fechava mesmo assim. Agora o download é real (anchor
//    download) e, sem extensão, sai o currículo base — avisado.
// 2. Contadores diários conflitantes: "Envio diário" lia o log local da
//    extensão (zerado no celular) e "Uso de hoje" contava os envios reais.
//    Agora as duas telas usam a mesma fonte (usageToday + servidor).
// 3. "Buscada às" não atualizava para Catho/LinkedIn/Indeed: só o botão do
//    painel marcava a busca; a aba de busca abria os links sem marcar.
//    Agora os dois caminhos usam o mesmo helper.
// 4. "Preparar fila" dizia "5 kits prontos" e o filtro mostrava 4: a
//    mensagem usava o `prepared` do servidor (inclui cache e itens sem
//    correspondente local). Agora conta o que mudou na fila local e diz
//    quantas vagas só existem no navegador.
// 5. A busca rotulava 21 vagas "na fila" com o filtro contando 2: o rótulo
//    era só "está na fila", sem olhar o estado. Agora mostra o estado real.
// 6. Kit da STARK com "Inglês" para "quais idiomas você fala
//    fluentemente?": só diagnóstico (nenhum dado alterado aqui) — a
//    pergunta não tem regra fixa (vai para a IA), a validação aceita
//    "Inglês" porque a palavra está no currículo, e o banco só preenche
//    respostas vazias, nunca corrige a da IA.
//
// Negativos incluídos: sem currículo não há PDF; plataforma desconhecida
// não marca busca; sem resultado de kit a fila não muda; item sem
// correspondente local não conta como kit pronto; pergunta de idiomas sem
// regra fixa; banco não sobrescreve resposta da IA.
import { readFileSync } from 'node:fs'
import {
  markMuseSearchOpened, prepareLocalSummary, applyPrepareResults,
  usageToday, qaKey, QUEUE_LABEL,
} from '../src/queue.js'
import { ruleAnswer, validateAuto } from '../functions/api/answers.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

const aq = file('src/ApplyQueue.jsx')
const queueJs = file('src/queue.js')
const jobKit = file('src/JobKit.jsx')
const searchJs = file('src/Search.jsx')
const genKit = file('lib/generate-kit.js')

// 1. PDF do kit: download real, com fallback para o currículo base.
check('pdf: makeCv sem extensão usa o PDF base, não jobText', /const makeCv = async \(q\) => \{[\s\S]*?if \(ext\.installed\) \{[\s\S]*?const f = basePdf\(resume\)/.test(aq))
check('pdf: download por anchor (arquivo real), não window.open', /const downloadDataUrl = \(f\) => \{[\s\S]*?a\.download = f\.name[\s\S]*?a\.click\(\)/.test(aq) && /downloadDataUrl\(f\)/.test(aq) && !/window\.open\(\)/.test(aq.slice(aq.indexOf('const makeCv'), aq.indexOf('const downloadLocalKit'))))
check('pdf: sem currículo, makeCv lança erro claro', /if \(!resume\.trim\(\)\) throw new Error\('Cadastre o currículo base antes de baixar o PDF\.'\)/.test(aq))
check('pdf: downloadLocalKit não fecha o diálogo (negativo)', !/setKitItem\(null\)/.test(aq.slice(aq.indexOf('const downloadLocalKit'), aq.indexOf('const localPdfHint'))))
check('pdf: falha mostra o erro no diálogo e mantém aberto', /catch \(e\) \{ setKitError\(String\(e\?\.message \|\| e\)\) \}/.test(aq))
check('pdf: sucesso sem adaptação avisa que é o currículo base', /Baixei o currículo base/.test(aq) && /sem adaptação para esta vaga/.test(aq))
check('pdf: PDF base não vira Kit pronto (negativo)', /const f = basePdf\(resume\)[\s\S]*?cvAt: new Date\(\)\.toISOString\(\) \} : y\)\)\)/.test(aq) && !/status: y\.status === 'fila' \? 'kit'/.test(aq.slice(aq.indexOf('const f = basePdf(resume)'), aq.indexOf('const downloadLocalKit'))))
check('pdf: diálogo mostra o aviso de download e o hint do PDF local', /notice=\{kitDownloadNote\}/.test(aq) && /localPdfHint=\{localPdfHint\}/.test(aq) && /notice && <p className="mt-3 text-sm text-emerald-700">\{notice\}<\/p>/.test(jobKit))
check('pdf: hint sem extensão fala em currículo base, não "mesmo conteúdo"', /\? 'O PDF do servidor[^']*com o mesmo conteúdo\.'[\s\S]*?: 'Sem a extensão, o botão acima baixa o currículo base/.test(aq))

// 2. Contadores: uma única fonte da verdade.
const day = new Date()
const today = day.toLocaleDateString('pt-BR')
const usage = usageToday({
  queue: [
    { url: 'https://www.catho.com.br/vagas/x/1', platform: 'catho', status: 'enviada', confirmedAt: day.toISOString() },
    { url: 'https://www.linkedin.com/jobs/view/2', platform: 'linkedin', status: 'enviada', confirmedAt: day.toISOString() },
    { url: 'https://br.indeed.com/viewjob?jk=3', platform: 'indeed', status: 'enviada', confirmedAt: day.toISOString() },
    { url: 'https://www.catho.com.br/vagas/x/4', platform: 'catho', status: 'fila' },
  ],
  apps: [{ link: 'https://www.linkedin.com/jobs/view/2', platform: 'linkedin', status: 'Enviada', date: today }],
  prefs: { autoApply: { enabled: true, hour: 9, platforms: { catho: { on: true, limit: 35 }, linkedin: { on: true, limit: 30 }, indeed: { on: true, limit: 30 } } } },
})
check('uso: conta envios únicos do dia por plataforma (fila + registro)', usage.rows.find((r) => r.id === 'catho')?.used === 1 && usage.rows.find((r) => r.id === 'linkedin')?.used === 1 && usage.rows.find((r) => r.id === 'indeed')?.used === 1, JSON.stringify(usage.rows.map((r) => [r.id, r.used])))
check('uso: mesma vaga confirmada na fila e no registro conta uma vez', usage.rows.find((r) => r.id === 'linkedin')?.used === 1)
check('uso: sem envios, tudo zero (negativo)', usageToday({ queue: [], apps: [], prefs: {} }).rows.every((r) => r.used === 0))
check('uso: linha "Envio diário" usa a mesma fonte de "Uso de hoje"', /Envio diário: \{auto\.enabled \? `ligado a partir das \$\{auto\.hour\}h — ` \+ usageShown\.filter\(\(r\) => r\.ready\)\.map\(\(r\) => `\$\{r\.name\} \$\{r\.on \? `\$\{r\.used\}\/\$\{r\.limit\} hoje` : 'pausado'\}`\)/.test(aq))
check('uso: "Envio diário" não lê mais o log da extensão (negativo)', !/todayLog/.test(aq) && !/todayKey/.test(aq))
check('uso: overlay do servidor igual ao do UsagePanel', /getServerUsage\(\)\.then\(\(r\) => \{ if \(alive && r\.ok && r\.source === 'server'\) setServerUsed\(r\.used/.test(aq))

// 3. "Buscada às": os dois caminhos marcam.
const base = { jobs: [], at: null, terms: ['Engenheira de Software'] }
const marked = markMuseSearchOpened(base, 'linkedin', new Date('2026-12-08T11:00:00-03:00'))
check('busca: marca a plataforma com searchedAt', marked.platforms?.linkedin?.searchedAt === '2026-12-08T14:00:00.000Z' && marked.platforms?.linkedin?.found === null, JSON.stringify(marked.platforms))
check('busca: preserva vagas, termos e as outras plataformas', marked.jobs === base.jobs && marked.terms === base.terms && markMuseSearchOpened(marked, 'catho', new Date('2026-12-08T12:00:00-03:00')).platforms?.linkedin?.searchedAt === '2026-12-08T14:00:00.000Z')
check('busca: plataforma desconhecida não toca no estado (negativo)', markMuseSearchOpened(base, 'outra-plataforma') === base)
check('busca: sem estado anterior, cria a forma padrão', markMuseSearchOpened(null, 'indeed').jobs.length === 0 && !!markMuseSearchOpened(null, 'indeed').platforms?.indeed?.searchedAt)
check('busca: painel usa o helper', /setMuseSearch\(\(s\) => markMuseSearchOpened\(s, platformId\)\)/.test(aq))
check('busca: aba de busca grava a marca ao abrir o link', /onClick=\{\(\) => recordSearchOpened\(l\.id\)\}/.test(searchJs) && /markMuseSearchOpened\(current, platformId, now\)/.test(searchJs) && /setLocal\(MUSE_SEARCH_KEY, next\)/.test(searchJs) && /pushRemote\(MUSE_SEARCH_KEY, next\)/.test(searchJs))

// 4. "Preparar fila": a mensagem conta o que mudou na fila local.
const before = [
  { id: 's1', queueId: 'job-s1', status: 'fila', platform: 'solides' },
  { id: 's2', queueId: 'job-s2', status: 'fila', platform: 'solides' },
  { id: 's3', queueId: 'job-s3', status: 'fila', platform: 'solides' },
  { id: 't', queueId: 'job-teste', status: 'fila', platform: 'outra' },
  { id: 'l1', status: 'fila', platform: 'linkedin' },
  { id: 'l2', status: 'fila', platform: 'indeed' },
  { id: 'l3', status: 'fila', platform: 'catho' },
  { id: 'l4', status: 'fila', platform: 'gupy' },
  { id: 'l5', status: 'fila', platform: 'linkedin' },
  { id: 'l6', status: 'fila', platform: 'indeed' },
  { id: 'l7', status: 'fila', platform: 'catho' },
  { id: 'l8', status: 'fila', platform: 'gupy' },
  { id: 'l9', status: 'fila', platform: 'linkedin' },
]
const results = [
  { job_id: 'job-s1', status: 'kit', match_score: 80 },
  { job_id: 'job-s2', status: 'kit', match_score: 75 },
  { job_id: 'job-s3', status: 'kit', match_score: 70 },
  { job_id: 'job-teste', status: 'kit', match_score: 0 },
  // Quinto kit do servidor sem correspondente local (o "5" que o filtro não via).
  { job_id: 'job-sem-local', status: 'kit', match_score: 60 },
]
const after = applyPrepareResults(before, results)
const sum = prepareLocalSummary(before, after)
check('prepare: 5 no servidor viram 4 na fila local (o 5º não tem item)', sum.newlyReady === 4 && after.filter((q) => q.status === 'kit').length === 4, JSON.stringify(sum))
check('prepare: 9 vagas Na fila sem kit, 9 só no navegador', sum.stillPending === 9 && sum.localOnly === 9, JSON.stringify(sum))
check('prepare: kit já pronto não conta como novo (negativo)', prepareLocalSummary(after, applyPrepareResults(after, results)).newlyReady === 0 && prepareLocalSummary(after, applyPrepareResults(after, results)).alreadyReady === 4)
check('prepare: sem resultados com kit, nada muda (negativo)', prepareLocalSummary(before, applyPrepareResults(before, [{ job_id: 'job-s1', status: 'pulado' }])).newlyReady === 0)
check('prepare: mensagem usa o resumo local, não o prepared do servidor', /const sum = prepareLocalSummary\(queue, after\)/.test(aq) && /sum\.newlyReady > 0/.test(aq) && !/const done = r\.prepared/.test(aq))
check('prepare: mensagem diz quantas só existem no navegador e quantas faltam', /só existe\(m\) neste navegador/.test(aq) && /ainda faltam \$\{sum\.stillPending\} na fila/.test(aq))

// 5. Rótulo da busca: o estado real da vaga.
check('rótulo: lista usa o estado real via QUEUE_LABEL, sem "na fila" fixo', /QUEUE_LABEL\[hit\.status\] \|\| hit\.status/.test(aq) && !/na fila<\/span>/.test(aq))
check('rótulo: Enviada, Na fila e Kit pronto têm rótulos distintos', QUEUE_LABEL.enviada === 'Enviada' && QUEUE_LABEL.fila === 'Na fila' && QUEUE_LABEL.kit === 'Kit pronto' && QUEUE_LABEL.voce === 'Precisa de você')
check('rótulo: vaga fora da fila continua com "Adicionar à fila" (negativo)', /Adicionar à fila<\/button>/.test(aq) && /\{hit\s*\? <span/.test(aq))

// 6. STARK "Inglês": só diagnóstico — a causa está no mecanismo, não no dado.
// A pergunta prevista não tem regra fixa: ruleAnswer devolve null e a
// resposta vem da IA; a validação aceita "Inglês" porque a palavra está no
// currículo (não julga fluência); e o banco só preenche respostas vazias.
const resumeEn = 'Engenheira de Software\nIdiomas: português fluente, inglês básico a intermediário (Duolingo 90).'
check('stark: pergunta de idiomas não tem regra fixa (vai para a IA)', ruleAnswer({ label: 'Quais idiomas você fala fluentemente?' }, { resume: resumeEn, prefs: {}, job: '' }) === null)
check('stark: validação aceita "Inglês" com evidência do currículo', validateAuto([{ id: 'q1', label: 'Quais idiomas você fala fluentemente?' }], { respostas: [{ id: 'q1', resposta: 'Inglês', evidencia: 'inglês básico a intermediário' }] }, resumeEn, '').find((a) => a.id === 'q1')?.resposta === 'Inglês')
check('stark: chave do banco corrigida não bate com a pergunta prevista', qaKey('Quais idiomas você fala fluentemente?') !== qaKey('Qual seu nivel de ingles nao e um requisito obrigatorio'), `${qaKey('Quais idiomas você fala fluentemente?')} x ${qaKey('Qual seu nivel de ingles nao e um requisito obrigatorio')}`)
check('stark: banco só preenche resposta vazia, nunca corrige a da IA', /if \(known && !a\.resposta\) \{ a\.resposta = known/.test(genKit))

if (failures) { console.log(`\ncheck-divergencias-rodada: ${failures} falha(s).`); process.exit(1) }
console.log('\ncheck-divergencias-rodada: todas as verificações passaram.')
