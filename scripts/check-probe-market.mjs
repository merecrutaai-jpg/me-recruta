// Verificação do probe temporário /api/probe-market (07/12/2026).
// Roda com `node scripts/check-probe-market.mjs`. Não precisa de navegador
// nem de rede: testa o código-fonte (segurança) e o handler com fetch mockado.
//
// O probe existe para provar se o servidor consegue consultar a Gupy e a
// Catho a partir do datacenter, antes de prometer a busca no servidor. Ele
// é TEMPORÁRIO e deve ser removido após o teste — este check fixa as
// garantias de segurança dele: só 2 hosts fixos, nenhuma entrada do cliente
// influencia o destino (sem SSRF), e os mesmos URLs/parâmetros da extensão.
import { readFileSync } from 'node:fs'
import { onRequestGet } from '../functions/api/probe-market.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const src = readFileSync(new URL('../functions/api/probe-market.js', import.meta.url), 'utf-8')

// 1. O arquivo se declara temporário (para ninguém esquecer de remover).
check('probe marcado como TEMPORÁRIO', /TEMPORÁRIO/.test(src) && /REMOVER APÓS O TESTE/.test(src))

// 2. Só os 2 hosts fixos aparecem como destino de fetch: nada de proxy aberto.
// (O User-Agent traz o domínio do app como identificação, mas não é destino.)
const targetsBlock = src.split('const PROBE_TARGETS')[1].split(']')[0]
const urls = [...targetsBlock.matchAll(/https:\/\/[A-Za-z0-9.-]+/g)].map((m) => m[0])
const hosts = [...new Set(urls.map((u) => new URL(u).hostname))]
check('só os 2 hosts fixos como destino', hosts.length === 2 && hosts.includes('portal.gupy.io') && hosts.includes('www.catho.com.br'), JSON.stringify(hosts))

// 3. Nenhuma entrada do cliente influencia o destino: o handler não recebe
// `request`, não lê query, não usa `new URL(` com input e não concatena
// nada nas URLs (são literais fixas).
check('handler não recebe request', /onRequestGet\(\)/.test(src) && !/request/.test(src))
check('sem leitura de query/input', !/searchParams/.test(src) && !/\.url/.test(src))
check('URLs são literais fixas', !/\$\{[^}]*\}/.test(src.split('PROBE_TARGETS')[1].split(']')[0]))

// 4. Os mesmos URLs/parâmetros da extensão (marketFetch), com termo fixo
// "desenvolvedor" e limite pequeno.
check('Gupy: mesmo URL da extensão, limit=5', src.includes('https://portal.gupy.io/api/job-search/jobs?jobName=desenvolvedor&limit=5&offset=0'))
check('Catho: mesmo URL da extensão, 1 página', src.includes('https://www.catho.com.br/vagas/?q=desenvolvedor'))

// 5. Funcional com fetch mockado: Gupy devolve JSON, Catho devolve HTML.
const calledUrls = []
const gupyBody = JSON.stringify({ data: [{ name: 'Desenvolvedor Full Stack', careerPageName: 'Empresa Teste', jobUrl: 'https://portal.gupy.io/job/1' }] })
const cathoBody = '<html><body><h2><a href="/vagas/desenvolvedor/12345">Desenvolvedor</a></h2><h2><a href="/vagas/backend/67890">Backend</a></h2></body></html>'
globalThis.fetch = async (url) => {
  calledUrls.push(String(url))
  const body = String(url).includes('gupy.io') ? gupyBody : cathoBody
  return new Response(body, { status: 200 })
}
const res = await onRequestGet()
const body = await res.json()
check('resposta é JSON ok', res.status === 200 && body.ok === true && body.temporary === true)
check('Gupy: 1 vaga, primeiro título', body.gupy?.jobs === 1 && body.gupy?.first?.name === 'Desenvolvedor Full Stack', JSON.stringify(body.gupy))
check('Gupy: status e tempo presentes', body.gupy?.status === 200 && typeof body.gupy?.ms === 'number')
check('Catho: achou links de vaga', body.catho?.hasJobLinks === true && body.catho?.jobLinkCount === 2, JSON.stringify(body.catho))
check('fetch só chamou os 2 URLs fixos', calledUrls.length === 2 && calledUrls.every((u) => u === 'https://portal.gupy.io/api/job-search/jobs?jobName=desenvolvedor&limit=5&offset=0' || u === 'https://www.catho.com.br/vagas/?q=desenvolvedor'), JSON.stringify(calledUrls))

// 6. Falha de rede não quebra o endpoint: o erro vem no JSON da fonte.
globalThis.fetch = async () => { throw new Error('rede caiu') }
const res2 = await onRequestGet()
const body2 = await res2.json()
check('falha vira erro no JSON, sem quebrar', res2.status === 200 && body2.ok === true && typeof body2.gupy?.error === 'string' && typeof body2.catho?.error === 'string', JSON.stringify(body2.gupy))

console.log(`\ncheck-probe-market: ${failures === 0 ? 'todas as verificações passaram' : `${failures} falha(s)`}.`)
if (failures) process.exit(1)
