// Utilitários do envio de e-mail com currículo (Fase 1, 07/12/2026).
// Puro em relação ao HTTP (exceto sendBrevo/sbAnon, que recebem fetch).
// Provedor escolhido: Brevo (plano gratuito, 300/dia). Verificado na doc
// atual em 07/12/2026: a Brevo deixa enviar a qualquer destinatário depois
// de verificar UM endereço de remetente por link de confirmação — sem
// domínio próprio e sem DNS. O Resend foi descartado: o remetente de testes
// (onboarding@resend.dev) só envia para o próprio e-mail da conta; para
// terceiros exige domínio verificado, e a usuária não tem domínio (só
// me-recruta.pages.dev). Ressalva: se o remetente verificado for um e-mail
// gratuito (ex.: Gmail), a Brevo pode trocar o From por @brevosend.com —
// por isso o corpo do e-mail sempre identifica a remetente pelo nome.
// Chaves só como secrets do Pages (BREVO_API_KEY, BREVO_FROM_EMAIL) —
// nunca no código. Sem elas, o envio devolve erro claro e o app explica.
import { SUPABASE_URL, SUPABASE_KEY } from './ai.js'

export const EMAIL_DAILY_LIMIT = 50 // por usuário, abaixo do teto do provedor (300/dia)
export const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email'

export const digitsOnly = (s) => String(s || '').replace(/\D/g, '')

// CNPJ válido: 14 dígitos + os dois dígitos verificadores (algoritmo oficial).
export function validCnpj(cnpj) {
  const d = digitsOnly(cnpj)
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false
  const dv = (base, weights) => {
    let sum = 0
    for (let i = 0; i < weights.length; i++) sum += Number(base[i]) * weights[i]
    const r = sum % 11
    return r < 2 ? 0 : 11 - r
  }
  if (dv(d.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) !== Number(d[12])) return false
  return dv(d.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[13])
}

export function isValidEmail(email) {
  const e = String(email || '').trim()
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254
}

// Base64 de bytes sem depender de Buffer (o Worker não o garante).
export function bytesToBase64(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  let bin = ''
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000))
  return btoa(bin)
}

// Rodapé obrigatório (LGPD/antispam): identifica a remetente, diz a origem
// do contato (cadastro público do CNPJ) e dá o opt-out. O link leva à
// página pública de remoção (GET /api/email/optout?email=...&u=<user_id>).
export function emailFooter({ senderName, origin, email, userId }) {
  const link = `${String(origin || '').replace(/\/$/, '')}/api/email/optout?email=${encodeURIComponent(String(email || '').toLowerCase())}&u=${encodeURIComponent(String(userId || ''))}`
  const text = [
    '',
    '—',
    `Enviado por ${senderName || 'Me Recruta'} através do Me Recruta.`,
    'Seu e-mail consta no cadastro público do CNPJ da empresa (Receita Federal).',
    `Se não quiser receber e-mails como este, responda pedindo remoção ou acesse: ${link}`,
  ].join('\n')
  const html = `<p style="color:#64748b;font-size:12px">Enviado por ${escapeHtml(senderName || 'Me Recruta')} através do Me Recruta.<br>Seu e-mail consta no cadastro público do CNPJ da empresa (Receita Federal).<br>Se não quiser receber e-mails como este, <a href="${link}">clique aqui para não receber mais</a> ou responda pedindo remoção.</p>`
  return { text, html, link }
}
const escapeHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Rascunho de abordagem inicial SEM IA (fallback da degradação graciosa):
// só dados do perfil e da empresa — nunca inventa competência, experiência
// ou dado que não esteja nos fatos. O mesmo texto pré-preenche o front.
export function draftFallback({ name, roles, city, company }) {
  const n = String(name || '').trim()
  const role = String(roles || '').split(',').map((s) => s.trim()).filter(Boolean)[0] || ''
  const comp = String(company?.nome_fantasia || company?.razao_social || 'a empresa').trim()
  // A área (do mapa área → CNAEs) vale mais que a descrição crua do CNAE.
  const area = String(company?.area || company?.cnae_descricao || '').trim()
  const subject = `Currículo: ${n || 'candidata'}${role ? ` — ${role}` : ''}`
  const lines = [
    'Olá, tudo bem?',
    '',
    `Meu nome é ${n || '—'}${role ? `, e atuo como ${role}` : ''}. Encontrei ${comp.startsWith('a ') ? comp : `a ${comp}`}${area ? `, que atua com ${area.toLowerCase()}` : ''}, e gostaria de apresentar meu currículo para oportunidades na área${city ? ` — moro em ${city}` : ''}.`,
    '',
    'Segue meu currículo em anexo. Fico à disposição para uma conversa.',
    '',
    'Atenciosamente,',
    n || '',
  ]
  return { subject, body: lines.join('\n') }
}

// Envia pela API transacional da Brevo (HTTPS). fetchImpl injetável p/ teste.
// Devolve { ok, messageId } ou { ok:false, error, status } com erro legível.
export async function sendBrevo({ apiKey, from, replyTo, to, subject, textContent, htmlContent, attachment }, fetchImpl = fetch) {
  let res
  try {
    res = await fetchImpl(BREVO_API_URL, {
      method: 'POST',
      headers: { accept: 'application/json', 'api-key': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        sender: { name: from.name, email: from.email },
        to: [{ email: to.email, name: to.name || '' }],
        ...(replyTo?.email ? { replyTo: { email: replyTo.email, name: replyTo.name || '' } } : {}),
        subject,
        textContent,
        htmlContent,
        ...(attachment ? { attachment: [{ content: attachment.content, name: attachment.name }] } : {}),
      }),
    })
  } catch (e) {
    return { ok: false, error: 'sem_rede', message: `Não consegui falar com o provedor de e-mail (${String(e?.message || e).slice(0, 100)}).` }
  }
  const data = await res.json().catch(() => ({}))
  if (res.ok && data?.messageId) return { ok: true, messageId: data.messageId }
  if (res.status === 401) return { ok: false, error: 'chave_invalida', message: 'A chave da Brevo está inválida. Confira o secret BREVO_API_KEY no projeto Pages.' }
  if (res.status === 400 && /sender/i.test(String(data?.message || data?.code || ''))) {
    return { ok: false, error: 'remetente_nao_verificado', message: 'O e-mail remetente ainda não foi verificado na Brevo. Verifique o endereço em Senders na conta Brevo e confirme o link recebido.' }
  }
  if (res.status === 402 || res.status === 429) return { ok: false, error: 'limite_provedor', message: 'O limite diário da Brevo foi atingido. Tente de novo amanhã.' }
  return { ok: false, error: 'falha_provedor', message: `O provedor de e-mail recusou o envio (HTTP ${res.status}). ${String(data?.message || '').slice(0, 120)}` }
}

// PostgREST sem token de usuário (só a chave anônima): usado pelo opt-out
// público, que chama a função SECURITY DEFINER add_email_optout (migration
// 20261207_envio_email.sql). Não lê nem escreve nenhuma outra tabela.
export async function sbAnon(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: { apikey: SUPABASE_KEY, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { /* corpo não-JSON */ }
  return { ok: res.ok, status: res.status, data }
}
