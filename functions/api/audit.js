// POST /api/audit — analisa se o perfil de uma plataforma está coerente com o currículo base
// e bem posicionado para o cargo-alvo. Checagens fixas primeiro (sem IA), depois a IA da Cloudflare
// aponta o resto. Toda sugestão é validada: não pode trazer número, ferramenta ou nome que não
// esteja no currículo/LinkedIn; se trouxer, vira item "confirme antes" (regra do projeto).
import { json, norm, clip, requireUser, runJson } from '../../lib/ai.js'
import { evidenceOk, unsupported } from './answers.js'

const NAMES = { linkedin: 'LinkedIn', catho: 'Catho', gupy: 'Gupy', indeed: 'Indeed', solides: 'Sólides' }
// Linguagem de urgência/disponibilidade que a pessoa não quer em nenhum perfil.
export const URGENCY = /(dispon[ií]vel (para|imediat)[^\n.)]{0,40}|disponibilidade imediata|open ?to ?work|#opentowork|aberta? a (novas )?oportunidades|em busca de (uma )?(nova )?(oportunidade|recoloca[cç][aã]o)|procurando (emprego|oportunidade)|urgente)/i
const WEIGHT = { alta: 15, media: 8, baixa: 3 }
const bare = (s) => norm(s).replace(/[^a-z0-9#+]+/g, ' ').replace(/\s+/g, ' ').trim()
const STOP = new Set(['sa', 's', 'a', 'ltda', 'me', 'agencia', 'digital', 'grupo', 'de', 'do', 'da', 'tecnologia', 'brasil', 'the', 'inc'])
// Empresa aparece no perfil? Compara pela palavra mais distintiva do nome.
export function mentions(text, company) {
  const t = ` ${bare(text)} `
  const words = bare(company).split(' ').filter((w) => w.length >= 3 && !STOP.has(w))
  return !words.length || words.some((w) => t.includes(` ${w} `))
}

export function fixedChecks({ platform, profile, structure, prefs }) {
  const items = []
  const m = profile.match(URGENCY)
  if (m) items.push({ campo: 'Linguagem de disponibilidade', tipo: 'remover', prioridade: 'alta', atual: m[0].trim(), sugerido: '', motivo: 'Você pediu para não usar linguagem de urgência ou disponibilidade imediata em nenhum perfil.', fonte: 'regra' })
  const cur = profile.match(/sal[aá]rio[^\n]{0,40}\n?[^\n]{0,10}(€|US\$|USD|EUR)\s?[\d.,]+[^\n]*/i)
  if (cur) items.push({ campo: 'Pretensão salarial', tipo: 'incoerente', prioridade: 'alta', atual: cur[0].replace(/\s+/g, ' ').trim(), sugerido: '', motivo: 'O salário está em moeda estrangeira; para vagas no Brasil o valor deve estar em reais (R$). Informe o valor que você quer — o Me Recruta não inventa pretensão.', fonte: 'regra' })
  const exps = structure?.experiencias || []
  exps.forEach((e, i) => {
    if (!e?.empresa || mentions(profile, e.empresa)) return
    items.push({ campo: 'Experiência', tipo: 'faltando', prioridade: e.atual || i === 0 ? 'alta' : 'media', atual: '', sugerido: `${e.cargo} – ${e.empresa}${e.inicio ? ` (${e.inicio} – ${e.atual ? 'atual' : e.fim || ''})` : ''}`, motivo: e.atual ? 'Seu emprego atual não aparece neste perfil.' : 'Experiência do currículo base que não aparece neste perfil.', fonte: 'currículo base' })
  })
  for (const f of structure?.formacoes || []) {
    if (!f?.instituicao || mentions(profile, f.instituicao) || mentions(profile, f.curso || '')) continue
    items.push({ campo: 'Formação', tipo: 'faltando', prioridade: 'media', atual: '', sugerido: `${f.curso} – ${f.instituicao}`, motivo: 'Formação do currículo base que não aparece neste perfil.', fonte: 'currículo base' })
  }
  // Idiomas no perfil que o currículo base não cita: confirmar ou remover (nunca presumir).
  const resumeText = bare(prefs?._resume || '')
  for (const lang of ['Inglês', 'Espanhol', 'Francês', 'Alemão', 'Italiano', 'Mandarim', 'Japonês', 'Coreano', 'Russo', 'Árabe']) {
    if (resumeText && new RegExp(`\\b${lang}\\b`, 'i').test(profile) && !resumeText.includes(bare(lang)))
      items.push({ campo: 'Idiomas', tipo: 'incoerente', prioridade: 'media', atual: lang, sugerido: '', motivo: `${lang} aparece neste perfil, mas não no seu currículo base. Se você fala, inclua no currículo; senão, remova daqui.`, fonte: 'regra' })
  }
  const role = String(prefs?.roles || '').split(/[,;\n]/)[0].trim()
  if (role && !bare(profile.slice(0, 1500)).includes(bare(role)))
    items.push({ campo: platform === 'catho' ? 'Objetivo profissional' : platform === 'linkedin' ? 'Título (headline)' : 'Título / cargo de interesse', tipo: 'posicionamento', prioridade: 'media', atual: '', sugerido: role, motivo: `O cargo que você busca (“${role}”) não aparece no topo do perfil; recrutadores e buscas olham primeiro para ele.`, fonte: 'configurações' })
  const city = String(prefs?.city || '').split(/[-,]/)[0].trim()
  if (city && city.length > 2 && !bare(profile).includes(bare(city)))
    items.push({ campo: 'Localização', tipo: 'incoerente', prioridade: 'baixa', atual: '', sugerido: prefs.city, motivo: 'A cidade das suas Configurações não aparece no perfil.', fonte: 'configurações' })
  return items
}

function prompt({ platform, profile, resume, linkedin, prefs }) {
  return `Você revisa o perfil de uma pessoa na plataforma de empregos ${NAMES[platform] || platform}. Compare o PERFIL com o CURRÍCULO BASE (a fonte da verdade) e aponte até 8 problemas: informações divergentes (datas, cargos, empresas, cidade, formação), informações erradas ou desatualizadas, e pontos de posicionamento fraco para o cargo-alvo (título, resumo, palavras-chave QUE JÁ ESTÃO NO CURRÍCULO).
Regras:
- Nunca sugira habilidade, ferramenta, certificação, número ou experiência que não esteja no CURRÍCULO BASE ou no LINKEDIN.
- Nunca sugira "aberto a oportunidades", "disponibilidade imediata" ou qualquer linguagem de urgência.
- "sugerido" deve ser o texto pronto para colar na plataforma (curto; resumo até 600 caracteres).
- "evidencia" = trecho copiado do CURRÍCULO BASE que sustenta a correção.
- "tipo": "incoerente" | "desatualizado" | "faltando" | "posicionamento" | "remover". "prioridade": "alta" | "media" | "baixa".
- Não repita problema já listado em JÁ APONTADOS.

CARGO-ALVO: ${clip(prefs?.roles, 200) || '(não informado)'}
CIDADE: ${clip(prefs?.city, 80) || '(não informada)'} · MODALIDADES: ${(prefs?.workModes || []).join(', ') || '(qualquer)'}
JÁ APONTADOS: ${clip(prefs?._already, 600) || '(nenhum)'}

CURRÍCULO BASE:
"""${clip(resume, 7000)}"""
${linkedin ? `LINKEDIN:\n"""${clip(linkedin, 3000)}"""\n` : ''}
PERFIL NA ${(NAMES[platform] || platform).toUpperCase()}:
"""${clip(profile, 7000)}"""

Responda só JSON: {"resumo":"uma frase sobre o estado do perfil","itens":[{"campo":"","tipo":"","prioridade":"","atual":"","sugerido":"","motivo":"","evidencia":""}]}`
}

export function validateAi(data, { profile, resume, linkedin, prefs, fixed }) {
  const sources = `${resume}\n${linkedin || ''}\n${prefs?.roles || ''}\n${prefs?.city || ''}`
  const seen = new Set(fixed.map((f) => bare(`${f.campo} ${f.sugerido}`)))
  const out = []
  for (const r of Array.isArray(data?.itens) ? data.itens.slice(0, 10) : []) {
    const it = {
      campo: clip(r?.campo, 80).trim(), tipo: ['incoerente', 'desatualizado', 'faltando', 'posicionamento', 'remover'].includes(r?.tipo) ? r.tipo : 'incoerente',
      prioridade: WEIGHT[r?.prioridade] ? r.prioridade : 'media', atual: clip(r?.atual, 600).trim(), sugerido: clip(r?.sugerido, 900).trim(),
      motivo: clip(r?.motivo, 300).trim(), evidencia: clip(r?.evidencia, 400).trim(), fonte: 'IA',
    }
    if (!it.campo || !it.motivo) continue
    if (it.sugerido && URGENCY.test(it.sugerido)) continue // regra da pessoa
    // "atual" precisa existir no perfil (senão a IA está inventando o problema)
    if (it.atual && !evidenceOk(it.atual, profile) && !bare(profile).includes(bare(it.atual))) continue
    if (it.tipo !== 'remover' && it.sugerido && !(evidenceOk(it.evidencia, resume) || evidenceOk(it.evidencia, linkedin || ''))) continue
    const extra = it.sugerido ? unsupported(it.sugerido, sources) : []
    if (extra.length) it.confirmar = extra.slice(0, 8)
    const k = bare(`${it.campo} ${it.sugerido}`)
    if (seen.has(k)) continue
    seen.add(k); out.push(it)
  }
  return out
}

export const scoreOf = (items) => Math.max(0, 100 - items.reduce((s, i) => s + (WEIGHT[i.prioridade] || 5), 0))

export async function onRequestPost({ request, env }) {
  if (!(await requireUser(request))) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const platform = String(body.platform || '')
  const profile = clip(body.profile, 18000), resume = clip(body.resume, 12000), linkedin = clip(body.linkedin, 6000)
  const prefs = body.prefs || {}
  if (!NAMES[platform]) return json({ error: 'plataforma_invalida' }, 400)
  if (!profile.trim()) return json({ error: 'perfil_vazio' }, 400)
  if (!resume.trim()) return json({ error: 'curriculo_vazio' }, 400)
  const fixed = fixedChecks({ platform, profile, structure: body.structure, prefs: { ...prefs, _resume: resume } })
  let ai = [], resumo = '', model = '', aiError = ''
  if (env.AI || env.GEMINI_API_KEY) {
    try {
      const r = await runJson(env, prompt({ platform, profile, resume, linkedin: platform === 'linkedin' ? '' : linkedin, prefs: { ...prefs, _already: fixed.map((f) => `${f.campo}: ${f.sugerido || f.atual}`).join('; ') } }), { maxTokens: 2200 })
      model = r.model; resumo = clip(r.data?.resumo, 300)
      ai = validateAi(r.data, { profile, resume, linkedin, prefs, fixed })
    } catch (e) { aiError = String(e?.message || e).slice(0, 200) }
  } else aiError = 'ia_nao_configurada'
  const items = [...fixed, ...ai].map((it, i) => ({ id: `${platform}-${i}-${bare(it.campo).slice(0, 20)}`, ...it }))
  return json({ platform, score: scoreOf(items), resumo, model, aiError, items })
}
