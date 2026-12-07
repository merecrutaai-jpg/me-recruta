// Verificação do fallback de IA (Gemini) + modelo pequeno (07/12/2026).
// Roda com `node scripts/check-ai-fallback.mjs`. Não precisa de navegador
// nem de rede: testa as funções com fetch mockado e o conteúdo dos arquivos.
//
// O problema: a cota gratuita do Workers AI é 10.000 neurons/dia POR CONTA —
// quando acaba, os 3 modelos grandes falham juntos e o kit sai sem as
// respostas da IA. A correção: (a) o modelo pequeno (Llama 3.2 1B) vai
// primeiro na lista — custa bem menos neurons por token, então a cota
// rende muito mais; (b) quando todos os modelos do Workers AI falham e a
// chave GEMINI_API_KEY existe, o runJson tenta o Gemini (API gratuita) com
// o mesmo formato de resposta. Sem a chave, o comportamento é o de antes.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { MODELS, GEMINI_MODELS, runJson } from '../lib/ai.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')
const jsFiles = (dir) => {
  const out = []
  for (const e of readdirSync(new URL(`../${dir}`, import.meta.url))) {
    const p = `${dir}/${e}`
    if (statSync(new URL(`../${p}`, import.meta.url)).isDirectory()) out.push(...jsFiles(p))
    else if (e.endsWith('.js')) out.push(p)
  }
  return out
}

// 1. A ordem é: modelo pequeno primeiro, grandes depois, Gemini de reserva.
check('primeiro modelo da lista é o pequeno (llama-3.2-1b)', MODELS[0] === '@cf/meta/llama-3.2-1b-instruct', MODELS[0])
check('modelos grandes continuam na lista, depois do pequeno',
  MODELS.slice(1).join(',') === '@cf/meta/llama-4-scout-17b-16e-instruct,@cf/google/gemma-4-26b-a4b-it,@cf/qwen/qwen3.8-27b', MODELS.join(','))
check('GEMINI_MODELS tem os 2 modelos Stable (3.8-flash e 3.5-flash-lite)',
  JSON.stringify(GEMINI_MODELS) === JSON.stringify(['gemini-3.8-flash', 'gemini-3.5-flash-lite']), JSON.stringify(GEMINI_MODELS))
