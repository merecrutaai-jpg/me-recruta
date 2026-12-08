// GET/POST /api/focus — currículos por vaga de foco (08/12/2026).
// Uma vaga de foco por cargo em prefs.roles: upsert em jobs com
// source_url_normalized 'foco:' + sha256(cargo normalizado).slice(0, 32),
// SEM queue_item (foco não entra na fila) e SEM migration nova (o dedupe
// usa o cache por content_hash de job_kits). O currículo é o kit da Fase 1
// (generateKit): PDF adaptado, aderência e respostas — só com fatos do
// currículo cadastrado, sem inventar dados nem competências.
// Sem as tabelas da migration, devolve 503 tabelas_nao_aplicadas.
import { json, clip, authUser, sbRest, sbStorageSign, tableMissing } from '../../lib/ai.js'
import { generateKit } from '../../lib/generate-kit.js'
import { focusJob } from '../../lib/focus.js'

export async function onRequestGet({ request }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  const jobsRes = await sbRest(request, `jobs?select=id,title,description,source_url_normalized,created_at&user_id=eq.${user.id}&source_url_normalized=like.foco:*&order=created_at.asc`)
  if (tableMissing(jobsRes)) return json({ error: 'tabelas_nao_aplicadas' }, 503)
  if (!jobsRes.ok) return json({ error: 'nao_li_os_focos' }, 502)
  const jobs = Array.isArray(jobsRes.data) ? jobsRes.data : []
  const kitsByJob = {}
  if (jobs.length) {
    const ids = jobs.map((j) => j.id).join(',')
    const kitsRes = await sbRest(request, `job_kits?select=job_id,match_score,pdf_path,answers,checklist,content_hash,created_at&user_id=eq.${user.id}&job_id=in.(${ids})&order=created_at.desc`)
    if (tableMissing(kitsRes)) return json({ error: 'tabelas_nao_aplicadas' }, 503)
    if (kitsRes.ok && Array.isArray(kitsRes.data)) {
      for (const k of kitsRes.data) if (!kitsByJob[k.job_id]) kitsByJob[k.job_id] = k
    }
  }
  const items = []
  for (const job of jobs) {
    const kit = kitsByJob[job.id] || null
    let pdfUrl = null
    if (kit?.pdf_path) { const signed = await sbStorageSign(request, kit.pdf_path); pdfUrl = signed.url }
    items.push({
      role: job.title, job_id: job.id, source_url_normalized: job.source_url_normalized,
      description: job.description || '', has_kit: !!kit,
      match_score: kit?.match_score ?? null, pdf_url: pdfUrl, pdf_missing: !!kit && !kit.pdf_path,
      kit: kit ? { id: kit.id, match_score: kit.match_score, answers: kit.answers || [], checklist: kit.checklist || {}, content_hash: kit.content_hash, created_at: kit.created_at } : null,
      created_at: job.created_at,
    })
  }
  return json({ ok: true, items })
}

export async function onRequestPost({ request, env }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const role = clip(String(body.role || '').trim().replace(/\s+/g, ' '), 300)
  if (!role) return json({ error: 'sem_cargo', message: 'Informe o cargo de foco para gerar o currículo.' }, 400)
  const resume = String(body.resume || '')
  if (!resume.trim()) return json({ error: 'curriculo_vazio', message: 'Cadastre o currículo base antes de gerar o currículo de foco.' }, 400)
  const job = await focusJob(role, body.prefs || {})
  // Upsert da vaga de foco (a chave única impede duplicata). Sem item na fila:
  // o foco não é candidatura — é um currículo guardado para usar quando quiser.
  const upsert = await sbRest(request, 'jobs?on_conflict=user_id,source_url_normalized', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: {
      user_id: user.id, source_url_normalized: job.source_url_normalized, url: null,
      title: job.title, company: '', platform: 'outra',
      description: clip(job.description, 8000), raw_text: false,
    },
  })
  if (tableMissing(upsert)) return json({ error: 'tabelas_nao_aplicadas', message: 'As tabelas da Fase 1 ainda não foram aplicadas no Supabase.' }, 503)
  if (!upsert.ok || !Array.isArray(upsert.data) || !upsert.data[0]?.id) {
    return json({ error: 'nao_salvei_a_vaga', message: 'Não consegui salvar a vaga de foco agora. Tente de novo em instantes.' }, 502)
  }
  const saved = upsert.data[0]
  const out = await generateKit({ env, request, user, job: saved, resume, prefs: body.prefs || {}, answerBank: body.answerBank || {} })
  if (out.error === 'tabelas_nao_aplicadas') return json({ error: 'tabelas_nao_aplicadas' }, 503)
  if (out.error) return json({ error: out.error, message: out.message || 'Não consegui gerar o currículo agora.' }, 502)
  return json({
    ok: true, cached: !!out.cached,
    job: { id: saved.id, title: saved.title, company: saved.company, platform: saved.platform, description: saved.description, source_url_normalized: saved.source_url_normalized },
    match_score: out.kit?.match_score ?? null, pdf_url: out.pdfUrl || null, pdf_error: out.pdfError || null,
    kit: { id: out.kit?.id, match_score: out.kit?.match_score ?? null, answers: out.kit?.answers || [], checklist: out.kit?.checklist || {}, content_hash: out.kit?.content_hash, created_at: out.kit?.created_at },
  })
}
