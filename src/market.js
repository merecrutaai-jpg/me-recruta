import { supabase } from './supabase'
import { detectModes, modeFit, gupyMode, allModes } from './workModes'

// Transforma os dados coletados pela extensão (Gupy JSON + HTML da Catho) em números por cargo.
// Nada é estimado aqui: salário só entra quando a vaga divulga um valor.

// "R$ 5.500" | "A partir de R$ 9.000,00" | "De R$ 3.000,00 a R$ 4.000,00" | "Até R$ 7.000" | "A combinar"
export function parseSalary(text) {
  const t = String(text || '')
  if (/a combinar/i.test(t)) return null
  const nums = [...t.matchAll(/R\$\s?([\d.]+(?:,\d{1,2})?)/g)].map((m) => Number(m[1].replace(/\./g, '').replace(',', '.')))
    .filter((n) => n >= 800 && n <= 100000)
  if (!nums.length) return null
  if (nums.length >= 2) return Math.round((nums[0] + nums[1]) / 2)
  return nums[0]
}

export function parseCatho(html, baseUrl = 'https://www.catho.com.br') {
  if (!html) return { total: null, jobs: [] }
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const totalTxt = [...doc.querySelectorAll('p')].map((p) => p.textContent.replace(/\s+/g, ' ').trim()).find((t) => /^\d[\d.]*\s+resultados?$/i.test(t))
  const total = totalTxt ? Number(totalTxt.replace(/\D/g, '')) : null
  const seen = new Set()
  const jobs = []
  for (const a of doc.querySelectorAll('h2 a[href*="/vagas/"], h3 a[href*="/vagas/"]')) {
    const href = a.getAttribute('href') || ''
    if (!/\/vagas\/[^/]+\/\d+/.test(href) || seen.has(href)) continue
    seen.add(href)
    const card = a.closest('article, li') || a.parentElement?.parentElement
    const lines = (card?.textContent || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
    const salaryLine = lines.find((l) => /R\$|a combinar/i.test(l)) || ''
    const flat = (card?.textContent || '').replace(/\s+/g, ' ')
    const loc = flat.match(/\d+\s+vagas?\s*-\s*([\p{Lu}][\p{L}' ]+?)(?=\s*(?:R\$|A [Cc]ombinar|A partir|De R\$|Até|Suas chances|Empresa|$))/u)
    const dateLine = lines.find((l) => /^Publicada em/i.test(l)) || ''
    const name = a.textContent.replace(/\s+/g, ' ').trim()
    const after = flat.slice(flat.indexOf(name) + name.length)
    const company = ((after.match(/^\s*(.+?)\s+\d+\s+vagas?\s*-/) || [])[1] || '').replace(/\s*Por que\?\s*/, '').trim()
    jobs.push({
      name,
      company: /^(empresa confidencial|cliente)$/i.test(company) ? 'Confidencial' : company.slice(0, 80),
      url: new URL(href, baseUrl).href,
      salaryText: salaryLine,
      salary: parseSalary(salaryLine),
      city: loc ? loc[1].trim() : '',
      date: dateLine.replace(/^Publicada em\s*/i, ''),
    })
  }
  return { total, jobs }
}

const median = (arr) => {
  if (!arr.length) return null
  const s = [...arr].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}

// Vaga relevante = o título contém todas as palavras do termo (ignora gênero e "de/da/em").
const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'em', 'e', 'para', 'a', 'o', 'com', 'pessoa'])
const stems = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(full|front|back)[\s-]+(stack|end)\b/g, '$1$2').replace(/\binteligencia artificial\b/g, 'ia').replace(/\bai\b/g, 'ia').replace(/[^a-z0-9#+]+/g, ' ').split(' ')
  .filter((w) => w && !STOP.has(w)).map((w) => (w.length > 4 ? w.replace(/(as|os|a|o|es|s)$/, '') : w))
export function relevant(title, term) {
  const t = stems(title)
  return stems(term).every((w) => t.some((x) => x.startsWith(w)))
}
// Palavras que sozinhas não definem a área ("Analista", "Sistemas"...).
const GENERIC = new Set(['analist', 'desenvolviment', 'especialist', 'consultor', 'assistente', 'coordenador', 'gerente', 'tecnic', 'auxiliar', 'supervisor', 'lider', 'sistem', 'projet', 'senior', 'pleno', 'junior', 'engineer', 'developer', 'analyst', 'specialist'])
// A vaga conta para o cargo se casa com o termo buscado E com o núcleo do cargo
// (ex.: "Analista de Sistemas" não conta para "Analista de Desenvolvimento de Sistemas").
export function relevantFor(title, term, cargo) {
  if (!relevant(title, term)) return false
  if (!cargo) return true
  const core = stems(cargo).filter((w) => !GENERIC.has(w))
  if (!core.length) return relevant(title, cargo)
  const t = stems(title)
  return core.some((w) => t.some((x) => x.startsWith(w)))
}

const topN = (items, n = 5) => Object.entries(items.reduce((acc, x) => { if (x) acc[x] = (acc[x] || 0) + 1; return acc }, {}))
  .sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ k, v }))

