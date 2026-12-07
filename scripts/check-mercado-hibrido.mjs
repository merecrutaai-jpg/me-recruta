// Verificação da análise de mercado híbrida (07/12/2026).
// Roda com `node scripts/check-mercado-hibrido.mjs`. Não precisa de navegador
// nem de rede: testa as funções com fetch mockado e o conteúdo dos arquivos.
//
// O problema: a aba Mercado era bloqueada inteira sem a extensão (early
// return em src/Market.jsx quando !ext.installed) — nem "Sugerir cargos"
// (que roda só no servidor) funcionava. A correção (híbrida): o servidor
// busca a Gupy na API pública — o probe temporário (PR #14) provou que o
// Worker alcança a Gupy (HTTP 200) e que a Catho bloqueia (HTTP 403) — e a
// aba renderiza sem a extensão, deixando claro quais fontes foram
// consultadas. Com a extensão, tudo continua como antes (Gupy + Catho).
import { readFileSync } from 'node:fs'
import { fetchGupyTerm, validTerm } from '../functions/api/market.js'

// Nota: src/market.js não é importado aqui — o Node (ESM) não resolve os
// imports sem extensão dele (./workModes). A compatibilidade com o
// summarize é verificada pela paridade de formato (3e) e pelo fato de o
// front passar os dois caminhos (extensão e servidor) pelo mesmo
// summarize(rawByTerm[t], ...) — verificado estaticamente abaixo.

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')
const marketJs = file('functions/api/market.js')
const marketJsx = file('src/Market.jsx')

// 1. Servidor: busca da Gupy com host fixo, termo validado, sem Catho.
check('modo gupy existe e fica antes do portão da IA',
  marketJs.includes("if (body.mode === 'gupy')") && marketJs.indexOf("body.mode === 'gupy'") < marketJs.indexOf('ia_nao_configurada'))
check('host da Gupy é fixo no código (portal.gupy.io)',
  /const GUPY_HOST = 'https:\/\/portal\.gupy\.io'/.test(marketJs))
