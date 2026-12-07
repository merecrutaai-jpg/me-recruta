// GET /api/probe-market — PROBE TEMPORÁRIO, REMOVER APÓS O TESTE (07/12/2026).
//
// Testa se o servidor (Pages Functions, datacenter da Cloudflare) consegue
// consultar as mesmas fontes públicas que a extensão consulta no navegador
// do usuário (extension/background.js, marketFetch):
//   - Gupy: API pública de busca de vagas, sem login.
//   - Catho: página pública de busca (HTML), sem login.
// Termo fixo "desenvolvedor" e limite pequeno: o probe mede alcançabilidade,
// não precisa trazer todas as vagas.
//
// ⚠️ SEGURANÇA — os URLs buscados são FIXOS e hard-coded abaixo. NENHUM
// parâmetro da requisição influencia o destino: não há `?url=`, não há termo
// vindo do cliente, não há concatenação de input na URL. Este endpoint
// NUNCA funciona como proxy aberto (sem SSRF): ele só busca os 2 hosts
// listados em PROBE_TARGETS, sempre com os mesmos parâmetros.
// Remover este arquivo (e scripts/check-probe-market.mjs) depois do teste.
import { json } from '../../lib/ai.js'

// Os mesmos URLs/parâmetros que a extensão usa em marketFetch — só o termo
// é fixo ("desenvolvedor") e o limite é pequeno (5 em vez de 100, 1 página).
const PROBE_TARGETS = [
  { key: 'gupy', url: 'https://portal.gupy.io/api/job-search/jobs?jobName=desenvolvedor&limit=5&offset=0' },
  { key: 'catho', url: 'https://www.catho.com.br/vagas/?q=desenvolvedor' },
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
        accept: 'application/json, text/html',
      },
    })
    return { res, ms: Date.now() - started }
  } finally {
    clearTimeout(timer)
  }
}

async function probeGupy() {
  const { url } = PROBE_TARGETS[0]
  try {
    const { res, ms } = await timedFetch(url)
    const text = await res.text()
    const parsed = (() => { try { return JSON.parse(text) } catch { return null } })()
    const jobs = Array.isArray(parsed?.data) ? parsed.data : []
    const first = jobs[0]
    return {
      url,
      status: res.status,
      ms,
      bytes: text.length,
      jobs: jobs.length,
      first: first ? { name: first.name ?? null, company: first.careerPageName ?? null, url: first.jobUrl ?? null } : null,
      ...(parsed ? {} : { parseError: 'resposta não é JSON' }),
    }
  } catch (e) {
    return { url, status: null, ms: null, bytes: null, error: String(e?.message || e).slice(0, 200) }
  }
}

async function probeCatho() {
  const { url } = PROBE_TARGETS[1]
  try {
    const { res, ms } = await timedFetch(url)
    const html = await res.text()
    // Mesmo marcador que src/market.js usa para extrair vagas do HTML:
    // links /vagas/<slug>/<id>.
    const jobLinks = html.match(/\/vagas\/[^/"]+\/\d+/g) || []
    const plain = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
    return {
      url,
      status: res.status,
      ms,
      bytes: html.length,
      hasJobLinks: jobLinks.length > 0,
      jobLinkCount: jobLinks.length,
      snippet: plain.slice(0, TEXT_SNIPPET_LEN),
    }
  } catch (e) {
    return { url, status: null, ms: null, bytes: null, error: String(e?.message || e).slice(0, 200) }
  }
}

export async function onRequestGet() {
  const [gupy, catho] = await Promise.all([probeGupy(), probeCatho()])
  return json({
    ok: true,
    temporary: true,
    note: 'Probe temporário — remover após o teste. Termo fixo "desenvolvedor"; nenhuma entrada do cliente influencia os URLs buscados.',
    term: 'desenvolvedor',
    gupy,
    catho,
  })
}
