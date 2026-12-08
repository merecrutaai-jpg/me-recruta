// Geração do kit da vaga (Fase 1, plano §§ 4–5). Usado por
// POST /api/queue/prepare. Puro em relação ao HTTP: recebe env/request e
// devolve o kit pronto (ou lança erro legível).
// Ordem: cache por content_hash → aderência → perguntas previstas (IA) →
// respostas (regras fixas primeiro, IA depois, sempre com evidência) →
// PDF no Worker → upload no Storage → registro em job_kits.
// Degradação graciosa: se a IA falhar, o kit sai mesmo assim (PDF + aderência
// + respostas das regras), com aiWarning registrado — a fila nunca trava.
import { runJson, sbRest, sbStorageUpload, sbStorageSign, tableMissing } from './ai.js'
import { contentHash, matchScore, buildChecklist } from './kit.js'
import { buildKitPdfInfo } from './pdf.js'
import { organizeDoc } from './organize.js'
import { tailor } from '../src/tailor.js'
import { autoAnswers } from '../functions/api/answers.js'
import { cleanText } from './ai.js'

const MAX_QUESTIONS = 6

async function predictQuestions(env, job, resume) {
  const prompt = `Você ajuda uma pessoa a se candidatar a uma vaga. A partir da DESCRIÇÃO DA VAGA abaixo, liste as ${MAX_QUESTIONS} perguntas de triagem MAIS PROVÁVEIS que a plataforma faria (anos de experiência com uma ferramenta, pretensão salarial, disponibilidade, modalidade, idiomas). Responda em português, perguntas curtas, uma por item. Não invente requisitos que a vaga não cita.\n\nVAGA (${job.title || ''} — ${job.company || ''}):\n"""${String(job.description || '').slice(0, 4000)}"""\n\nCURRÍCULO (só para não perguntar o que já está óbvio):\n"""${String(resume || '').slice(0, 3000)}"""\n\nResponda só JSON: {"perguntas":[""]}`
  try {
    const { data } = await runJson(env, prompt, { maxTokens: 1200 })
    const list = Array.isArray(data?.perguntas) ? data.perguntas : []
    return list.map((q, i) => ({ id: `prev-${i + 1}`, label: cleanText(q).slice(0, 300) })).filter((q) => q.label)
  } catch (e) {
    return { error: String(e?.message || e).slice(0, 200) }
  }
}

async function answerQuestions(env, questions, { resume, prefs, job }) {
  // Reaproveita o caminho do modo automático (answers.js): regras fixas
  // primeiro (salário, documentos, anos por experiência), IA depois, sempre
  // com evidência no currículo — nunca inventa.
  const jobText = cleanText(`${job?.title || ''} ${job?.company || ''} ${job?.description || ''}`)
  try {
    const list = await autoAnswers(env, { resume, prefs: prefs || {}, questions, job: jobText })
    return { answers: list }
  } catch (e) {
    return { answers: questions.map((q) => ({ id: q.id, label: q.label, resposta: '', evidencia: '', confianca: 'nenhuma', fonte: '', motivo: `Não consegui responder agora (${String(e?.message || e).slice(0, 120)}). Responda você mesma na tela do kit.` })), aiWarning: `Sugestões da IA indisponíveis: ${String(e?.message || e).slice(0, 160)}` }
  }
}