const ai = file('lib/ai.js')
check('runGeminiJson existe e usa o header x-goog-api-key (nunca a chave na URL)',
  /export async function runGeminiJson\(key, prompt/.test(ai) && /'x-goog-api-key': key/.test(ai) && !/goog-api-key.*\$\{key\}|key=\$\{key\}|api_key/.test(ai))
check('runJson recebe env e tenta o Gemini depois do Workers AI',
  /export async function runJson\(env, prompt/.test(ai) && /runGeminiJson\(key, prompt/.test(ai) && /env\?\.GEMINI_API_KEY/.test(ai))

// 2. Nenhuma chave hard-coded: nem valor de chave do Google (AIza...), nem
// atribuição de valor a GEMINI_API_KEY; a chave só é lida de env (ou citada
// como nome do secret em comentário/mensagem).
const scanned = [...jsFiles('lib'), ...jsFiles('functions')]
let keyValue = 0, badRef = 0
for (const p of scanned) {
  const src = file(p)
  if (/AIza[0-9A-Za-z_-]{20,}/.test(src)) { keyValue++; console.log(`FALHOU valor de chave do Google em ${p}`) }
  if (/GEMINI_API_KEY\s*=\s*['"`]/.test(src)) { keyValue++; console.log(`FALHOU GEMINI_API_KEY com valor em ${p}`) }
  for (const line of src.split('\n')) {
    if (!line.includes('GEMINI_API_KEY')) continue
    const trimmed = line.trim()
    if (trimmed.startsWith('//')) continue // comentário citando o nome do secret
    if (line.includes('env.GEMINI_API_KEY') || line.includes('env?.GEMINI_API_KEY') || line.includes('secret GEMINI_API_KEY')) continue
    badRef++; console.log(`FALHOU referência a GEMINI_API_KEY fora de env em ${p}: ${trimmed.slice(0, 90)}`)
  }
}
check('nenhuma chave do Google hard-coded em lib/ e functions/', keyValue === 0)
check('GEMINI_API_KEY só é lida de env (ou citada como nome do secret)', badRef === 0)
const envExample = file('.env.example')
check('.env.example tem GEMINI_API_KEY vazia (só o nome, sem valor)', /^GEMINI_API_KEY=$/m.test(envExample))

// 3. Teste funcional com fetch mockado: o fallback devolve o mesmo formato
// { model, data } do Workers AI, sem tocar na rede de verdade.
const realFetch = globalThis.fetch
let calls = []
const geminiOk = (dataObj) => ({
  ok: true, status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(dataObj) }] } }] }),
})
const geminiErr = (status) => ({ ok: false, status, json: async () => ({ error: { message: 'quota' } }) })
const prompt = 'Responda só JSON: {"ok":true}'
try {
  // 3a. Sem binding do Workers AI, só com a chave: usa o primeiro Gemini.
  calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return geminiOk({ ok: true }) }
  const r1 = await runJson({ GEMINI_API_KEY: 'test-key-123' }, prompt, { maxTokens: 500, perModelMs: 10000, totalMs: 30000 })
  check('sem Workers AI e com chave, o Gemini responde no mesmo formato', r1.model === 'gemini/gemini-3.8-flash' && r1.data?.ok === true, JSON.stringify(r1))
  check('a chave vai no header, nunca na URL', calls.length === 1 && !calls[0].url.includes('test-key-123') && calls[0].init?.headers?.['x-goog-api-key'] === 'test-key-123', calls[0]?.url || '')

  // 3b. 429 no primeiro modelo Gemini: tenta o segundo da lista.
  calls = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    return String(url).includes('gemini-3.8-flash') ? geminiErr(429) : geminiOk({ ok: true })
  }
  const r2 = await runJson({ GEMINI_API_KEY: 'test-key-123' }, prompt, { maxTokens: 500, perModelMs: 10000, totalMs: 30000 })
  check('429 no primeiro Gemini tenta o segundo modelo', r2.model === 'gemini/gemini-3.5-flash-lite' && r2.data?.ok === true && calls.length === 2, JSON.stringify(r2))

  // 3c. Workers AI presente mas com a cota esgotada (todos os modelos falham):
  // cai para o Gemini em vez de desistir.
  calls = []
  globalThis.fetch = async () => geminiOk({ ok: true })
  const failingAi = { run: async () => { throw new Error('quota exceeded') } }
  const r3 = await runJson({ AI: failingAi, GEMINI_API_KEY: 'test-key-123' }, prompt, { maxTokens: 500, perModelMs: 5000, totalMs: 30000 })
  check('cota do Workers AI esgotada cai para o Gemini', r3.model.startsWith('gemini/') && r3.data?.ok === true, JSON.stringify(r3))

  // 3d. Sem chave: o Google nunca é chamado e o erro é o de antes.
  calls = []
  globalThis.fetch = async () => geminiOk({ ok: true })
  let threw = null
  try { await runJson({}, prompt, { maxTokens: 500, perModelMs: 5000, totalMs: 30000 }) } catch (e) { threw = e }
  check('sem chave, o fetch do Google não é chamado', calls.length === 0, `${calls.length} chamada(s)`)
  check('sem chave, o erro é o de antes (binding ausente)', !!threw && /binding "AI" ausente/.test(String(threw.message)), String(threw?.message || 'não lançou'))
} finally {
  globalThis.fetch = realFetch
}

if (failures) { console.log(`\ncheck-ai-fallback: ${failures} falha(s).`); process.exit(1) }
console.log('\ncheck-ai-fallback: todas as verificações passaram.')
