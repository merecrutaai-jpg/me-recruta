// GET/POST /api/email/optout — envio de e-mail, Fase 1 (07/12/2026).
// Página pública de remoção (opt-out do rodapé do e-mail): quem recebe o
// e-mail clica no link e confirma a remoção, SEM precisar de conta ou login.
// GET mostra a página de confirmação; POST registra a remoção.
// A escrita usa a função SECURITY DEFINER add_email_optout (migration
// 20261207_envio_email.sql), chamada sem token de usuário — ela só insere
// na lista de supressão do remetente indicado no link, nunca lê nem apaga
// nada. O envio (send.js) recusa qualquer e-mail dessa lista.
import { sbAnon } from '../../../lib/email.js'

const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''))
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || '').trim())

const page = (title, body) => new Response(
  `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} — Me Recruta</title><style>body{margin:0;background:#f8fafc;color:#0f172a;font:16px/1.6 system-ui,sans-serif}main{max-width:560px;margin:0 auto;padding:48px 20px}button{background:#0f172a;color:#fff;border:0;border-radius:8px;padding:10px 18px;font-size:15px;cursor:pointer}</style></head><body><main><h1>${esc(title)}</h1>${body}</main></body></html>`,
  { headers: { 'content-type': 'text/html; charset=utf-8' } },
)

export async function onRequestGet({ request }) {
  const url = new URL(request.url)
  const email = String(url.searchParams.get('email') || '').trim().toLowerCase()
  const userId = String(url.searchParams.get('u') || '').trim()
  if (!isEmail(email) || !isUuid(userId)) {
    return page('Link inválido', '<p>Este link de remoção está incompleto. Responda ao e-mail pedindo remoção que a remetente remove você manualmente.</p>')
  }
  return page('Não receber mais e-mails', `<p>Você pediu para não receber mais e-mails de candidatura enviados pelo Me Recruta para <strong>${esc(email)}</strong>.</p><form method="post"><input type="hidden" name="email" value="${esc(email)}"><input type="hidden" name="u" value="${esc(userId)}"><button type="submit">Confirmar remoção</button></form><p style="color:#64748b;font-size:14px">Depois da confirmação, nenhum novo e-mail de candidatura será enviado para este endereço por essa remetente.</p>`)
}

export async function onRequestPost({ request }) {
  let email = '', userId = ''
  const ct = request.headers.get('content-type') || ''
  try {
    if (ct.includes('application/json')) {
      const b = await request.json()
      email = String(b?.email || '').trim().toLowerCase()
      userId = String(b?.user_id || b?.u || '').trim()
    } else {
      const f = await request.formData()
      email = String(f.get('email') || '').trim().toLowerCase()
      userId = String(f.get('u') || f.get('user_id') || '').trim()
    }
  } catch { /* corpo inválido: cai no erro abaixo */ }
  if (!isEmail(email) || !isUuid(userId)) {
    return page('Não foi possível remover', '<p>Os dados do link estavam incompletos. Responda ao e-mail pedindo remoção que a remetente remove você manualmente.</p>')
  }
  const r = await sbAnon('rpc/add_email_optout', { method: 'POST', body: { p_user_id: userId, p_email: email } })
  if (!r.ok) {
    return page('Tente de novo', '<p>Não consegui registrar a remoção agora. Responda ao e-mail pedindo remoção que a remetente remove você manualmente.</p>')
  }
  return page('Removido', `<p>Pronto: <strong>${esc(email)}</strong> foi removido e não receberá mais e-mails de candidatura enviados pelo Me Recruta por essa remetente.</p>`)
}