export async function generateKit({ env, request, user, job, resume, prefs = {}, answerBank = {} }) {
  const hash = await contentHash(job, resume)
  // Cache: mesmo hash → mesmo kit, sem regenerar nem pagar IA de novo.
  const cached = await sbRest(request, `job_kits?select=*&user_id=eq.${user.id}&job_id=eq.${job.id}&content_hash=eq.${hash}&order=created_at.desc&limit=1`)
  if (tableMissing(cached)) return { error: 'tabelas_nao_aplicadas' }
  if (cached.ok && Array.isArray(cached.data) && cached.data[0]) {
    const kit = cached.data[0]
    let pdfUrl = null
    if (kit.pdf_path) { const signed = await sbStorageSign(request, kit.pdf_path); pdfUrl = signed.url }
    return { cached: true, kit: { ...kit, answers: kit.answers || [], checklist: kit.checklist || {} }, pdfUrl, hash }
  }

  const { score, matched } = matchScore(job.description || '', resume)
  let aiWarning = null
  let questions = []
  if (env.AI || env.GEMINI_API_KEY) {
    const predicted = await predictQuestions(env, job, resume)
    if (Array.isArray(predicted)) questions = predicted
    else aiWarning = `Não consegui prever as perguntas da vaga (${predicted.error || 'IA indisponível'}). O kit sai com o PDF e a aderência; as respostas você cola na tela do kit.`
  } else {
    aiWarning = 'Nenhuma IA configurada neste projeto (binding "AI" do Workers AI ou secret GEMINI_API_KEY). O kit sai com o PDF e a aderência; as respostas você cola na tela do kit.'
  }
  const { answers, aiWarning: ansWarning } = questions.length
    ? await answerQuestions(env, questions, { resume, prefs, job })
    : { answers: [], aiWarning: null }
  if (ansWarning) aiWarning = aiWarning ? `${aiWarning} ${ansWarning}` : ansWarning

  // Respostas já guardadas no banco da pessoa valem mais que a previsão.
  const bank = answerBank || {}
  const qkey = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
  for (const a of answers) {
    const known = bank[qkey(a.label)]
    if (known && !a.resposta) { a.resposta = known; a.confianca = 'alta'; a.fonte = 'banco de respostas' }
  }
  const required = questions.map((q) => q.label)
  const checklist = buildChecklist({ required, resume, jobText: job.description || '' })
  checklist.matched_skills = matched
  if (aiWarning) checklist.aiWarning = aiWarning

  // PDF no Worker, a partir do currículo adaptado (tailor — sem texto novo).
  // Organização com a IA (12/2026): corrige digitação, estrutura em seções
  // e condensa para uma página — sem inventar dados. Sem IA configurada, o
  // aiWarning das perguntas já cobre; com falha, o aviso vem do passo e o
  // kit sai com o texto do tailor. O kit nunca trava por causa da organização.
  const tailored = tailor(resume, `${job.title || ''}\n${job.description || ''}`)
  const hasAi = !!(env.AI || env.GEMINI_API_KEY)
  const organized = hasAi ? await organizeDoc(env, tailored, job.title) : { doc: tailored, organized: false, warning: null }
  const doc = organized.doc
  if (organized.warning) aiWarning = aiWarning ? `${aiWarning} ${organized.warning}` : organized.warning
  const { bytes: pdfBytes, pages: pdfPages, overflow: pdfOverflow } = buildKitPdfInfo(doc, { jobTitle: job.title })
  if (pdfOverflow) {
    aiWarning = (aiWarning ? `${aiWarning} ` : '') + `O currículo não coube em uma página (${pdfPages} páginas). Encurte o currículo base para caber tudo em uma página.`
  }
  checklist.pdfPages = pdfPages
  checklist.organized = organized.organized
  if (pdfOverflow) checklist.pdfOverflow = true
  if (aiWarning) checklist.aiWarning = aiWarning
  const pdfPath = `${user.id}/${job.id}-${hash.slice(0, 12)}.pdf`
  let pdfUrl = null, pdfError = null
  const uploaded = await sbStorageUpload(request, pdfPath, pdfBytes)
  if (uploaded.ok) {
    const signed = await sbStorageSign(request, pdfPath)
    pdfUrl = signed.url
  } else {
    pdfError = 'storage_nao_configurado'
    aiWarning = (aiWarning ? `${aiWarning} ` : '') + 'O PDF não pôde ser guardado no Storage (bucket "kits" não configurado). Baixe o PDF gerado no navegador pela tela do kit.'
  }

  const upsert = await sbRest(request, 'job_kits?on_conflict=user_id,job_id,content_hash', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: {
      user_id: user.id, job_id: job.id, resume_version: 1, content_hash: hash,
      pdf_path: uploaded.ok ? pdfPath : null, answers, checklist, match_score: score,
    },
  })
  if (tableMissing(upsert)) return { error: 'tabelas_nao_aplicadas' }
  if (!upsert.ok || !Array.isArray(upsert.data) || !upsert.data[0]) {
    return { error: 'nao_salvei_o_kit', message: 'Não consegui salvar o kit agora. Tente de novo em instantes.' }
  }
  return {
    cached: false, kit: upsert.data[0], pdfUrl, pdfError, hash,
    kitView: { id: job.id, url: job.url, title: job.title, company: job.company, platform: job.platform, match_score: score, answers, checklist, pdf_path: uploaded.ok ? pdfPath : null },
  }
}
