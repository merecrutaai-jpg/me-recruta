// Organização do currículo com a IA da plataforma (12/2026).
//
// O problema: o currículo gerado em "Gerar perfis" saía com erros de
// digitação e mal formatado. O tailor (src/tailor.js) é puro e não reescreve
// nada — os erros vêm do texto do currículo base e da renderização. Este
// módulo é o "auxiliar de IA" que organiza o documento: depois do tailor,
// a IA (a mesma do kit — runJson em lib/ai.js, Workers AI primeiro, Gemini
// como reserva) corrige digitação e pontuação, normaliza espaçamentos,
// estrutura em seções claras e condensa o texto para caber em UMA página A4.
//
// Regra de ouro, igual à do resto do kit: NUNCA inventar dados. A IA só
// trabalha com os fatos do texto original — sem novas competências,
// experiências, empresas, datas, formações ou idiomas. O retorno é
// validado (sanitizeOrganizedDoc) e qualquer saída inválida cai para o
// texto do tailor, sem travar o kit.
import { runJson, cleanText } from './ai.js'

// Versão do passo de organização. Entra no cálculo do content_hash
// (lib/kit.js): mudar aqui invalida o cache e regenera os kits antigos
// já organizados, em vez de servir o PDF antigo do cache.
export const ORGANIZE_VERSION = 1

const KINDS = new Set(['skills', 'exp', 'edu', 'courses', 'lang'])

function docToText(doc) {
  const out = []
  const header = (doc?.header || []).filter(Boolean)
  if (header.length) out.push(header.join(' | '))
  if (doc?.summaryText) out.push(doc.summaryText)
  if (doc?.highlights?.length) out.push(`Destaques: ${doc.highlights.join(', ')}.`)
  for (const s of doc?.sections || []) {
    out.push(`\n[${s.title || 'Seção'}]`)
    if (s.kind === 'skills') out.push((s.items || []).join(', '))
    else if (s.kind === 'exp') {
      for (const e of s.entries || []) {
        out.push(`${e.title || ''}${e.dates ? ` (${e.dates})` : ''}`)
        for (const d of e.desc || []) out.push(`- ${d}`)
        if (e.skills?.length) out.push(`Competências: ${e.skills.join(', ')}.`)
      }
    } else out.push(...(s.lines || []))
  }
  return out.join('\n')
}

export function organizePrompt(doc, jobTitle = '') {
  return `Você organiza um currículo para uma candidatura. Receba o CURRÍCULO ADAPTADO abaixo (só fatos da pessoa, já adaptado para a vaga) e devolva uma versão LIMPA, CORRIGIDA e CONDENSADA, pronta para caber em UMA página A4.

O QUE FAZER:
- Corrigir erros de digitação, ortografia e pontuação (ex.: palavras trocadas, letras faltando, vírgulas e pontos fora do lugar).
- Normalizar espaçamentos e quebras de linha (juntar linhas quebradas no meio da frase).
- Estruturar em seções claras, só as que já existem no original: Resumo, Experiência, Habilidades, Formação, Cursos e Idiomas.
- Condensar para UMA página: encurtar descrições longas, juntar frases repetidas e manter só o essencial para a vaga${jobTitle ? ` (${jobTitle})` : ''}. Um currículo de uma página tem no máximo ~60 linhas.

O QUE NUNCA FAZER:
- NUNCA inventar dados: não criar competências, experiências, empresas, datas, formações, idiomas ou números que não estejam no texto original.
- Não mudar nomes, empresas, datas, cargos ou números que já estão no texto.
- Não mudar o nome nem os contatos do cabeçalho.
- Não adicionar seção que não existe no original.

CURRÍCULO ADAPTADO:
"""${docToText(doc).slice(0, 6000)}"""

Responda só JSON, no mesmo formato do documento de entrada:
{"header":["nome","contato"],"summaryText":"","highlights":[],"sections":[{"title":"","kind":"skills|exp|edu|courses|lang","items":[],"entries":[{"title":"","dates":"","desc":[],"skills":[]}],"lines":[]}]}`
}

const str = (v, n = 300) => cleanText(v).slice(0, n)
const strList = (v, max = 40, n = 300) => (Array.isArray(v) ? v : []).map((x) => str(x, n)).filter(Boolean).slice(0, max)

// Valida a saída da IA. Qualquer formato inválido (ou documento vazio)
// devolve o documento original (fallback) — o kit nunca usa um currículo
// que a IA estragou. Nunca lança exceção.
export function sanitizeOrganizedDoc(raw, fallback) {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback
    const header = strList(raw.header, 2, 200)
    if (!header[0]) return fallback
    const doc = { header, summaryText: str(raw.summaryText, 1200), highlights: strList(raw.highlights, 10, 200), sections: [] }
    for (const s of Array.isArray(raw.sections) ? raw.sections : []) {
      if (!s || typeof s !== 'object' || !KINDS.has(s.kind) || !str(s.title, 120)) continue
      const section = { title: str(s.title, 120), kind: s.kind }
      if (s.kind === 'skills') section.items = strList(s.items, 40, 200)
      else if (s.kind === 'exp') {
        section.entries = (Array.isArray(s.entries) ? s.entries : []).filter((e) => e && typeof e === 'object' && str(e.title, 200)).slice(0, 12).map((e) => ({
          title: str(e.title, 200), dates: str(e.dates, 120), desc: strList(e.desc, 12, 300), skills: strList(e.skills, 30, 200),
        }))
      } else section.lines = strList(s.lines, 40, 300)
      const hasContent = (section.items?.length || section.entries?.length || section.lines?.length) > 0
      if (hasContent) doc.sections.push(section)
    }
    if (!doc.sections.length && !doc.summaryText) return fallback
    if (!doc.highlights.length && fallback?.highlights?.length) doc.highlights = fallback.highlights
    return doc
  } catch { return fallback }
}

// Organiza o documento com a IA. Sem IA configurada ou com qualquer falha,
// devolve o documento do tailor como está, com organized:false e um aviso —
// o kit nunca trava por causa da organização. Nunca lança exceção.
export async function organizeDoc(env, doc, jobTitle = '') {
  const noAi = !(env?.AI || env?.GEMINI_API_KEY)
  if (noAi) return { doc, organized: false, warning: 'A IA não está configurada — o currículo sai sem a organização (correção de digitação e condensação para uma página).' }
  try {
    const { data } = await runJson(env, organizePrompt(doc, jobTitle), { maxTokens: 2500 })
    const organized = sanitizeOrganizedDoc(data, doc)
    if (organized === doc) return { doc, organized: false, warning: 'A IA devolveu um documento inválido — o currículo sai com o texto original, sem a organização.' }
    return { doc: organized, organized: true, warning: null }
  } catch (e) {
    return { doc, organized: false, warning: `Não consegui organizar o currículo com a IA (${String(e?.message || e).slice(0, 120)}). O PDF usa o texto do currículo como está.` }
  }
}
