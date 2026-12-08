// Kit da vaga — lógica pura e compartilhada (Fase 1, plano §§ 4–5).
// Sem React, sem DOM, sem rede: testável em Node (scripts/check-fase1.mjs).
// A fila em si continua em src/queue.js (Fase 2) — aqui ficam só o que é
// do kit: plataforma, hash de cache, aderência e checklist.
import { normalizeUrl, dedupeKey } from '../src/queue.js'
import { parseBase, skillInJob } from '../src/tailor.js'
import { cleanText } from './ai.js'
import { ORGANIZE_VERSION } from './organize.js'

export { normalizeUrl, dedupeKey }

// Plataforma pela URL (mesma regra do queueItem em src/ApplyQueue.jsx).
export function detectPlatform(url) {
  const u = normalizeUrl(url || '')
  if (/catho\.com\.br/.test(u)) return 'catho'
  if (/gupy\.io/.test(u)) return 'gupy'
  if (/linkedin\.com/.test(u)) return 'linkedin'
  if (/indeed\.com/.test(u)) return 'indeed'
  if (/solides/.test(u)) return 'solides'
  if (/glassdoor\.com/.test(u)) return 'glassdoor'
  return 'outra'
}

// Hash de cache do kit (plano §5): vaga + versão/texto do currículo.
// Mesmo hash → não regenera nem paga IA duas vezes. A versão do passo de
// organização (lib/organize.js) entra no hash: mudar a organização invalida
// o cache e regenera os kits antigos já organizados.
export async function contentHash(job, resume) {
  const input = [
    `organize:${ORGANIZE_VERSION}`,
    normalizeUrl(job?.url || job?.source_url_normalized || ''),
    cleanText(job?.title || ''),
    cleanText(job?.company || ''),
    cleanText(job?.description || '').slice(0, 8000),
    String(job?.resume_version || '1'),
    cleanText(resume || '').slice(0, 12000),
  ].join('\n---\n')
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// Aderência determinística (0–100) entre a vaga e o currículo base, sem IA:
// fração das competências do currículo que a vaga cita. Heurística explícita
// (não é nota de triagem da plataforma): devolve null sem descrição ou sem
// competências no currículo — nunca inventa um número.
export function matchScore(jobText, resume) {
  const doc = parseBase(resume || '')
  const skills = []
  for (const s of doc.sections || []) {
    if (s.kind === 'skills') skills.push(...(s.items || []))
    if (s.kind === 'exp') for (const e of s.entries || []) skills.push(...(e.skills || []))
  }
  const seen = new Set()
  const unique = []
  for (const s of skills.map((x) => String(x).trim()).filter(Boolean)) {
    // "AWS (ECS, …)" e "AWS" (da experiência) são a mesma competência.
    const base = s.replace(/\s*\(.*?\)\s*/g, '').trim().toLowerCase()
    if (seen.has(base)) continue
    seen.add(base); unique.push(s)
  }
  const text = cleanText(jobText || '')
  if (!text || text.length < 50 || !unique.length) return { score: null, matched: [], total: unique.length }
  const matched = unique.filter((s) => skillInJob(s, text))
  return { score: Math.round((matched.length / unique.length) * 100), matched, total: unique.length }
}

// Checklist do kit: o que a vaga pede (previsto pela IA em prepare) e o que
// o currículo cobre — "o que falta" nunca é inventado: sem previsão da IA,
// missing fica vazio e o kit diz isso.
export function buildChecklist({ required = [], resume = '', jobText = '' } = {}) {
  const have = [], missing = []
  for (const r of required.map((x) => String(x || '').trim()).filter(Boolean)) {
    const covered = skillInJob(r, resume) || cleanText(resume).toLowerCase().includes(cleanText(r).toLowerCase())
    const mentioned = cleanText(jobText).toLowerCase().includes(cleanText(r).toLowerCase())
    if (covered) have.push(r)
    else if (mentioned) missing.push(r)
  }
  return { required, have, missing }
}

// Extrai metadados públicos de uma página de vaga (só HTML público, sem
// login e sem cookies). Devolve { title, company, description, needsText }:
// needsText=true quando a página é um muro de login ou veio vazia — aí o
// usuário cola o texto da vaga (caminho raw_text do import).
export function extractJobMeta(html, url) {
  const raw = String(html || '')
  const meta = (name) => {
    const m = raw.match(new RegExp(`<meta[^>]+(?:property|name)=["'](?:og:${name}|${name})["'][^>]+content=["']([^"']+)["']`, 'i'))
      || raw.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:${name}|${name})["']`, 'i'))
    return m ? cleanText(m[1]) : ''
  }
  const titleTag = (raw.match(/<title[^>]*>([^<]+)<\/title>/i) || [])[1] || ''
  const text = cleanText(raw.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))
  const title = meta('title') || cleanText(titleTag).split('|')[0].split(' - ')[0] || ''
  const company = meta('site_name') || ''
  const description = cleanText(meta('description') || text).slice(0, 8000)
  const loginWall = /faça login|entre com sua conta|sign in to continue|log in to view/i.test(text) && description.length < 200
  return { title, company, description, needsText: !description || loginWall, platform: detectPlatform(url) }
}

// Texto colado: título na 1ª linha, empresa na linha "Empresa: X" (ou 2ª
// linha) e o resto como descrição. A URL normalizada vira um identificador
// estável do texto, para a mesma colagem não duplicar.
export async function parseRawJobText(rawText) {
  const lines = String(rawText || '').split('\n').map((l) => l.trim()).filter(Boolean)
  const title = lines[0] || ''
  const companyLine = lines.find((l) => /^empresa\s*:/i.test(l))
  const company = companyLine ? companyLine.replace(/^empresa\s*:/i, '').trim() : (lines[1] || '')
  const description = lines.join('\n').slice(0, 8000)
  const hash = await contentHash({ url: '', title, company, description }, '')
  return { title, company, description, source_url_normalized: `texto:${hash.slice(0, 32)}`, platform: 'outra', needsText: false }
}
