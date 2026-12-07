// Utilitários compartilhados pelas funções do Pages (functions/api/*).
export const SUPABASE_URL = 'https://tlteiptioeesaegmibsq.supabase.co'
export const SUPABASE_KEY = 'sb_publishable_l7RCv5JapW1o-E-6eeWw3w_3n8PIGtn'

// Medido em 06/12/2026 no plano gratuito: Llama 4 Scout responde rápido; Gemma 4 e Qwen 3.8
// às vezes devolvem vazio (gastam tokens "pensando"); DeepSeek v4.1 não está no plano gratuito.
export const MODELS = [
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/qwen/qwen3.8-27b',
]

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })
export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
export const clip = (s, n) => String(s || '').slice(0, n)
// Entidades HTML que chegam em títulos/perguntas raspados ("S&#xEA;nior",
// "Cach&#xE9;") e markdown cru da IA ("**Inteligência Artificial**").
// Sem DOM aqui (Workers/service worker): mapa de nomes comuns + numéricas.
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ecirc: 'ê', Ecirc: 'Ê',
  eacute: 'é', Eacute: 'É', egrave: 'è', agrave: 'à', aacute: 'á', atilde: 'ã', Atilde: 'Ã',
  acirc: 'â', ccedil: 'ç', Ccedil: 'Ç', iacute: 'í', oacute: 'ó', ocirc: 'ô', otilde: 'õ',
  uacute: 'ú', ntilde: 'ñ', hellip: '…', mdash: '—', ndash: '–', ldquo: '“', rdquo: '”',
}
export const decodeEntities = (s) => String(s || '')
  .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&([a-zA-Z]+);/g, (m, name) => NAMED_ENTITIES[name] ?? m)
export const stripMarkdown = (s) => String(s || '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/(\*\*|__)([^*_]+?)\1/g, '$2')
  .replace(/`([^`]+)`/g, '$1')
  .replace(/^#{1,6}\s+/gm, '')
export const cleanText = (s) => stripMarkdown(decodeEntities(s)).replace(/\s+/g, ' ').trim()
export const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`tempo esgotado (${ms / 1000}s)`)), ms))])

export async function requireUser(request) {
  return !!(await authUser(request))
}

// Usuário autenticado pelo token do Supabase (ou null). Devolve o id, que é
// o que as tabelas usam como user_id (RLS) — sem service key no Worker:
// o acesso ao banco é feito com o próprio token da pessoa (PostgREST),
// então cada um só lê/escreve as suas linhas.
export async function authUser(request) {
  const auth = request.headers.get('authorization') || ''
  if (!/^Bearer\s+\S+/.test(auth)) return null
  try {
    const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, authorization: auth } })
    if (!who.ok) return null
    const data = await who.json()
    return data?.id ? { id: data.id, email: data.email || '' } : null
  } catch { return null }
}

const bearer = (request) => (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')

// PostgREST com o token da pessoa (RLS aplica user_id = auth.uid()).
// Devolve { ok, status, data } — data é o JSON decodificado (ou null).
// Erro 42P01 / PGRST205 = tabela ainda não existe (migration não aplicada).
export async function sbRest(request, path, { method = 'GET', body, headers = {} } = {}) {
  const token = bearer(request)
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { /* corpo não-JSON */ }
  return { ok: res.ok, status: res.status, data }
}

export const tableMissing = (r) => !r?.ok && (r?.status === 404 || String(r?.data?.code || '').startsWith('42P01') || String(r?.data?.code || '') === 'PGRST205')

// Upload de PDF no bucket privado "kits" (path começa com o user_id).
// Devolve { ok, status }.
export async function sbStorageUpload(request, path, bytes, contentType = 'application/pdf') {
  const token = bearer(request)
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/kits/${path}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, 'content-type': contentType, 'x-upsert': 'true' },
    body: bytes,
  })
  return { ok: res.ok, status: res.status }
}

// URL assinada de curta duração para um arquivo do bucket "kits".
export async function sbStorageSign(request, path, expiresIn = 3600) {
  const token = bearer(request)
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/kits/${path}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ expiresIn }),
  })
  if (!res.ok) return { ok: false, status: res.status }
  const data = await res.json().catch(() => ({}))
  return { ok: true, url: data?.signedURL ? `${SUPABASE_URL}/storage/v1${data.signedURL}` : null }
}

export function extractJson(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '')
  const start = t.indexOf('{'), end = t.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('sem JSON')
  return JSON.parse(t.slice(start, end + 1))
}

export async function runJson(ai, prompt, { maxTokens = 2500, perModelMs = 40000, totalMs = 85000 } = {}) {
  const t0 = Date.now()
  const tried = []
  for (const model of MODELS) {
    const left = totalMs - (Date.now() - t0)
    if (left < 8000) break
    try {
      const out = await withTimeout(ai.run(model, {
        messages: [
          { role: 'system', content: 'Responda somente com JSON válido, sem explicações e sem raciocínio visível.' },
          { role: 'user', content: prompt },
        ],
        max_tokens: maxTokens,
        temperature: 0.2,
      }), Math.min(perModelMs, left))
      const msg = out?.choices?.[0]?.message
      const text = typeof out === 'string' ? out : (out?.response || msg?.content || msg?.reasoning_content || '')
      if (!text || (typeof text === 'string' && !text.includes('{'))) throw new Error('resposta vazia')
      return { model, data: typeof text === 'object' ? text : extractJson(text) }
    } catch (e) { tried.push(`${model.split('/').pop()}: ${String(e?.message || e).slice(0, 80)}`) }
  }
  throw new Error(tried.join(' | ') || 'nenhum modelo respondeu')
}
