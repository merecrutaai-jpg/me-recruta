// POST /api/email/send — envio de e-mail, Fase 1 (07/12/2026).
// Envia o currículo em PDF por e-mail a uma empresa com e-mail no cadastro
// público do CNPJ, via Brevo (plano gratuito, 300/dia). O anexo é SEMPRE o
// PDF — kit da vaga quando há kitJobId (gera na hora com o mesmo generateKit
// da fila se ainda não existir), senão o currículo base. Nada é enviado sem
// a pessoa revisar antes: o front monta assunto/corpo (com rascunho da IA)
// e só chama aqui no clique de enviar.
// Salvaguardas (LGPD/antispam): dedupe por empresa (segundo envio exige
// confirmação explícita), limite de 50/dia por usuário, lista de supressão
// (email_optouts), rodapé com identificação/origem/opt-out. Sem a chave da
// Brevo, erro claro — o app não quebra. Nenhuma chave vai para o código.
import { json, authUser, sbRest, sbStorageSign, tableMissing, clip } from '../../../lib/ai.js'
import { buildKitPdf } from '../../../lib/pdf.js'
import { tailor } from '../../../src/tailor.js'
import {
  EMAIL_DAILY_LIMIT, bytesToBase64, emailFooter, isValidEmail, sendBrevo,
  validCnpj, digitsOnly,
} from '../../../lib/email.js'

const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''))

async function pdfBytesFromUrl(url) {
  if (!url) return null
  try {
    const r = await fetch(url)
    if (!r.ok) return null
    return new Uint8Array(await r.arrayBuffer())
  } catch { return null }
}

// Anexo: kit da vaga (PDF do Storage, gerado na hora se preciso) ou, sem
// kitJobId, o currículo base em PDF. Devolve { bytes, kind }.
async function attachmentPdf({ request, env, user, kitJobId, resume, prefs, answerBank }) {
  if (!kitJobId || !isUuid(kitJobId)) {
    return { bytes: buildKitPdf(tailor(resume, '')), kind: 'curriculo_base' }
  }
  const jobRes = await sbRest(request, `jobs?select=*&id=eq.${kitJobId}&user_id=eq.${user.id}&limit=1`)
  const job = Array.isArray(jobRes.data) ? jobRes.data[0] : null
  if (!job) return { error: 'vaga_nao_encontrada' }
  const kitRes = await sbRest(request, `job_kits?select=pdf_path&user_id=eq.${user.id}&job_id=eq.${job.id}&order=created_at.desc&limit=1`)
  const kit = Array.isArray(kitRes.data) ? kitRes.data[0] : null
  if (kit?.pdf_path) {
    const signed = await sbStorageSign(request, kit.pdf_path)
    const bytes = await pdfBytesFromUrl(signed.url)
    if (bytes) return { bytes, kind: 'kit' }
  }
  // Sem kit pronto: gera na hora com o mesmo generateKit da fila.
  const { generateKit } = await import('../../../lib/generate-kit.js')
  const out = await generateKit({ env, request, user, job, resume, prefs: prefs || {}, answerBank: answerBank || {} })
  if (!out.error && out.pdfUrl) {
    const bytes = await pdfBytesFromUrl(out.pdfUrl)
    if (bytes) return { bytes, kind: 'kit' }
  }
  if (out.error === 'tabelas_nao_aplicadas') return { error: 'tabelas_nao_aplicadas' }
  // Kit indisponível: o envio continua com o currículo base, avisando no retorno.
  return { bytes: buildKitPdf(tailor(resume, '')), kind: 'curriculo_base', kitWarning: 'Não consegui gerar o kit desta vaga agora — enviei o currículo base.' }
}

