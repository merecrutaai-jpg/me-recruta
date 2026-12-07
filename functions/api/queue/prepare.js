// POST /api/queue/prepare — Fase 1, plano §§ 4–5.
// Gera em lote os kits da fila (currículo adaptado em PDF + respostas +
// checklist), respeitando os limites diários configurados.
// Como não há daemon no plano gratuito, a geração acontece nesta requisição
// e fica registrada em ai_jobs (fila durável com retry): cada item ganha uma
// linha (type 'kit', payload_hash = content_hash), processada aqui mesmo;
// se falhar, fica 'falhou' com erro legível e a próxima chamada tenta de
// novo (attempts, máximo 3). O kit é idempotente: mesmo hash, mesmo kit.
import { json, authUser, sbRest, tableMissing } from '../../../lib/ai.js'
import { generateKit } from '../../../lib/generate-kit.js'

const MAX_ATTEMPTS = 3
export const DEFAULT_LIMITS = { catho: 20, linkedin: 5, indeed: 5, gupy: 5, solides: 5, glassdoor: 5 }
// Limite diário padrão para plataforma sem limite configurado (ex.: 'outra',
// a plataforma de toda vaga de texto colado e de link de site desconhecido).
export const DEFAULT_PLATFORM_LIMIT = 5

// Resolve o limite diário de uma plataforma. "Sem limite configurado" NÃO é
// "limite zerado": só um valor explícito 0 (pausado pela pessoa nas
// Configurações) pula a vaga. Sem isso, vaga de texto colado (platform
// 'outra', que não existe em DEFAULT_LIMITS nem no mapa que o front manda)
// era pulada sempre — e o front descartava o pulo em silêncio, então a tela
// dizia "Nenhum kit novo" com a fila cheia (bug de 07/12/2026).
export function resolvePlatformLimit(limits, platform) {
  const raw = limits?.[platform]
  return raw == null ? DEFAULT_PLATFORM_LIMIT : Number(raw) || 0
}

export async function onRequestPost({ request, env }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const resume = String(body.resume || '')
  if (!resume.trim()) return json({ error: 'curriculo_vazio', message: 'Cadastre o currículo base antes de preparar a fila.' }, 400)
  const limit = Math.min(Math.max(1, Number(body.limit) || 5), 20)
  const limits = { ...DEFAULT_LIMITS, ...(body.limits || {}) }

  // Fila pendente no servidor (status fila/kit), mais antigas primeiro.
  const q = await sbRest(request, `queue_items?select=id,job_id,status,match_score&user_id=eq.${user.id}&status=in.(fila,kit)&order=created_at.asc&limit=${limit * 2}`)
  if (tableMissing(q)) return json({ error: 'tabelas_nao_aplicadas', message: 'As tabelas da Fase 1 ainda não foram aplicadas no Supabase. Prepare a fila no navegador.' }, 503)
  if (!q.ok) return json({ error: 'nao_li_a_fila' }, 502)
  let items = Array.isArray(q.data) ? q.data : []
  if (Array.isArray(body.jobIds) && body.jobIds.length) items = items.filter((i) => body.jobIds.includes(i.job_id))

  const results = []
  for (const item of items.slice(0, limit)) {
    const jobRes = await sbRest(request, `jobs?select=*&id=eq.${item.job_id}&user_id=eq.${user.id}&limit=1`)
    const job = Array.isArray(jobRes.data) ? jobRes.data[0] : null
    if (!job) { results.push({ job_id: item.job_id, status: 'falhou', error: 'vaga não encontrada' }); continue }
    const platformLimit = resolvePlatformLimit(limits, job.platform)
    if (platformLimit <= 0) { results.push({ job_id: job.id, status: 'pulado', error: `limite diário de ${job.platform} pausado ou zerado nas Configurações` }); continue }

    // ai_jobs: registra a tentativa (retry com limite).
    const payloadHash = `${job.id}:${String(body.resume_version || 1)}`
    const existing = await sbRest(request, `ai_jobs?select=id,attempts,status&user_id=eq.${user.id}&job_id=eq.${job.id}&type=eq.kit&payload_hash=eq.${encodeURIComponent(payloadHash)}&order=created_at.desc&limit=1`)
    const prev = Array.isArray(existing.data) ? existing.data[0] : null
    if (prev?.status === 'concluido') {
      // Kit em cache: o status no servidor também precisa refletir isso —
      // sem este PATCH, um item cuja primeira atualização falhou ficaria
      // 'fila' no servidor para sempre, mesmo com o kit pronto.
      await sbRest(request, `queue_items?id=eq.${item.id}`, { method: 'PATCH', body: { status: 'kit' } })
      results.push({ job_id: job.id, status: 'kit', cached: true }); continue
    }
    if (prev && prev.attempts >= MAX_ATTEMPTS && prev.status === 'falhou') {
      results.push({ job_id: job.id, status: 'falhou', error: `Já tentei ${MAX_ATTEMPTS} vezes sem sucesso (${prev.error || 'erro'}). Edite o currículo ou a vaga e tente de novo.` })
      continue
    }
    const aiRow = await sbRest(request, 'ai_jobs', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: { user_id: user.id, job_id: job.id, type: 'kit', payload_hash: payloadHash, status: 'processando', attempts: (prev?.attempts || 0) + 1 },
    })
    const aiId = Array.isArray(aiRow.data) ? aiRow.data[0]?.id : null

    const out = await generateKit({ env, request, user, job, resume, prefs: body.prefs || {}, answerBank: body.answerBank || {} })
    if (out.error) {
      if (aiId) await sbRest(request, `ai_jobs?id=eq.${aiId}`, { method: 'PATCH', body: { status: 'falhou', error: out.message || out.error } })
      results.push({ job_id: job.id, status: 'falhou', error: out.message || out.error })
      continue
    }
    await sbRest(request, `queue_items?id=eq.${item.id}`, { method: 'PATCH', body: { status: 'kit', match_score: out.kit?.match_score ?? null } })
    if (aiId) await sbRest(request, `ai_jobs?id=eq.${aiId}`, { method: 'PATCH', body: { status: 'concluido', error: null } })
    results.push({ job_id: job.id, status: 'kit', cached: !!out.cached, match_score: out.kit?.match_score ?? null, pdf_url: out.pdfUrl || null, aiWarning: out.kit?.checklist?.aiWarning || null })
  }
  return json({ ok: true, prepared: results.filter((r) => r.status === 'kit').length, results })
}