export function summarize(raw, cargo, modes) {
  const rel = (j) => relevantFor(j.name, raw.term, cargo)
  const filterModes = modes && modes.length && !allModes(modes)
  const gupyAll = (raw.gupy?.jobs || []).filter((j) => j.type !== 'vacancy_type_talent_pool')
  const gupyJobs = gupyAll.filter(rel).filter((j) => !filterModes || modes.includes(gupyMode(j.workplace)))
  // Catho: uma página (sem filtro) ou uma por modalidade aceita (busca já filtrada pelo site).
  const pages = raw.cathoByMode ? raw.cathoByMode.map((p) => ({ ...p, filtered: true })) : [{ ...(raw.catho || {}), filtered: false }]
  let cathoTotal = null, cathoAll = [], cathoJobsRel = []
  for (const pg of pages) {
    const parsed = parseCatho(pg.html)
    // Sem filtro do site, a modalidade só é aceita se o anúncio disser (versões antigas da extensão).
    const ok = (j) => rel(j) && (pg.filtered || !filterModes || modeFit(detectModes(`${j.name} ${j.salaryText} ${j.city}`), modes) === 'ok')
    const jobs = parsed.jobs.filter(ok)
    // A Catho ordena por relevância (~20 por página): se a 1ª página já traz vagas de outra área,
    // as do cargo acabaram ali; se todas são do cargo, vale o total da busca.
    const allRelevant = (pg.filtered || !filterModes) && jobs.length === parsed.jobs.length
    if (parsed.total != null) cathoTotal = (cathoTotal || 0) + (allRelevant ? parsed.total : jobs.length)
    cathoAll = cathoAll.concat(parsed.jobs); cathoJobsRel = cathoJobsRel.concat(jobs)
  }
  const catho = { jobs: cathoJobsRel }
  const cathoShare = cathoAll.length ? cathoJobsRel.length / cathoAll.length : 1
  const gupyTotal = raw.gupy?.error ? null : gupyJobs.length
  const salaries = catho.jobs.map((j) => j.salary).filter(Boolean)
  const wp = { remote: 0, hybrid: 0, 'on-site': 0 }
  for (const j of gupyJobs) if (j.workplace in wp) wp[j.workplace] += 1
  const wpTotal = wp.remote + wp.hybrid + wp['on-site']
  const byDate = (a, b) => String(b.date || '').localeCompare(String(a.date || ''))
  const recent = [
    ...gupyJobs.slice().sort(byDate).slice(0, 5).map((j) => ({ name: j.name, company: j.company, place: [j.city, j.state].filter(Boolean).join(' - '), url: j.url, source: 'Gupy', date: j.date })),
    ...catho.jobs.slice(0, 5).map((j) => ({ name: j.name, company: j.company, place: j.city, url: j.url, source: 'Catho', salaryText: j.salaryText })),
  ].filter((j) => /^https:\/\//.test(j.url || '')).slice(0, 8)
  return {
    term: raw.term,
    gupyTotal,
    gupyUrls: gupyJobs.map((j) => j.url),
    gupyWp: wp,
    gupyMore: !!raw.gupy?.more,
    cathoTotal,
    cathoEstimated: cathoShare < 1,
    ignored: (gupyAll.length - gupyJobs.length) + (cathoAll.length - catho.jobs.length),
    openings: (gupyTotal || 0) + (cathoTotal || 0),
    salary: { n: salaries.length, sample: catho.jobs.length, min: salaries.length ? Math.min(...salaries) : null, median: median(salaries), max: salaries.length ? Math.max(...salaries) : null },
    workplace: wpTotal ? { remote: Math.round((wp.remote / wpTotal) * 100), hybrid: Math.round((wp.hybrid / wpTotal) * 100), onsite: Math.round((wp['on-site'] / wpTotal) * 100), n: wpTotal } : null,
    companies: topN([...gupyJobs.map((j) => j.company), ...catho.jobs.map((j) => j.company)].filter((c) => c && c !== 'Confidencial')),
    cities: topN([...gupyJobs.map((j) => j.city || j.state), ...catho.jobs.map((j) => j.city)]),
    titles: [...gupyJobs.map((j) => j.name), ...catho.jobs.map((j) => j.name)].slice(0, 15),
    recent,
    errors: [raw.gupy?.error && `Gupy: ${raw.gupy.error}`, raw.catho?.error && `Catho: ${raw.catho.error}`].filter(Boolean),
    cathoUrl: raw.catho?.url || raw.cathoByMode?.[0]?.url || '',
  }
}

// Busca de novas vagas no Modo Muse (07/12/2026): o servidor busca só a
// Gupy (a Catho bloqueia o datacenter) — o formato devolvido é o mesmo da
// extensão, então summarize é reaproveitado sem mudanças. Não há busca
// automática ao abrir o app nem cron: só no botão do modo.
const MUSE_MARKET_ERR = {
  sem_termos: 'Nenhum cargo com termo de busca válido para consultar a Gupy.',
  login_necessario: 'Sua sessão expirou. Saia e entre de novo.',
}
export async function fetchGupyResults(terms, modes) {
  const { data } = await supabase.auth.getSession()
  const res = await fetch('/api/market', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token || ''}` },
    body: JSON.stringify({ mode: 'gupy', terms, modes }),
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(MUSE_MARKET_ERR[out.error] || out.message || 'Falha na busca.')
  if (!Array.isArray(out.results)) throw new Error('O servidor não devolveu as vagas.')
  return out.results
}

// Junta as vagas recentes de cada termo (via summarize, com o próprio termo
// como cargo), sem repetir URL, com o termo de cada vaga. Cap 24.
export function collectMuseJobs(results, modes) {
  const seen = new Set()
  const jobs = []
  for (const raw of results || []) {
    if (!raw || typeof raw !== 'object') continue
    const s = summarize(raw, raw.term, modes)
    for (const j of s.recent || []) {
      if (!j?.url || seen.has(j.url)) continue
      seen.add(j.url)
      jobs.push({ ...j, term: raw.term })
    }
    if (jobs.length >= 24) break
  }
  return jobs.slice(0, 24)
}

// Chances: estimativa simples e transparente — 70% aderência + 30% volume de vagas abertas.
export function chanceScore(aderencia, openings) {
  const volume = Math.min(100, Math.round((Math.log10((openings || 0) + 1) / Math.log10(500)) * 100))
  const score = Math.round((Number(aderencia) || 0) * 0.7 + volume * 0.3)
  return { score, volume, label: score >= 70 ? 'Alta' : score >= 45 ? 'Média' : 'Baixa' }
}

export const brl = (n) => (n == null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }))
