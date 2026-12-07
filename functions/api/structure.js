// POST /api/structure — transforma o currículo base (texto) em campos para formulários
// de sites de vagas (Catho etc.). A IA só organiza: tudo é conferido contra o texto
// original e o que não aparece nele é descartado (nada inventado).
import { json, norm, clip, requireUser, runJson } from '../../lib/ai.js'

const NIVEIS = ['Graduação', 'Pós-graduação', 'MBA', 'Mestrado', 'Doutorado', 'Técnico', 'Ensino Médio']

function prompt(resume) {
  return `Organize o currículo abaixo em JSON, copiando os textos EXATAMENTE como estão (sem traduzir, resumir ou inventar).
- "resumo": o parágrafo de apresentação/resumo profissional, se houver.
- "experiencias": cada experiência profissional, da mais recente para a mais antiga: cargo, empresa, inicio e fim no formato MM/AAAA (fim vazio se for o emprego atual), atual (true/false), local (cidade e modalidade, se houver) e descricao (todo o texto daquela experiência que vem depois das datas, incluindo a linha de competências).
- "formacoes": cada formação: nivel (um de: ${NIVEIS.join(', ')}), curso, instituicao, inicio e fim (AAAA ou MM/AAAA), cursando (true/false).
- "idiomas": só se o currículo citar idiomas: idioma e nivel como escrito.
Meses em português: Jan=01 Fev=02 Mar=03 Abr=04 Mai=05 Jun=06 Jul=07 Ago=08 Set=09 Out=10 Nov=11 Dez=12.

CURRÍCULO:
"""${clip(resume, 12000)}"""

Responda só JSON: {"resumo":"","experiencias":[{"cargo":"","empresa":"","inicio":"MM/AAAA","fim":"MM/AAAA","atual":false,"local":"","descricao":""}],"formacoes":[{"nivel":"","curso":"","instituicao":"","inicio":"","fim":"","cursando":false}],"idiomas":[{"idioma":"","nivel":""}]}`
}

const has = (text, s) => !!s && norm(text).includes(norm(s))
const mmYYYY = (s) => { const m = String(s || '').match(/^(\d{1,2})\/(\d{4})$/); return m && +m[1] >= 1 && +m[1] <= 12 ? `${m[1].padStart(2, '0')}/${m[2]}` : '' }
const year = (s) => (String(s || '').match(/(19|20)\d{2}/) || [])[0] || ''

export function validate(resume, data) {
  const dropped = []
  const keepYear = (s) => { const y = year(s); return y && resume.includes(y) ? s : '' }
  const experiencias = (data?.experiencias || []).map((e) => ({
    cargo: clip(e?.cargo, 200).trim(), empresa: clip(e?.empresa, 100).trim(),
    inicio: mmYYYY(e?.inicio), fim: e?.atual ? '' : mmYYYY(e?.fim), atual: !!e?.atual,
    local: has(resume, e?.local) ? clip(e.local, 120) : '', descricao: clip(e?.descricao, 3000).trim(),
  })).filter((e) => {
    const ok = has(resume, e.empresa) && has(resume, e.cargo) && keepYear(e.inicio) && (e.atual || keepYear(e.fim))
    if (!ok) dropped.push(`experiência ${e.cargo} – ${e.empresa}`)
    return ok
  }).map((e) => {
    // A descrição só pode ter linhas que existem no currículo.
    const lines = e.descricao.split('\n').map((l) => l.trim()).filter((l) => l && has(resume, l.slice(0, 60)))
    return { ...e, descricao: lines.join('\n') }
  })
  const formacoes = (data?.formacoes || []).map((f) => ({
    nivel: NIVEIS.find((n) => norm(n) === norm(f?.nivel)) || '', curso: clip(f?.curso, 150).trim(), instituicao: clip(f?.instituicao, 150).trim(),
    inicio: keepYear(f?.inicio), fim: f?.cursando ? '' : keepYear(f?.fim), cursando: !!f?.cursando,
  })).filter((f) => {
    const ok = f.nivel && has(resume, f.instituicao) && has(resume, f.curso.replace(/^(bacharelado|licenciatura|tecnologia|tecnólogo)\s+(em|de)\s+/i, ''))
    if (!ok) dropped.push(`formação ${f.curso}`)
    return ok
  })
  const idiomas = (data?.idiomas || []).filter((i) => has(resume, i?.idioma)).map((i) => ({ idioma: clip(i.idioma, 40), nivel: clip(i.nivel, 40) }))
  const resumo = has(resume, String(data?.resumo || '').slice(0, 80)) ? clip(data.resumo, 1200).trim() : ''
  return { resumo, experiencias, formacoes, idiomas, dropped }
}

export async function onRequestPost({ request, env }) {
  if (!env.AI && !env.GEMINI_API_KEY) return json({ error: 'ia_nao_configurada' }, 503)
  if (!(await requireUser(request))) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const resume = String(body.resume || '')
  if (!resume.trim()) return json({ error: 'curriculo_vazio' }, 400)
  try {
    const { model, data } = await runJson(env, prompt(resume), { maxTokens: 3500 })
    return json({ model, ...validate(resume, data) })
  } catch (e) {
    return json({ error: 'ia_falhou', message: String(e?.message || e).slice(0, 200) }, 502)
  }
}
