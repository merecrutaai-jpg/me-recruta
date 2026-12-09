// Verificação do Glassdoor como plataforma de envio manual (07/12/2026).
// Roda com `node scripts/check-plataforma-glassdoor.mjs`. Não precisa de
// navegador nem de rede: testa as funções puras e o conteúdo dos arquivos.
//
// O Glassdoor entra SÓ no envio manual (kit + abrir a vaga), como Gupy e
// Sólides: sem automação da extensão, sem busca de mercado e sem salários
// no servidor — o probe de 07/12/2026 (PR #17) provou que o Glassdoor
// bloqueia o servidor (HTTP 403 + página de segurança anti-bot).
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { detectPlatform } from '../lib/kit.js'
import { PLATFORMS } from '../src/platforms.js'
import { AUTO_PLATFORMS } from '../src/autoApply.js'
import { usageToday, platformFromUrl } from '../src/queue.js'
import { DEFAULT_LIMITS, resolvePlatformLimit } from '../functions/api/queue/prepare.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

const kit = file('lib/kit.js')
const qjs = file('src/queue.js')
const applyQueue = file('src/ApplyQueue.jsx')
const kitApi = file('src/kitApi.js')
const importJs = file('functions/api/jobs/import.js')

// 1. Glassdoor definido como plataforma (manual, como Gupy/Sólides).
const gd = PLATFORMS.find((p) => p.id === 'glassdoor')
check('Glassdoor em PLATFORMS', !!gd && gd.name === 'Glassdoor', JSON.stringify(gd))
check('Glassdoor com cor distinta', !!gd && typeof gd.color === 'string' && gd.color.startsWith('bg-') && PLATFORMS.filter((p) => p.color === gd.color).length === 1, gd?.color || '')
check('Glassdoor com login/jobs do Glassdoor Brasil', !!gd && /glassdoor\.com\.br/.test(gd.loginUrl || '') && /glassdoor\.com\.br/.test(gd.jobsUrl || ''), `${gd?.loginUrl} | ${gd?.jobsUrl}`)
check('Glassdoor com focus e passos do fluxo manual', !!gd && typeof gd.focus === 'string' && gd.focus.length > 0 && Array.isArray(gd.steps) && gd.steps.length >= 3 && /manual|candidatar/i.test(gd.steps.join(' ')), (gd?.steps || []).join(' | '))
check('7 plataformas no total', PLATFORMS.length === 7, PLATFORMS.map((p) => p.id).join(','))
const gdAuto = AUTO_PLATFORMS.find((p) => p.id === 'glassdoor')
check('Glassdoor em AUTO_PLATFORMS, manual (ready: false) e limite 5/dia', !!gdAuto && gdAuto.ready === false && gdAuto.limit === 5, JSON.stringify(gdAuto))
check('AUTO_PLATFORMS com 7 plataformas', AUTO_PLATFORMS.length === 7, AUTO_PLATFORMS.map((p) => p.id).join(','))

// 2. Detecção por URL (funcional).
check('detectPlatform: glassdoor.com', detectPlatform('https://www.glassdoor.com/job-listing/dev-123.htm') === 'glassdoor')
check('detectPlatform: glassdoor.com.br', detectPlatform('https://www.glassdoor.com.br/Vaga/desenvolvedor-vagas-SRCH_KO0,13.htm') === 'glassdoor')
check('detectPlatform: outras plataformas intactas', detectPlatform('https://www.catho.com.br/vagas/dev/1/') === 'catho' && detectPlatform('https://portal.gupy.io/job/1') === 'gupy' && detectPlatform('https://www.linkedin.com/jobs/view/1/') === 'linkedin' && detectPlatform('https://br.indeed.com/viewjob?jk=x') === 'indeed' && detectPlatform('https://vagas.solides.com.br/vaga/1') === 'solides' && detectPlatform('https://exemplo.com/vaga/1') === 'outra')

// 3. Limites: kit e tela de uso cobrem o Glassdoor.
check('DEFAULT_LIMITS.glassdoor === 5', DEFAULT_LIMITS.glassdoor === 5, JSON.stringify(DEFAULT_LIMITS))
check('resolvePlatformLimit(glassdoor) === 5', resolvePlatformLimit({ ...DEFAULT_LIMITS }, 'glassdoor') === 5)
const usage = usageToday({ queue: [], apps: [], prefs: {} })
const gdRow = usage.rows.find((r) => r.id === 'glassdoor')
check('usageToday inclui linha glassdoor (0/5, manual)', !!gdRow && gdRow.used === 0 && gdRow.limit === 5 && gdRow.ready === false, JSON.stringify(gdRow))

