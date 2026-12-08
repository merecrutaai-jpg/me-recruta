// Verificação dos currículos por vaga de foco em "Gerar perfis" (08/12/2026).
// Roda com `node scripts/check-perfis-foco.mjs`. Não precisa de navegador
// nem de rede: testa as funções puras e o conteúdo dos arquivos alterados.
//
// O requisito: conforme os cargos de foco em Configurações (prefs.roles),
// gerar um currículo de alto desempenho por cargo, sem inventar dados nem
// competências, e listar os já gerados em "Gerar perfis" (dedupe: se já
// existe, lista o existente em vez de gerar outro). Uma vaga de foco não é
// uma vaga real — a descrição dela é só o cargo + as preferências da pessoa
// — e o foco NÃO entra na fila (sem queue_item, sem migration nova: o
// dedupe usa o cache por content_hash de job_kits).
import { readFileSync, existsSync } from 'node:fs'
import { focusRoles, normalizeRole, focusSourceUrl, focusJobDescription, focusJob } from '../lib/focus.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

const PREFS = { roles: 'Engenheira de Software, Arquiteto de Soluções', city: 'Praia Grande - SP', remote: 'sim', salMin: '6000', salMax: '15000' }

// 1. Cargos de foco: os mesmos de Configurações, sem repetir, no máximo 12.
check('foco: focusRoles divide prefs.roles', JSON.stringify(focusRoles(PREFS)) === JSON.stringify(['Engenheira de Software', 'Arquiteto de Soluções']), JSON.stringify(focusRoles(PREFS)))
check('foco: sem cargo de foco não há lista (negativo)', focusRoles({}).length === 0 && focusRoles({ roles: '' }).length === 0 && focusRoles({ roles: '  ,  ' }).length === 0)
check('foco: caixa e espaços não duplicam o cargo (negativo)', JSON.stringify(focusRoles({ roles: 'Engenheira de Software, engenheira  de software, Arquiteto de Soluções' })) === JSON.stringify(['Engenheira de Software', 'Arquiteto de Soluções']), JSON.stringify(focusRoles({ roles: 'Engenheira de Software, engenheira  de software' })))
check('foco: mais de 12 cargos vira 12', focusRoles({ roles: Array.from({ length: 15 }, (_, i) => `Cargo ${i + 1}`).join(',') }).length === 12)

// 2. Chave estável da vaga de foco: 'foco:' + sha256(cargo normalizado).slice(0, 32).
const urlA = await focusSourceUrl('Engenheira de Software')
const urlB = await focusSourceUrl('engenheira  de software')
const urlC = await focusSourceUrl('Arquiteto de Soluções')
check('foco: source_url_normalized é foco: + 32 hex', /^foco:[0-9a-f]{32}$/.test(urlA), urlA)
check('foco: mesmo cargo com caixa/espaço diferente tem a mesma chave', urlA === urlB, `${urlA} vs ${urlB}`)
check('foco: cargos diferentes têm chaves diferentes', urlA !== urlC, `${urlA} vs ${urlC}`)
check('foco: normalizeRole minúsculas e espaços simples', normalizeRole('  Engenheira   de Software ') === 'engenheira de software', normalizeRole('  Engenheira   de Software '))

// 3. Descrição da vaga de foco: só cargo + preferências — nada inventado.
const desc = focusJobDescription('Engenheira de Software', PREFS)
check('foco: descrição tem o cargo e as preferências', desc.includes('Cargo de foco: Engenheira de Software.') && desc.includes('somente remoto') && desc.includes('Praia Grande - SP') && desc.includes('R$ 6000') && desc.includes('R$ 15000'), desc)
check('foco: descrição sem preferências só tem cargo + aviso', focusJobDescription('Arquiteto de Soluções', {}) === 'Cargo de foco: Arquiteto de Soluções.\nEsta é uma vaga de foco criada a partir do cargo selecionado em Configurações; não há requisitos de uma vaga real aqui.', focusJobDescription('Arquiteto de Soluções', {}))
check('foco: descrição não inventa requisitos nem habilidades (negativo)', !/React|Node|AWS|anos de experiência|Inglês|C1|Docker|Kubernetes/.test(desc), desc)
const job = await focusJob('Engenheira de Software', PREFS)
check('foco: vaga de foco sem URL, empresa ou plataforma', job.title === 'Engenheira de Software' && job.company === '' && job.platform === 'outra' && job.url === null && job.raw_text === false && job.source_url_normalized === urlA, JSON.stringify(job))

// 4. Endpoint functions/api/focus.js: GET lista, POST gera via generateKit, sem fila.
const focusJs = file('functions/api/focus.js')
check('foco: endpoint exporta GET e POST', /export async function onRequestGet/.test(focusJs) && /export async function onRequestPost/.test(focusJs))
check('foco: GET lista só as vagas foco (like.foco:*)', /source_url_normalized=like\.foco:\*/.test(focusJs))
check('foco: POST usa generateKit com a vaga salva (cache por content_hash)', /generateKit\(\{ env, request, user, job: saved, resume, prefs: body\.prefs/.test(focusJs))
check('foco: POST valida cargo e currículo', /error: 'sem_cargo'/.test(focusJs) && /error: 'curriculo_vazio'/.test(focusJs))
check('foco: POST devolve cached, match_score e pdf_url', /cached: !!out\.cached/.test(focusJs) && /match_score: out\.kit\?\.match_score/.test(focusJs) && /pdf_url: out\.pdfUrl/.test(focusJs))
check('foco: foco NÃO cria queue_item (negativo)', !/queue_items/.test(focusJs), 'focus.js menciona queue_items')
check('foco: foco NÃO passa por /api/queue/prepare (negativo)', !/queue\/prepare/.test(focusJs))

// 5. Cliente: seção em "Gerar perfis" lista os existentes e gera os que faltam.
const gen = file('src/Generate.jsx')
const kitApi = file('src/kitApi.js')
check('foco: seção "Currículos por vaga de foco" existe', /Currículos por vaga de foco/.test(gen))
check('foco: seção usa os cargos de foco de museSearchTerms', /const roles = museSearchTerms\(prefs\)/.test(gen))
check('foco: lista os existentes ao abrir (listFocus)', /listFocus\(\)/.test(gen) && /setFocusItems\(/.test(gen))
check('foco: cargo sem currículo mostra "Gerar currículo"', /Gerar currículo/.test(gen))
check('foco: cargo com currículo mostra Baixar PDF, Abrir e Atualizar', /Baixar PDF/.test(gen) && /setFocusOpen\(item\)/.test(gen) && /Atualizar/.test(gen))
check('foco: "Abrir" usa o JobKit com PDF local de fallback', /<JobKit/.test(gen) && /onDownloadLocal=\{downloadLocalFocusPdf\}/.test(gen))
check('foco: kitApi lista e gera pelo /api/focus', /export const listFocus = \(\) => call\('\/api\/focus'\)/.test(kitApi) && /export const generateFocus/.test(kitApi) && /call\('\/api\/focus', \{ method: 'POST'/.test(kitApi))
check('foco: sem cargo de foco a seção explica (negativo)', /Nenhum cargo de foco em Configurações/.test(gen))

check('arquivos do recurso existem', existsSync(new URL('../functions/api/focus.js', import.meta.url)) && existsSync(new URL('../lib/focus.js', import.meta.url)) && existsSync(new URL('../scripts/check-perfis-foco.mjs', import.meta.url)))

if (failures) { console.log(`\ncheck-perfis-foco: ${failures} falha(s).`); process.exit(1) }
console.log('\ncheck-perfis-foco: todas as verificações passaram.')
