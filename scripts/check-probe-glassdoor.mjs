// Verificação do probe temporário /api/probe-glassdoor (07/12/2026).
// Roda com `node scripts/check-probe-glassdoor.mjs`. Não precisa de navegador
// nem de rede: testa o código-fonte (segurança) e o handler com fetch mockado.
//
// O probe existe para provar se o servidor consegue alcançar as páginas
// públicas do Glassdoor Brasil a partir do datacenter, antes de prometer
// qualquer integração de salários. Ele é TEMPORÁRIO e deve ser removido
// após o teste — este check fixa as garantias de segurança dele: só o host
// fixo www.glassdoor.com.br, nenhuma entrada do cliente influencia o
// destino (sem SSRF), e os URLs públicos vigentes do Glassdoor.
import { readFileSync } from 'node:fs'
import { onRequestGet } from '../functions/api/probe-glassdoor.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const src = readFileSync(new URL('../functions/api/probe-glassdoor.js', import.meta.url), 'utf-8')

// 1. O arquivo se declara temporário (para ninguém esquecer de remover).
check('probe marcado como TEMPORÁRIO', /TEMPORÁRIO/.test(src) && /REMOVER APÓS O TESTE/.test(src))

// 2. Só o host fixo do Glassdoor aparece como destino de fetch: nada de
// proxy aberto. (O User-Agent traz o domínio do app como identificação,
// mas não é destino.)
const targetsBlock = src.split('const PROBE_TARGETS')[1].split(']')[0]
const urls = [...targetsBlock.matchAll(/https:\/\/[A-Za-z0-9.-]+/g)].map((m) => m[0])
const hosts = [...new Set(urls.map((u) => new URL(u).hostname))]
check('só o host fixo do Glassdoor como destino', hosts.length === 1 && hosts.includes('www.glassdoor.com.br'), JSON.stringify(hosts))

// 3. Nenhuma entrada do cliente influencia o destino: o handler não recebe
// `request`, não lê query, não usa `new URL(` com input e não concatena
// nada nas URLs (são literais fixas).
check('handler não recebe request', /onRequestGet\(\)/.test(src) && !/request/.test(src))
check('sem leitura de query/input', !/searchParams/.test(src) && !/\.url/.test(src))
check('URLs são literais fixas', !/\$\{[^}]*\}/.test(src.split('PROBE_TARGETS')[1].split(']')[0]))

// 4. Os URLs públicos vigentes do Glassdoor Brasil (confirmados em
// 07/12/2026), com termo fixo "desenvolvedor" (13 caracteres, SRCH_KO0,13).
check('vagas: URL público vigente', src.includes('https://www.glassdoor.com.br/Vaga/desenvolvedor-vagas-SRCH_KO0,13.htm'))
check('salários: URL público vigente', src.includes('https://www.glassdoor.com.br/Salários/desenvolvedor-salário-SRCH_KO0,13.htm'))

// 5. Funcional com fetch mockado: página de vagas e página de salários.
const calledUrls = []
const vagasBody = '<html><head><title>3.630 vaga(s) de Desenvolvedor – Brasil | Glassdoor</title></head><body><p>Desenvolvedor Full Stack</p><p>R$ 5.000 - R$ 8.000 (fornecido pela empresa)</p><p>Crie uma conta no Glassdoor para conferir avaliações autênticas</p></body></html>'
const salariosBody = '<html><head><title>Salário: Desenvolvedor | Glassdoor</title></head><body><h2>Salários de Desenvolvedor (Brasil)</h2><p>R$ 3 mil - R$ 7 mil /mês</p><p>R$ 5 mil /mês Salário base médio</p><p>50 salários</p></body></html>'
globalThis.fetch = async (url) => {
  calledUrls.push(String(url))
  const body = String(url).includes('/Vaga/') ? vagasBody : salariosBody
  return new Response(body, { status: 200 })
}
const res = await onRequestGet()
const body = await res.json()
check('resposta é JSON ok', res.status === 200 && body.ok === true && body.temporary === true)
check('vagas: achou contagem de vagas', body.vagas?.hasJobListings === true && body.vagas?.jobCount === '3.630', JSON.stringify(body.vagas))
check('vagas: achou menções de salário', body.vagas?.salaryMentions === 2, JSON.stringify(body.vagas))
check('vagas: status e tempo presentes', body.vagas?.status === 200 && typeof body.vagas?.ms === 'number')
check('salários: achou faixa salarial', body.salarios?.hasSalaryRange === true && body.salarios?.salaryRange === 'R$ 3 mil - R$ 7 mil /mês', JSON.stringify(body.salarios))
check('salários: status e tempo presentes', body.salarios?.status === 200 && typeof body.salarios?.ms === 'number')
check('fetch só chamou os 2 URLs fixos', calledUrls.length === 2 && calledUrls.every((u) => u === 'https://www.glassdoor.com.br/Vaga/desenvolvedor-vagas-SRCH_KO0,13.htm' || u === 'https://www.glassdoor.com.br/Salários/desenvolvedor-salário-SRCH_KO0,13.htm'), JSON.stringify(calledUrls))

// 6. Falha de rede não quebra o endpoint: o erro vem no JSON da fonte.
globalThis.fetch = async () => { throw new Error('rede caiu') }
const res2 = await onRequestGet()
const body2 = await res2.json()
check('falha vira erro no JSON, sem quebrar', res2.status === 200 && body2.ok === true && typeof body2.vagas?.error === 'string' && typeof body2.salarios?.error === 'string', JSON.stringify(body2.vagas))

console.log(`\ncheck-probe-glassdoor: ${failures === 0 ? 'todas as verificações passaram' : `${failures} falha(s)`}.`)
if (failures) process.exit(1)
