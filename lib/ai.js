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
export const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`tempo esgotado (${ms / 1000}s)`)), ms))])

export async function requireUser(request) {
  const auth = request.headers.get('authorization') || ''
  if (!/^Bearer\s+\S+/.test(auth)) return false
  const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, authorization: auth } })
  return who.ok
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
