// Verificação do bug "Preparar fila" (07/12/2026). Roda com
// `node scripts/check-prepare-outra.mjs`. Não precisa de navegador nem de
// rede: testa as funções puras e o conteúdo dos arquivos alterados.
//
// O bug: toda vaga de texto colado nasce com platform 'outra'
// (parseRawJobText) e 'outra' não tem limite diário em lugar nenhum —
// o prepare tratava "sem limite configurado" igual a "limite zerado" e
// marcava a vaga 'pulado'; o front descartava o pulo em silêncio e a tela
// dizia "Nenhum kit novo" com a fila cheia. O mesmo atingia link de site
// desconhecido (detectPlatform devolve 'outra').
import { readFileSync } from 'node:fs'
import { parseRawJobText, matchScore } from '../lib/kit.js'
import { AUTO_PLATFORMS, autoCfg, prepareLimits } from '../src/autoApply.js'
import { DEFAULT_LIMITS, resolvePlatformLimit } from '../functions/api/queue/prepare.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

const PASTED = `Analista de Suporte Júnior
Empresa Fictícia Teste

Requisitos: atendimento ao cliente, organização, noções de Excel. Regime híbrido, São Paulo.`
const RESUME = `Ana Silva
Atendente
Habilidades
atendimento ao cliente, organização, Excel
Experiência
Atendente — Acme
2021–2025
Competências: atendimento ao cliente, organização`

// 1. O cenário do bug: texto colado nasce 'outra', sem limite em lugar nenhum.
const parsed = await parseRawJobText(PASTED)
check('texto colado nasce com platform outra', parsed.platform === 'outra', parsed.platform)
const frontLimits = Object.fromEntries(AUTO_PLATFORMS.map((p) => [p.id, p.limit]))
check('front só manda as 6 plataformas conhecidas', frontLimits.outra === undefined && Object.keys(frontLimits).length === 6, JSON.stringify(frontLimits))
check('DEFAULT_LIMITS também não tem outra', DEFAULT_LIMITS.outra === undefined, JSON.stringify(DEFAULT_LIMITS))

// 2. A correção no servidor: "sem limite" usa o padrão, nunca 0.
const limits = { ...DEFAULT_LIMITS, ...frontLimits }
check('plataforma sem limite usa o padrão (5), não 0', resolvePlatformLimit(limits, 'outra') === 5, String(resolvePlatformLimit(limits, 'outra')))
check('limite configurado manda', resolvePlatformLimit(limits, 'catho') === 10 && resolvePlatformLimit(limits, 'linkedin') === 5, JSON.stringify(limits))
check('limite zerado de propósito continua pulando', resolvePlatformLimit({ ...limits, outra: 0 }, 'outra') === 0)
check('limite explícito é respeitado', resolvePlatformLimit({ ...limits, outra: 3 }, 'outra') === 3)
check('qualquer plataforma desconhecida ganha o padrão', resolvePlatformLimit({}, 'plataforma-nova') === 5)

// 3. O front nunca pula em silêncio: trata status 'pulado' na resposta.
const applyQueue = file('src/ApplyQueue.jsx')
check('front filtra os pulados da resposta do prepare', /filter\(\(x\) => x\.status === 'pulado'\)/.test(applyQueue))
check('front mostra o motivo do pulo', /pulei \$\{skipped\.length\} vaga/.test(applyQueue))
check('"Nenhum kit novo" só com resposta sem itens', /else if \(\(r\.results \|\| \[\]\)\.length === 0\) msg = 'Nenhum kit novo — a fila está vazia ou os kits já estavam prontos\.'/.test(applyQueue) && /else if \(failed\.length \+ skipped\.length === 0\) msg = 'Nenhum kit novo — os kits já estavam prontos\.'/.test(applyQueue))

// 4. Aderência: o front calcula o número (o servidor não devolve
// match_score no import) e a mensagem nunca deixa o % solto.
const m = matchScore(parsed.description || PASTED, RESUME)
check('aderência da vaga de teste é um número', typeof m.score === 'number' && m.score > 0, JSON.stringify(m))
check('mensagem de importação sem % solto', !applyQueue.includes("não calculada'}%") && applyQueue.includes("não calculada' : `${score}%`"))

// 5. Limites do dia: o front manda os configurados em Configurações, não
// os padrões de AUTO_PLATFORMS (bug de 07/12/2026: a tela mostrava Catho
// 35/dia, mas o prepare recebia 10 — e um limite zerado para pausar a
// plataforma não chegava ao servidor).
const configured = autoCfg({ autoApply: { enabled: true, hour: 9, platforms: { catho: { on: true, limit: 35 }, linkedin: { on: true, limit: 30 }, indeed: { on: true, limit: 30 } } } })
const cfgLimits = prepareLimits(configured)
check('limites configurados vão para o prepare (Catho 35, LinkedIn 30, Indeed 30)', cfgLimits.catho === 35 && cfgLimits.linkedin === 30 && cfgLimits.indeed === 30, JSON.stringify(cfgLimits))
check('plataformas sem limite configurado usam o padrão (Gupy/Sólides/Glassdoor 5)', cfgLimits.gupy === 5 && cfgLimits.solides === 5 && cfgLimits.glassdoor === 5, JSON.stringify(cfgLimits))
check('limite zerado para pausar chega ao servidor (Catho 0 pula)', prepareLimits(autoCfg({ autoApply: { platforms: { catho: { on: false, limit: 0 } } } })).catho === 0 && resolvePlatformLimit({ ...DEFAULT_LIMITS, ...prepareLimits(autoCfg({ autoApply: { platforms: { catho: { on: false, limit: 0 } } } })) }, 'catho') === 0)
check('sem configuração, valem os padrões de AUTO_PLATFORMS', prepareLimits(autoCfg({})).catho === 10 && prepareLimits(autoCfg(null)).linkedin === 5, JSON.stringify(prepareLimits(autoCfg({}))))
check('entrada parcial sem limite usa o padrão da plataforma', prepareLimits(autoCfg({ autoApply: { platforms: { gupy: { on: false } } } })).gupy === 5)
check('prepareFila usa prepareLimits(auto), não os padrões', /const limits = prepareLimits\(auto\)/.test(applyQueue) && !/Object\.fromEntries\(AUTO_PLATFORMS\.map\(\(p\) => \[p\.id, p\.limit\]\)\)/.test(applyQueue))

// 6. O diálogo do kit oferece o PDF local também sem kit pronto, e
// "Abrir vaga" só aparece quando há URL (texto colado tem url null).
const jobKit = file('src/JobKit.jsx')
check('botão de PDF local também no estado sem kit', /\{!loading && !kit && \(/.test(jobKit) && (jobKit.match(/onClick=\{onDownloadLocal\}/g) || []).length >= 2)
check('"Abrir vaga" só com URL', (jobKit.match(/\{job\?\.url && <button onClick=\{onOpenJob\}/g) || []).length === 2)
check('título sem URL não é link', /\{job\?\.url\s*\n?\s*\? <a href=\{job\.url\}/.test(jobKit))

if (failures) { console.log(`\ncheck-prepare-outra: ${failures} falha(s).`); process.exit(1) }
console.log('\ncheck-prepare-outra: todas as verificações passaram.')
