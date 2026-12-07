// GET /api/jobs/:id/kit — Fase 1, plano §5.
// Devolve o kit pronto da vaga: aderência, respostas, checklist e uma URL
// assinada de curta duração (1h) para o PDF. Não gera kit novo: se ainda
// não foi preparado, devolve 404 kit_nao_preparado (chame POST /api/queue/prepare).
import { json, authUser, sbRest, sbStorageSign, tableMissing } from '../../../../lib/ai.js'

export async function onRequestGet({ request, params }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  const jobId = params?.id
  if (!jobId) return json({ error: 'sem_vaga' }, 400)
  const jobRes = await sbRest(request, `jobs?select=*&id=eq.${jobId}&user_id=eq.${user.id}&limit=1`)
  if (tableMissing(jobRes)) return json({ error: 'tabelas_nao_aplicadas' }, 503)
  const job = Array.isArray(jobRes.data) ? jobRes.data[0] : null
  if (!job) return json({ error: 'vaga_nao_encontrada' }, 404)
  const kitRes = await sbRest(request, `job_kits?select=*&user_id=eq.${user.id}&job_id=eq.${job.id}&order=created_at.desc&limit=1`)
  if (tableMissing(kitRes)) return json({ error: 'tabelas_nao_aplicadas' }, 503)
  const kit = Array.isArray(kitRes.data) ? kitRes.data[0] : null
  if (!kit) return json({ error: 'kit_nao_preparado', message: 'Este kit ainda não foi preparado. Toque em "Preparar fila".' }, 404)
  let pdfUrl = null
  if (kit.pdf_path) { const signed = await sbStorageSign(request, kit.pdf_path); pdfUrl = signed.url }
  return json({
    ok: true,
    job: { id: job.id, url: job.url, title: job.title, company: job.company, platform: job.platform, description: job.description },
    kit: { id: kit.id, match_score: kit.match_score, answers: kit.answers || [], checklist: kit.checklist || {}, content_hash: kit.content_hash, created_at: kit.created_at },
    pdf_url: pdfUrl,
    pdf_missing: !kit.pdf_path,
  })
}