// 4. Importação por link e por texto aceita Glassdoor.
check('kit.js: detectPlatform tem glassdoor', /glassdoor\\.com/.test(kit) && /return 'glassdoor'/.test(kit))
check('queue.js: queueItem detecta glassdoor (12/2026: queueItem mudou de ApplyQueue.jsx para queue.js)', /platformFromUrl\(u\)/.test(qjs) && platformFromUrl('https://www.glassdoor.com.br/Job/x-jobs-SRCH_KO0,1.htm') === 'glassdoor')
check('ApplyQueue: placeholder do link inclui Glassdoor', /Glassdoor/.test(applyQueue.match(/placeholder="Cole o link[^"]*"/)?.[0] || ''))
check('ApplyQueue: formulário de texto tem select de plataforma', /aria-label="Plataforma da vaga colada"/.test(applyQueue) && /PLATFORMS\.map\(\(p\) => <option/.test(applyQueue) && /Outra \(site não listado\)/.test(applyQueue))
check('ApplyQueue: texto colado passa a plataforma ao importJob', /importJob\(\{ rawText, platform: rawPlatform \}\)/.test(applyQueue))
check('kitApi: importJob aceita platform e envia no body', /importJob = \(\{\s*url, rawText, title, company, platform \}\)/.test(kitApi) && /platform/.test(kitApi.match(/body: \{[^}]*\}/)?.[0] || ''))
check('import.js: allowlist inclui glassdoor', /'glassdoor'/.test(importJs.match(/PLATFORM_ALLOWLIST = \[[^\]]*\]/)?.[0] || ''))
check('import.js: texto colado usa a plataforma validada', /PLATFORM_ALLOWLIST\.includes\(body\.platform\) \? body\.platform : 'outra'/.test(importJs))

// 5. Sem automático: o Glassdoor não entra no envio da extensão.
check('ApplyQueue: AUTO continua só catho/linkedin/indeed', /const AUTO = \{ catho:.*linkedin:.*indeed:.*\}/.test(applyQueue) && !/glassdoor/.test(applyQueue.match(/const AUTO = \{[^}]*\}/)?.[0] || ''))
check('ApplyQueue: item sem automático ganha o aviso', /candidatura automática ainda não disponível nesta plataforma/.test(applyQueue))

// Carrega extension/server-queue.js como script clássico (mesmo padrão do
// check-fase3.mjs): o contexto vm precisa dos globais do service worker.
const sandbox = { console, URL }
sandbox.self = sandbox
vm.createContext(sandbox)
vm.runInContext(file('extension/server-queue.js'), sandbox)
const SQ = sandbox.ServerQueue
const gdRowExt = { id: 'job-gd-1', queue_id: 'q-gd-1', url: 'https://www.glassdoor.com.br/Vaga/dev-1.htm', title: 'Dev', company: 'Acme', platform: 'glassdoor', status: 'fila' }
check('extensão: SENDABLE não inclui glassdoor', Array.isArray(SQ.SENDABLE) && !SQ.SENDABLE.includes('glassdoor'), JSON.stringify(SQ.SENDABLE))
check('extensão: mapServerItem glassdoor vira outra', SQ.mapServerItem(gdRowExt)?.platform === 'outra', JSON.stringify(SQ.mapServerItem(gdRowExt)))
check('extensão: pickRunList pula glassdoor', SQ.pickRunList([gdRowExt, { ...gdRowExt, id: 'job-c-1', platform: 'catho', url: 'https://www.catho.com.br/vagas/dev/1/' }]).every((i) => i.platform !== 'glassdoor'))

// 6. Glassdoor NÃO aparece onde não deve: sem mercado, sem salários, sem automação.
for (const p of ['extension/background.js', 'extension/sites.js', 'src/Market.jsx', 'functions/api/market.js']) {
  check(`sem 'glassdoor' em ${p}`, !/glassdoor/i.test(file(p)), p)
}

if (failures) { console.log(`\n${failures} verificação(ões) falharam`); process.exit(1) }
console.log('\ncheck-plataforma-glassdoor: tudo ok')