check('o único fetch do arquivo usa o host fixo da Gupy',
  (marketJs.match(/fetch\(/g) || []).length === 1 && marketJs.includes('`${GUPY_HOST}/api/job-search/jobs'))
check('a Catho não é buscada no servidor (nem o domínio aparece)',
  !/catho\.com\.br/.test(marketJs))
check('nenhum host/URL vindo do cliente é usado (sem SSRF)',
  !/body\.(url|host|endpoint)/.test(marketJs) && /encodeURIComponent\(term\)/.test(marketJs))
check('termo validado (tamanho e caracteres) e no máximo 12 termos',
  /export function validTerm/.test(marketJs) && /\.map\(validTerm\)/.test(marketJs) && /\.slice\(0, 12\)/.test(marketJs))
check('limites prudentes no servidor: 20 vagas por página, 2 páginas',
  /const GUPY_LIMIT = 20/.test(marketJs) && /const GUPY_PAGES = 2/.test(marketJs))

// 2. Front: aba renderiza sem extensão, fontes claras, Gupy na fila.
check('sem early return total por falta de extensão',
  !/if\s*\(!ext\.installed\)\s*\{\s*\n\s*return\s*\(/.test(marketJsx))
check('texto antigo do bloqueio total sumiu',
  !/A análise de mercado lê as vagas abertas de hoje direto da Gupy e da Catho pelo seu navegador/.test(marketJsx))
check('sem extensão, a análise chama o servidor (modo gupy)',
  /mode: 'gupy'/.test(marketJsx) && /callMarket\(\{ mode: 'gupy', terms, modes \}\)/.test(marketJsx))
check('a tela mostra quais fontes foram consultadas',
  /Fontes consultadas/.test(marketJsx) && /via servidor/.test(marketJsx) && /Catho não consultada/.test(marketJsx))
check('vagas da Gupy ganham "Adicionar à fila"',
  /j\.source === 'Gupy'/.test(marketJsx))
check('com extensão, o caminho antigo (marketFetch) continua',
  /ext\.marketFetch\(terms, modes\)/.test(marketJsx))
check('os dois caminhos passam pelo mesmo summarize (formato único)',
  (marketJsx.match(/summarize\(rawByTerm\[t\]/g) || []).length === 1
  && /const rawByTerm = Object\.fromEntries\(raw\.map\(\(r\) => \[r\.term, r\]\)\)/.test(marketJsx))

// 3. Teste funcional com fetch mockado.
const realFetch = globalThis.fetch
let calls = []
const gupyJob = (i) => ({
  name: i === 0 ? 'Engenheiro de Software Pleno' : `Engenheiro de Software ${i}`,
  careerPageName: `Empresa ${i}`, city: 'São Paulo', state: 'SP',
  workplaceType: 'remote', publishedDate: '2026-12-07', jobUrl: `https://empresa${i}.gupy.io/job/${i}`, type: 'vacancy',
})
const gupyPage = (n, start = 0) => ({
  ok: true, status: 200,
  json: async () => ({ data: Array.from({ length: n }, (_, k) => gupyJob(start + k)) }),
})
try {
  // 3a. Duas páginas (20 + 3): 23 vagas, sem repetir, com o formato da extensão.
  calls = []
  globalThis.fetch = async (url) => {
    calls.push(String(url))
    return String(url).includes('offset=20') ? gupyPage(3, 20) : gupyPage(20, 0)
  }
  const r1 = await fetchGupyTerm('Engenheiro de Software', [])
  check('Gupy 200: junta as páginas e mapeia as vagas',
    r1.gupy.total === 23 && r1.gupy.jobs.length === 23 && r1.gupy.more === false
    && r1.gupy.jobs[0].name === 'Engenheiro de Software Pleno' && r1.gupy.jobs[0].company === 'Empresa 0'
    && r1.gupy.jobs[0].url === 'https://empresa0.gupy.io/job/0' && r1.gupy.jobs[0].workplace === 'remote',
    JSON.stringify(r1.gupy).slice(0, 200))
  check('só o host da Gupy é chamado, com o termo codificado',
    calls.length === 2 && calls.every((u) => u.startsWith('https://portal.gupy.io/api/job-search/jobs?jobName=Engenheiro%20de%20Software'))
    && calls.every((u) => u.includes('limit=20')), calls.join(' | '))
  check('sem modalidade, não manda workplaceType',
    calls.every((u) => !u.includes('workplaceType')), calls.join(' | '))

  // 3b. Modalidade filtrada vai para a URL; 2 páginas cheias marcam "more".
  calls = []
  globalThis.fetch = async (url) => { calls.push(String(url)); return gupyPage(20, 0) }
  const r2 = await fetchGupyTerm('Engenheiro de Software', ['remoto'])
  check('modalidade remota vira workplaceType=remote e 2 páginas cheias marcam more',
    r2.gupy.more === true && calls.length === 2 && calls.every((u) => u.includes('workplaceType=remote')), calls.join(' | '))

  // 3c. Gupy 403: vira erro no resultado, sem quebrar (teste negativo).
  calls = []
  globalThis.fetch = async () => ({ ok: false, status: 403, json: async () => ({}) })
  const r3 = await fetchGupyTerm('Engenheiro de Software', [])
  check('Gupy 403 vira erro no resultado, sem lançar exceção',
    r3.gupy.error === 'Gupy HTTP 403' && !r3.gupy.jobs, JSON.stringify(r3))

  // 3d. Validação do termo.
  check('termo válido passa; vazio, curto, longo e com controle são rejeitados',
    validTerm('Engenheiro de Software') === 'Engenheiro de Software' && validTerm('C++ Developer') === 'C++ Developer'
    && validTerm('') === null && validTerm('a') === null && validTerm('x'.repeat(81)) === null
    && validTerm('Dev\ninjeção') === null && validTerm('  Engenheiro  ') === 'Engenheiro')

  // 3e. Paridade de formato com a extensão: o front passa o resultado do
  // servidor pelo mesmo summarize(rawByTerm[t]) que usa para a extensão,
  // então o objeto precisa ter exatamente os campos que ela devolve.
  check('formato do servidor é o mesmo da extensão (summarize reaproveitado)',
    r1.term === 'Engenheiro de Software' && typeof r1.gupy.total === 'number'
    && typeof r1.gupy.more === 'boolean' && Array.isArray(r1.gupy.jobs)
    && r1.gupy.jobs.every((j) => ['name', 'company', 'city', 'state', 'workplace', 'date', 'url', 'type'].every((k) => k in j))
    && !('catho' in r1) && !('cathoByMode' in r1), JSON.stringify(r1).slice(0, 200))
} finally {
  globalThis.fetch = realFetch
}

if (failures) { console.log(`\ncheck-mercado-hibrido: ${failures} falha(s).`); process.exit(1) }
console.log('\ncheck-mercado-hibrido: todas as verificações passaram.')
