// POST /api/market — análise de mercado a partir do currículo.
//   mode "roles": sugere 4–6 cargos (com termos de busca) que combinam com o currículo.
//   mode "fit":   dá a aderência (0–100) a cada cargo, usando títulos reais de vagas abertas.
// Números de mercado (vagas, salários, modalidade) NÃO vêm da IA: vêm das vagas coletadas.
import { json, clip, norm, requireUser, runJson, withTimeout } from '../../lib/ai.js'

// Chave sem gênero: "Engenheira de Software" e "Engenheiro(a) de Software" viram a mesma.
const key = (s) => norm(s).replace(/\binteligencia artificial\b/g, 'ia').replace(/\bai\b/g, 'ia').replace(/[^a-z0-9#+ ]/g, ' ').split(/\s+/).filter((w) => w && !['de', 'da', 'do', 'em', 'e', 'a', 'o'].includes(w)).map((w) => (w.length > 4 ? w.replace(/(as|os|a|o)$/, '') : w)).join(' ')
// Termos só com palavras genéricas pegam outras profissões ("Analista de Desenvolvimento").
const GENERIC = new Set(['analist', 'desenvolviment', 'especialist', 'consultor', 'assistente', 'coordenador', 'gerente', 'tecnic', 'auxiliar', 'supervisor', 'lider', 'sistem', 'projet', 'senior', 'pleno', 'junior', 'engineer', 'developer', 'analyst', 'specialist', 'engenheir', 'engenhari'])
// Lacuna que aparece no currículo não é lacuna (ex.: IA diz "Angular" e o currículo tem "AngularJS").
const VAGUE = new Set(['experiencia', 'conhecimento', 'conhecimentos', 'especificas', 'especifica', 'especificos', 'ferramentas', 'avancado', 'avancada', 'avancados', 'solida', 'dominio', 'pratica', 'vivencia', 'com', 'para', 'sobre', 'boas', 'praticas', 'nivel', 'grande', 'porte'])
export function realGaps(resume, gaps) {
  const text = norm(resume)
  return gaps.filter((g) => !norm(g).replace(/[^a-z0-9#+. ]/g, ' ').split(/\s+/).some((w) => w.length >= 4 && !VAGUE.has(w) && text.includes(w.length > 4 ? w.replace(/s$/, '') : w)))
}

export function cleanRoles(cargos) {
  const seen = new Set(), used = new Set(), out = []
  const core = (s) => key(s).split(' ').filter((w) => w && !GENERIC.has(w))
  const sameCore = (a, b) => { const x = core(a), y = core(b); return x.length > 0 && x.length === y.length && x.every((w) => y.some((v) => v.startsWith(w) || w.startsWith(v))) }
  for (const c of cargos) {
    const k = key(c.cargo)
    if (!k || seen.has(k) || out.some((o) => sameCore(o.cargo, c.cargo))) continue // "Especialista em Arquitetura de Software" = "Arquiteta de Software"
    seen.add(k)
    out.push(c)
  }
  const roleKeys = new Set(out.map((c) => key(c.cargo)))
  for (const c of out) {
    let termos = c.termos.map((t) => (key(t).split(' ').every((w) => GENERIC.has(w)) ? c.cargo : t))
      .filter((t) => !(roleKeys.has(key(t)) && key(t) !== key(c.cargo))) // termo de um cargo não pode ser outro cargo da lista
      .filter((t) => { // e precisa ter ao menos uma palavra específica em comum com o cargo
        const cw = key(c.cargo).split(' ').filter((w) => !GENERIC.has(w))
        return key(t) === key(c.cargo) || key(t).split(' ').some((w) => !GENERIC.has(w) && cw.some((x) => x.startsWith(w) || w.startsWith(x)))
      })
    if (!termos.length) termos = [c.cargo]
    c.termos = termos.filter((t) => { const k = key(t); if (used.has(k)) return false; used.add(k); return true })
    if (!c.termos.length) c.termos = [c.cargo]
  }
  return out
}

// Busca da Gupy no servidor (modo híbrido, 07/12/2026):
// O probe temporário (GET /api/probe-market, PR #14) provou que o Worker
// alcança a API pública da Gupy (HTTP 200, 5 vagas em ~300ms) e que a
// Catho bloqueia o datacenter (HTTP 403). Por isso SÓ a Gupy é buscada no
// servidor; a Catho continua só com a extensão.
// Host FIXO e termo validado: o cliente só manda o termo (jobName) — nunca
// host ou URL (sem SSRF). Limites prudentes: até 12 termos, até 2 páginas
// de 20 vagas por termo e modalidade (a extensão usa até 3 páginas de 100;
// o servidor usa menos para não sobrecarregar a API pública).
const GUPY_HOST = 'https://portal.gupy.io'
const GUPY_LIMIT = 20
const GUPY_PAGES = 2
const GUPY_FETCH_TIMEOUT_MS = 10000
const GUPY_MODES = { remoto: 'remote', hibrido: 'hybrid', presencial: 'on-site' }
const TERM_RE = /^[\p{L}\p{N} .,\-/#+()&]+$/u
export function validTerm(t) {
  const s = String(t || '').trim()
  return s.length >= 2 && s.length <= 80 && TERM_RE.test(s) ? s : null
}

function mapGupyJob(x) {
  return { name: x.name, company: x.careerPageName, city: x.city, state: x.state, workplace: x.workplaceType, date: x.publishedDate, url: x.jobUrl, type: x.type }
}

// Busca um termo na Gupy e devolve { term, gupy } no mesmo formato que a
// extensão devolve — o front reaproveita summarize/mergeRole sem mudanças.
export async function fetchGupyTerm(term, modeIds = []) {
  const seen = new Map()
  let more = false
  const list = modeIds.length ? modeIds : [null]
  try {
    for (const m of list) {
      const wp = m ? `&workplaceType=${GUPY_MODES[m]}` : ''
      for (let page = 0; page < GUPY_PAGES; page++) {
        const url = `${GUPY_HOST}/api/job-search/jobs?jobName=${encodeURIComponent(term)}&limit=${GUPY_LIMIT}&offset=${page * GUPY_LIMIT}${wp}`
        const res = await withTimeout(fetch(url, { headers: { accept: 'application/json', 'user-agent': 'MeRecruta/1.0 (+https://me-recruta.pages.dev/)' } }), GUPY_FETCH_TIMEOUT_MS)
        if (!res.ok) throw new Error(`Gupy HTTP ${res.status}`)
        const j = await res.json()
        const data = Array.isArray(j?.data) ? j.data : []
        for (const x of data) if (x?.jobUrl && !seen.has(x.jobUrl)) seen.set(x.jobUrl, x)
        if (data.length === GUPY_LIMIT && page + 1 === GUPY_PAGES) more = true
        if (data.length < GUPY_LIMIT) break
      }
    }
    return { term, gupy: { total: seen.size, more, jobs: [...seen.values()].map(mapGupyJob) } }
  } catch (e) {
    return { term, gupy: { error: String(e?.message || e).slice(0, 120) } }
  }
}

function rolesPrompt({ resume, focus, skills }) {
  return `Você é especialista em recrutamento no Brasil. Leia o currículo e indique de 4 a 6 cargos para os quais a pessoa tem MAIS aderência hoje, considerando cargos atuais (peso maior) e anteriores, e a vaga de foco atual se fizer sentido.
Para cada cargo, dê 1 a 2 termos de busca como aparecem nos TÍTULOS de vagas brasileiras, no masculino ou neutro (ex.: "Engenheiro de Software", "Product Owner").
Não repita cargos (nem no feminino/masculino) e não use outro cargo da lista como termo. Os termos devem ser específicos da área: evite termos genéricos que pegam outras profissões (ex.: use "Analista de Desenvolvimento de Sistemas", não "Analista de Desenvolvimento").
Não invente experiência. Motivo em até 20 palavras.

VAGA DE FOCO ATUAL: ${focus || '(nenhuma)'}
HABILIDADES CONFIRMADAS: ${skills.join(', ') || '(nenhuma)'}
CURRÍCULO:
"""${clip(resume, 9000)}"""

Responda só JSON: {"cargos":[{"cargo":"","termos":[""],"senioridade":"","motivo":""}]}`
}

function stretchPrompt({ resume, interests, skills, exclude }) {
  return `Você é especialista em carreira e recrutamento no Brasil. Além dos cargos em que a pessoa já se enquadra (${exclude.join(', ') || 'nenhum'}), indique de 2 a 4 cargos PARA AMPLIAR: cargos próximos ou em crescimento que o currículo sustenta parcialmente${interests ? `, priorizando estes interesses da pessoa: ${interests}` : ', como funções focadas em IA, Forward Deployed Engineer, arquitetura de soluções ou produto técnico'}.
Para cada um: 1 a 2 termos de busca como aparecem nos títulos de vagas brasileiras (masculino/neutro; pode ser em inglês se o mercado usa assim, ex.: "AI Engineer", "Forward Deployed Engineer");
"evidencias": 2 a 4 itens copiados do currículo que aproximam a pessoa do cargo (tecnologias, experiências);
"motivo" em até 20 palavras. Não invente experiência. Não repita os cargos já enquadrados.

HABILIDADES CONFIRMADAS: ${skills.join(', ') || '(nenhuma)'}
CURRÍCULO:
"""${clip(resume, 9000)}"""

Responda só JSON: {"cargos":[{"cargo":"","termos":[""],"senioridade":"","motivo":"","evidencias":[""]}]}`
}

// Evidência só vale se tiver alguma palavra específica que aparece no currículo.
function realEvidence(resume, list) {
  const text = norm(resume)
  return list.filter((e) => norm(e).replace(/[^a-z0-9#+. ]/g, ' ').split(/\s+/).some((w) => w.length >= 3 && !VAGUE.has(w) && text.includes(w.length > 4 ? w.replace(/s$/, '') : w)))
}

function fitPrompt({ resume, skills, roles }) {
  const lista = roles.map((r, i) => `${i + 1}. ${r.cargo} — exemplos de vagas abertas hoje: ${r.titulos.slice(0, 10).join('; ') || '(sem exemplos)'}`).join('\n')
  return `Você é especialista em recrutamento no Brasil. Para cada cargo abaixo, estime a ADERÊNCIA (0 a 100) desta pessoa, comparando o currículo com o que esse tipo de vaga costuma exigir e com os títulos reais das vagas abertas.
Considere senioridade, tempo de experiência no cargo, competências técnicas e de gestão. Seja realista: 85+ só quando o currículo cobre quase tudo.
Liste até 4 competências que costumam ser pedidas e NÃO aparecem no currículo ("lacunas"), e até 4 pontos fortes do currículo para o cargo.

HABILIDADES CONFIRMADAS: ${skills.join(', ') || '(nenhuma)'}
CURRÍCULO:
"""${clip(resume, 9000)}"""

CARGOS:
${lista}

Responda só JSON: {"cargos":[{"cargo":"","aderencia":0,"motivo":"","fortes":[""],"lacunas":[""]}]}`
}

export async function onRequestPost({ request, env }) {
  if (!(await requireUser(request))) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }

  // Modo "gupy": busca da Gupy no servidor — não precisa de IA, então fica
  // antes do portão da IA (o modo "roles"/"fit" continua exigindo IA).
  if (body.mode === 'gupy') {
    const terms = [...new Set((Array.isArray(body.terms) ? body.terms : []).map(validTerm).filter(Boolean))].slice(0, 12)
    if (!terms.length) return json({ error: 'sem_termos', message: 'Nenhum termo de busca válido para consultar a Gupy.' }, 400)
    const modes = (Array.isArray(body.modes) ? body.modes : []).map(String).filter((m) => GUPY_MODES[m])
    const results = await Promise.all(terms.map((t) => fetchGupyTerm(t, modes)))
    return json({ source: 'gupy-servidor', results })
  }

  if (!env.AI && !env.GEMINI_API_KEY) return json({ error: 'ia_nao_configurada' }, 503)
  const resume = String(body.resume || '')
  if (!resume.trim()) return json({ error: 'curriculo_vazio' }, 400)
  const skills = (Array.isArray(body.skills) ? body.skills : []).map(String).slice(0, 150)

  try {
    if (body.mode === 'roles') {
      const mapRole = (c, tipo) => ({
        cargo: clip(c?.cargo, 80).trim(), tipo,
        termos: (Array.isArray(c?.termos) ? c.termos : []).map((t) => clip(t, 60).trim()).filter(Boolean).slice(0, 2),
        senioridade: clip(c?.senioridade, 40),
        motivo: clip(c?.motivo, 200),
        evidencias: realEvidence(resume, (Array.isArray(c?.evidencias) ? c.evidencias : []).map((e) => clip(e, 80))).slice(0, 4),
      })
      const focus = clip(body.focus, 120)
      const [main, extra] = await Promise.allSettled([
        runJson(env, rolesPrompt({ resume, focus, skills }), { maxTokens: 1500 }),
        body.stretch === false ? Promise.resolve(null) : runJson(env, stretchPrompt({ resume, interests: clip(body.interests, 200), skills, exclude: focus ? [focus] : [] }), { maxTokens: 1200 }),
      ])
      if (main.status !== 'fulfilled') throw main.reason
      const model = main.value.model
      const fit = cleanRoles((main.value.data?.cargos || []).map((c) => mapRole(c, 'enquadrado')).filter((c) => c.cargo)).slice(0, 5)
      const stretch = extra.status === 'fulfilled' && extra.value
        ? (extra.value.data?.cargos || []).map((c) => mapRole(c, 'ampliar')).filter((c) => c.cargo && c.evidencias.length >= 2) : []
      return json({ model, cargos: cleanRoles([...fit, ...stretch]).slice(0, 9) })
    }
    if (body.mode === 'fit') {
      const roles = (Array.isArray(body.roles) ? body.roles : []).slice(0, 8).map((r) => ({
        cargo: clip(r?.cargo, 80), titulos: (Array.isArray(r?.titulos) ? r.titulos : []).map((t) => clip(t, 100)),
      })).filter((r) => r.cargo)
      if (!roles.length) return json({ error: 'sem_cargos' }, 400)
      // Lotes de 2 cargos em paralelo: um pedido só com 5–6 cargos passa do tempo limite.
      const chunks = []
      for (let i = 0; i < roles.length; i += 2) chunks.push(roles.slice(i, i + 2))
      const outs = await Promise.allSettled(chunks.map((ch) => runJson(env, fitPrompt({ resume, skills, roles: ch }), { maxTokens: 1200 })))
      if (!outs.some((o) => o.status === 'fulfilled')) throw outs[0].reason
      const model = outs.find((o) => o.status === 'fulfilled').value.model
      const byName = new Map()
      outs.forEach((o, ci) => {
        if (o.status !== 'fulfilled') return
        const list = o.value.data?.cargos || []
        chunks[ci].forEach((r, j) => byName.set(r.cargo.toLowerCase().trim(), list.find((c) => String(c?.cargo || '').toLowerCase().trim() === r.cargo.toLowerCase().trim()) || list[j] || {}))
      })
      const cargos = roles.map((r) => {
        const c = byName.get(r.cargo.toLowerCase().trim()) || {}
        return {
          cargo: r.cargo,
          aderencia: c.aderencia == null || isNaN(Number(c.aderencia)) ? null : Math.max(0, Math.min(100, Math.round(Number(c.aderencia)))),
          motivo: clip(c.motivo, 220),
          fortes: (c.fortes || []).map((x) => clip(x, 90)).slice(0, 4),
          lacunas: realGaps(resume, (c.lacunas || []).map((x) => clip(x, 90))).slice(0, 4),
        }
      })
      return json({ model, cargos })
    }
    return json({ error: 'modo_invalido' }, 400)
  } catch (e) {
    return json({ error: 'ia_falhou', message: String(e?.message || e).slice(0, 200) }, 502)
  }
}
