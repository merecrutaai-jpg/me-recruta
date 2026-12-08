// Cliente da API do kit (Fase 1, plano §5). Todas as chamadas usam o token
// do Supabase; nenhuma joga erro na tela sozinha — devolvem { ok, server }
// para o componente decidir o fallback local (fila do navegador, Fase 2).
// server:false significa "tabelas da Fase 1 ainda não aplicadas": o kit
// continua utilizável localmente, sem extensão.
import { supabase } from './supabase'

async function token() {
  try {
    const { data } = await supabase.auth.getSession()
    return data?.session?.access_token || ''
  } catch { return '' }
}

async function call(path, { method = 'GET', body } = {}) {
  const t = await token()
  if (!t) return { ok: false, error: 'login_necessario' }
  let res
  try {
    res = await fetch(path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    return { ok: false, error: 'sem_rede' }
  }
  const out = await res.json().catch(() => ({}))
  if (!res.ok) return { ok: false, server: out.error !== 'tabelas_nao_aplicadas', error: out.error || `erro ${res.status}`, message: out.message || '', ...out }
  return { ok: true, server: true, ...out }
}

export const importJob = ({ url, rawText, title, company, platform }) =>
  call('/api/jobs/import', { method: 'POST', body: { url, raw_text: rawText, title, company, platform } })

export const prepareQueue = ({ limit = 5, jobIds, resume, prefs, answerBank, limits, resumeVersion = 1 }) =>
  call('/api/queue/prepare', { method: 'POST', body: { limit, jobIds, resume, prefs, answerBank, limits, resume_version: resumeVersion } })

export const getKit = (jobId) => call(`/api/jobs/${encodeURIComponent(jobId)}/kit`)

export const getServerQueue = (status) => call(`/api/queue${status ? `?status=${encodeURIComponent(status)}` : ''}`)

export const confirmServer = (jobId, outcome, note, extra) =>
  call(`/api/queue/${encodeURIComponent(jobId)}/confirm`, { method: 'POST', body: { outcome, note, ...(extra || {}) } })

export const getServerUsage = () => call('/api/usage')

// Currículos por vaga de foco (08/12/2026): lista os existentes e gera o
// currículo de um cargo de foco (kit da Fase 1, sem entrar na fila).
export const listFocus = () => call('/api/focus')

export const generateFocus = ({ role, resume, prefs, answerBank }) =>
  call('/api/focus', { method: 'POST', body: { role, resume, prefs, answerBank } })

// Envio de e-mail com currículo (Fase 1): busca por CNPJ, rascunho com IA,
// envio com PDF em anexo e lista de enviados. O opt-out é público (a página
// de remoção não precisa de login), por isso vai direto no fetch.
export const lookupCompany = (cnpj) => call(`/api/company?cnpj=${encodeURIComponent(cnpj)}`)

export const draftEmail = ({ company, resume, prefs }) =>
  call('/api/email/draft', { method: 'POST', body: { company, resume, prefs } })

export const sendEmail = (payload) =>
  call('/api/email/send', { method: 'POST', body: payload })

export const listEmailSends = () => call('/api/email/sends')

export const optoutEmail = async ({ email, userId }) => {
  try {
    const res = await fetch('/api/email/optout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, user_id: userId }),
    })
    return { ok: res.ok, html: await res.text().catch(() => '') }
  } catch {
    return { ok: false, error: 'sem_rede' }
  }
}
