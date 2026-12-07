// GET /api/probe-glassdoor — PROBE TEMPORÁRIO, REMOVER APÓS O TESTE (07/12/2026).
//
// Testa se o servidor (Pages Functions, datacenter da Cloudflare) consegue
// alcançar as páginas públicas do Glassdoor Brasil:
//   - Busca de vagas do cargo "desenvolvedor" (HTML público, sem login).
//   - Página de salários do cargo "desenvolvedor" (HTML público, sem login).
// Termo fixo "desenvolvedor": o probe mede alcançabilidade, não precisa
// trazer todas as vagas nem todos os salários.
//
// Por que: a aba Mercado híbrida (PR #16) busca a Gupy no servidor, mas a
// Gupy não divulga salários — só a Catho divulga, e a Catho bloqueia o
// servidor (403 provado no probe anterior, PR #14). O Glassdoor não tem API
// pública gratuita como a Gupy (API só para parceiros) e suas páginas são
// protegidas e pedem login — por isso é preciso PROVAR o que o Worker
// alcança antes de prometer qualquer integração de salários.
//
// ⚠️ SEGURANÇA — os URLs buscados são FIXOS e hard-coded abaixo. NENHUM
// parâmetro da requisição influencia o destino: não há `?url=`, não há termo
// vindo do cliente, não há concatenação de input na URL. Este endpoint
// NUNCA funciona como proxy aberto (sem SSRF): ele só busca o host
// www.glassdoor.com.br, sempre com os mesmos URLs.
// Remover este arquivo (e scripts/check-probe-glassdoor.mjs) depois do teste.
import { json } from '../../lib/ai.js'

// URLs públicos vigentes do Glassdoor Brasil (confirmados em 07/12/2026):
// a busca usa "Vaga" no singular e SRCH_KO0,<n> com n = nº de caracteres
// do termo ("desenvolvedor" tem 13). A página de salários segue o mesmo
// padrão, com "Salários" e "salário" no caminho.
const PROBE_TARGETS = [
  { key: 'vagas', url: 'https://www.glassdoor.com.br/Vaga/desenvolvedor-vagas-SRCH_KO0,13.htm' },
  { key: 'salarios', url: 'https://www.glassdoor.com.br/Salários/desenvolvedor-salário-SRCH_KO0,13.htm' },
]
const FETCH_TIMEOUT_MS = 10000
const TEXT_SNIPPET_LEN = 200

async function timedFetch(url) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  const started = Date.now()
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'user-agent': 'MeRecruta-probe/1.0 (+https://me-recruta.pages.dev/)',
        accept: 'text/html,application/xhtml+xml',
      },
    })
    return { res, ms: Date.now() - started }
  } finally {
    clearTimeout(timer)
  }
}

const plainText = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
// O Glassdoor exibe um convite para criar conta no fim das páginas públicas;
// ele só vira bloqueio ("login wall") se o conteúdo útil não vier junto.
const hasLoginWall = (plain) => /Entre na sua conta|Crie uma conta no Glassdoor/i.test(plain)
const salaryMentions = (plain) => (plain.match(/R\$/g) || []).length

async function probeVagas() {
  const { url } = PROBE_TARGETS[0]
  try {
    const { res, ms } = await timedFetch(url)
    const html = await res.text()
    const plain = plainText(html)
    // "3.630 vaga(s) de Desenvolvedor – Brasil" no título da página.
    const count = plain.match(/([\d.]+)\s+vaga\(s\) de/i)?.[1] || null
    return {
      url,
      status: res.status,
      ms,
      bytes: html.length,
      jobCount: count,
      hasJobListings: count !== null,
      salaryMentions: salaryMentions(plain),
      hasLoginWall: hasLoginWall(plain),
      snippet: plain.slice(0, TEXT_SNIPPET_LEN),
    }
  } catch (e) {
    return { url, status: null, ms: null, bytes: null, error: String(e?.message || e).slice(0, 200) }
  }
}

async function probeSalarios() {
  const { url } = PROBE_TARGETS[1]
  try {
    const { res, ms } = await timedFetch(url)
    const html = await res.text()
    const plain = plainText(html)
    // "R$ 3 mil - R$ 7 mil /mês" e "R$ 5 mil /mês Salário base médio".
    const range = plain.match(/R\$\s*[\d.,]+\s*(?:mil)?\s*-\s*R\$\s*[\d.,]+\s*(?:mil)?\s*\/mês/i)?.[0] || null
    return {
      url,
      status: res.status,
      ms,
      bytes: html.length,
      salaryRange: range,
      hasSalaryRange: range !== null,
      salaryMentions: salaryMentions(plain),
      hasLoginWall: hasLoginWall(plain),
      snippet: plain.slice(0, TEXT_SNIPPET_LEN),
    }
  } catch (e) {
    return { url, status: null, ms: null, bytes: null, error: String(e?.message || e).slice(0, 200) }
  }
}

export async function onRequestGet() {
  const [vagas, salarios] = await Promise.all([probeVagas(), probeSalarios()])
  return json({
    ok: true,
    temporary: true,
    note: 'Probe temporário — remover após o teste. Termo fixo "desenvolvedor"; nenhuma entrada do cliente influencia os URLs buscados.',
    term: 'desenvolvedor',
    vagas,
    salarios,
  })
}
