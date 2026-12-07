// POST /api/jobs/import — Fase 1, plano §§ 4–5.
// Cola o link da vaga (ou o texto dela) e entra para a fila, sem extensão.
// O Worker busca SÓ metadados públicos da página (sem login, sem cookies,
// sem scraping autenticado): se a página for um muro de login ou não
// responder, devolve needs_text e a pessoa cola o texto da vaga.
// Deduplicação pela chave única (user_id, source_url_normalized).
// Sem as tabelas da migration, devolve 503 tabelas_nao_aplicadas e o
// navegador usa a fila local (Fase 2) — sem erro para a pessoa.
import { json, clip, cleanText, authUser, sbRest, tableMissing } from '../../../lib/ai.js'
import { normalizeUrl, dedupeKey, detectPlatform, extractJobMeta, parseRawJobText, contentHash } from '../../../lib/kit.js'

const FETCH_MS = 8000

// Plataformas que o cliente pode declarar ao colar o texto da vaga
// (a UI oferece um <select>; o texto colado não tem URL para detectar).
// Qualquer outro valor vira 'outra' — nunca confia em string livre.
const PLATFORM_ALLOWLIST = ['linkedin', 'catho', 'gupy', 'indeed', 'solides', 'glassdoor', 'outra']

async function fetchPublic(url) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), FETCH_MS)
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; MeRecruta/1.0; +https://me-recruta.pages.dev/)', accept: 'text/html,application/xhtml+xml' },
    })
    if (!res.ok) return { ok: false, status: res.status }
    const html = await res.text()
    return { ok: true, html: html.slice(0, 200000) }
  } catch (e) { return { ok: false, error: String(e?.message || e).slice(0, 120) } }
  finally { clearTimeout(t) }
}

export async function onRequestPost({ request }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }

  let job
  if (body.raw_text?.trim()) {
    const parsed = await parseRawJobText(body.raw_text)
    const platform = PLATFORM_ALLOWLIST.includes(body.platform) ? body.platform : 'outra'
    job = { ...parsed, title: clip(body.title || parsed.title, 300), company: clip(body.company || parsed.company, 200), url: null, raw_text: true, platform }
  } else if (body.url?.trim()) {
    const url = String(body.url).trim()
    if (!/^https?:\/\//i.test(url)) return json({ error: 'url_invalida' }, 400)
    const fetched = await fetchPublic(url)
    if (!fetched.ok) {
      return json({ ok: true, needs_text: true, reason: 'nao_consegui_ler_a_pagina', message: 'Não consegui ler essa página (ela pode exigir login). Cole o texto da vaga que eu importo mesmo assim.', url })
    }
    const meta = extractJobMeta(fetched.html, url)
    if (meta.needsText) {
      return json({ ok: true, needs_text: true, reason: 'pagina_exige_login', message: 'Essa página exige login para ver a vaga. Cole o texto da vaga que eu importo mesmo assim.', url, title: meta.title, company: meta.company })
    }
    job = { url: normalizeUrl(url), source_url_normalized: normalizeUrl(url), title: clip(meta.title || url, 300), company: clip(meta.company, 200), description: clip(meta.description, 8000), platform: meta.platform, raw_text: false }
  } else {
    return json({ error: 'sem_url_nem_texto' }, 400)
  }
  if (!job.title) job.title = job.url || 'Vaga sem título'
  if (!job.source_url_normalized) job.source_url_normalized = normalizeUrl(job.url || '')

  // A vaga já existe? (consulta antes do upsert — a chave única impede
  // duplicata, mas só a consulta diz se ESTA importação duplicou.)
  const existing = await sbRest(request, `jobs?select=id&user_id=eq.${user.id}&source_url_normalized=eq.${encodeURIComponent(job.source_url_normalized)}`)
  if (tableMissing(existing)) return json({ error: 'tabelas_nao_aplicadas', message: 'As tabelas da Fase 1 ainda não foram aplicadas no Supabase. A vaga fica só na fila deste navegador.' }, 503)
  const alreadyThere = Array.isArray(existing.data) && existing.data.length > 0

  // Upsert da vaga (a chave única impede duplicata) + item na fila.
  const upsert = await sbRest(request, 'jobs?on_conflict=user_id,source_url_normalized', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: {
      user_id: user.id, source_url_normalized: job.source_url_normalized, url: job.url || null,
      title: cleanText(job.title), company: cleanText(job.company), platform: job.platform || detectPlatform(job.url),
      description: clip(job.description || '', 8000), raw_text: !!job.raw_text,
    },
  })
  if (tableMissing(upsert)) return json({ error: 'tabelas_nao_aplicadas', message: 'As tabelas da Fase 1 ainda não foram aplicadas no Supabase. A vaga fica só na fila deste navegador.' }, 503)
  if (!upsert.ok || !Array.isArray(upsert.data) || !upsert.data[0]?.id) {
    return json({ error: 'nao_salvei_a_vaga', message: 'Não consegui salvar a vaga agora. Tente de novo em instantes.' }, 502)
  }
  const saved = upsert.data[0]
  const q = await sbRest(request, 'queue_items?on_conflict=user_id,job_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: { user_id: user.id, job_id: saved.id, status: 'fila' },
  })
  if (tableMissing(q)) return json({ error: 'tabelas_nao_aplicadas' }, 503)
  const queueItem = Array.isArray(q.data) ? q.data[0] : null
  return json({
    ok: true, deduped: alreadyThere,
    job: { id: saved.id, url: saved.url, title: saved.title, company: saved.company, platform: saved.platform, description: saved.description },
    queue_item: queueItem ? { id: queueItem.id, status: queueItem.status } : null,
    dedupe_key: dedupeKey({ url: saved.url || saved.source_url_normalized, title: saved.title, company: saved.company }),
    content_hash: await contentHash(saved, ''),
  })
}