export async function onRequestPost({ request, env }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }

  // Provedor: sem as secrets, erro claro com o passo a passo — nada quebra.
  const apiKey = env?.BREVO_API_KEY
  const fromEmail = env?.BREVO_FROM_EMAIL
  if (!apiKey || !fromEmail) {
    return json({
      error: 'provedor_nao_configurado',
      message: 'O envio de e-mail ainda não está ativo: crie uma conta gratuita na Brevo (brevo.com), verifique seu e-mail como remetente em Senders e cadastre os secrets BREVO_API_KEY e BREVO_FROM_EMAIL no projeto Pages (Settings > Environment variables).',
    }, 503)
  }

  const cnpj = digitsOnly(body.cnpj)
  const to = String(body.to || '').trim().toLowerCase()
  const subject = clip(String(body.subject || '').trim(), 200)
  const text = clip(String(body.body || '').trim(), 5000)
  const resume = String(body.resume || '')
  const companyName = clip(String(body.companyName || '').trim(), 160)
  if (!validCnpj(cnpj)) return json({ error: 'cnpj_invalido', message: 'Informe um CNPJ válido com 14 dígitos.' }, 400)
  if (!isValidEmail(to)) return json({ error: 'email_invalido', message: 'Informe um e-mail de destino válido.' }, 400)
  if (!subject) return json({ error: 'sem_assunto', message: 'Escreva o assunto do e-mail.' }, 400)
  if (!text) return json({ error: 'sem_corpo', message: 'Escreva o corpo do e-mail.' }, 400)
  if (!resume.trim()) return json({ error: 'curriculo_vazio', message: 'Cadastre o currículo base antes de enviar.' }, 400)
  if (!companyName) return json({ error: 'sem_empresa', message: 'Busque a empresa por CNPJ antes de enviar.' }, 400)

  // Tabelas da migration aplicada? Mesmo padrão da Fase 1 (503).
  const probe = await sbRest(request, `email_sends?select=id&user_id=eq.${user.id}&limit=1`)
  if (tableMissing(probe)) return json({ error: 'tabelas_nao_aplicadas', message: 'As tabelas do envio de e-mail ainda não foram aplicadas no Supabase. Aplique a migration 20261207_envio_email.sql no Dashboard.' }, 503)
  if (!probe.ok) return json({ error: 'nao_li_envios' }, 502)

  // Lista de supressão: quem pediu para não receber, não recebe.
  const opt = await sbRest(request, `email_optouts?select=id&user_id=eq.${user.id}&email=eq.${encodeURIComponent(to)}&limit=1`)
  if (Array.isArray(opt.data) && opt.data.length) {
    return json({ error: 'optout', message: 'Este e-mail pediu para não receber mais mensagens. Escolha outro destinatário.' }, 403)
  }

  // Dedupe: um e-mail por empresa; o segundo exige confirmação explícita.
  const dup = await sbRest(request, `email_sends?select=id,sent_at&user_id=eq.${user.id}&cnpj=eq.${cnpj}&to_email=eq.${encodeURIComponent(to)}&order=sent_at.desc&limit=1`)
  const prev = Array.isArray(dup.data) ? dup.data[0] : null
  if (prev && !body.confirmDuplicate) {
    return json({ error: 'ja_enviado', message: `Você já enviou um e-mail a esta empresa em ${prev.sent_at ? new Date(prev.sent_at).toLocaleDateString('pt-BR') : 'outra data'}. Confirme para enviar de novo.`, sent_at: prev.sent_at }, 409)
  }

  // Limite diário do app (50/dia), abaixo do teto do provedor (300/dia).
  const today = new Date().toISOString().slice(0, 10)
  const day = await sbRest(request, `email_sends?select=id&user_id=eq.${user.id}&sent_at=gte.${today}T00:00:00Z&limit=${EMAIL_DAILY_LIMIT + 1}`)
  const sentToday = Array.isArray(day.data) ? day.data.length : 0
  if (sentToday >= EMAIL_DAILY_LIMIT) {
    return json({ error: 'limite_diario', message: `Você já enviou ${EMAIL_DAILY_LIMIT} e-mails hoje. Tente de novo amanhã.`, sent_today: sentToday, limit: EMAIL_DAILY_LIMIT }, 429)
  }

  const attach = await attachmentPdf({ request, env, user, kitJobId: body.kitJobId, resume, prefs: body.prefs || {}, answerBank: body.answerBank || {} })
  if (attach.error === 'vaga_nao_encontrada') return json({ error: 'vaga_nao_encontrada', message: 'A vaga do kit escolhido não existe mais.' }, 404)
  if (attach.error === 'tabelas_nao_aplicadas') return json({ error: 'tabelas_nao_aplicadas', message: 'As tabelas do envio de e-mail ainda não foram aplicadas no Supabase.' }, 503)
  if (!attach.bytes?.length) return json({ error: 'sem_anexo', message: 'Não consegui gerar o PDF do currículo agora. Tente de novo em instantes.' }, 502)

  const senderName = String(body.prefs?.name || '').trim() || 'Me Recruta'
  const origin = new URL(request.url).origin
  const footer = emailFooter({ senderName, origin, email: to, userId: user.id })
  const sent = await sendBrevo({
    apiKey, from: { name: senderName, email: fromEmail },
    replyTo: user.email ? { email: user.email, name: senderName } : null,
    to: { email: to, name: companyName },
    subject,
    textContent: `${text}${footer.text}`,
    htmlContent: `<p>${esc(text).replace(/\n/g, '<br>')}</p>${footer.html}`,
    attachment: { content: bytesToBase64(attach.bytes), name: 'curriculo.pdf' },
  })
  if (!sent.ok) return json({ error: sent.error || 'falha_provedor', message: sent.message || 'O provedor de e-mail recusou o envio.' }, sent.error === 'limite_provedor' ? 429 : 502)

  const row = await sbRest(request, 'email_sends', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: {
      user_id: user.id, cnpj, company_name: companyName, to_email: to, subject,
      provider: 'brevo', provider_status: sent.messageId || null,
      kit_job_id: isUuid(body.kitJobId) ? body.kitJobId : null,
    },
  })
  const id = Array.isArray(row.data) ? row.data[0]?.id : null
  return json({
    ok: true, id, recorded: !!id, messageId: sent.messageId || null,
    sent_today: sentToday + 1, limit: EMAIL_DAILY_LIMIT,
    attachment: attach.kind, kitWarning: attach.kitWarning || null,
  })
}
