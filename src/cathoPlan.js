// Compara o currículo base (estruturado) com o currículo da Catho e monta os passos
// que a extensão executa nos formulários do site.
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9#+ ]/g, ' ').replace(/\s+/g, ' ').trim()
// A Catho troca o cargo pelo do catálogo dela, no masculino ("Engenheira" → "Engenheiro").
const stem = (s) => norm(s).split(' ').map((w) => w.replace(/[ao]s?$/, '')).join(' ')
export const sameTitle = (a, b) => !!a && !!b && (stem(a) === stem(b) || stem(a).startsWith(stem(b)) || stem(b).startsWith(stem(a)))
const sameCompany = (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x.includes(y) || y.includes(x)) }

const LEVEL_LABEL = { Graduação: 'Graduação', 'Pós-graduação': 'Pós-graduação', MBA: 'MBA', Mestrado: 'Mestrado', Doutorado: 'Doutorado', Técnico: 'Técnico', 'Ensino Médio': 'Ensino Médio' }
const ym = (s, end) => { // "2017" → "2017-01"; "03/2019" → "2019-03"
  const m = String(s || '').match(/^(?:(\d{2})\/)?(\d{4})$/)
  return m ? `${m[2]}-${m[1] || (end ? '12' : '01')}` : ''
}

function experienceText(e) {
  const head = [`Cargo: ${e.cargo}`, e.local].filter(Boolean).join(' · ')
  return [head, e.descricao].filter(Boolean).join('\n\n').slice(0, 3000)
}

export function summaryText(s, skills) {
  const parts = [s.resumo]
  const f = s.formacoes[0]
  if (f) parts.push(`${f.nivel === 'Graduação' && !/^bacharel|^licenci|^tecn/i.test(f.curso) ? 'Graduação em ' : ''}${f.curso} (${f.instituicao}${f.inicio ? `, ${f.inicio.slice(-4)}–${f.cursando ? 'cursando' : f.fim.slice(-4)}` : ''}).`)
  if (skills?.length) parts.push(`Competências: ${skills.join(', ')}.`)
  let out = parts.filter(Boolean).join('\n\n')
  while (out.length > 1200 && skills?.length) { skills = skills.slice(0, -1); out = [s.resumo, parts[1], `Competências: ${skills.join(', ')}.`].filter(Boolean).join('\n\n') }
  return out.slice(0, 1200)
}

// structured: saída do /api/structure; catho: leitura da extensão; opts: { goal, removeExtra, skills }
export function buildCathoPlan(structured, catho, opts = {}) {
  const base = `https://www.catho.com.br/curriculo/${catho.id}`
  const steps = [], keep = [], ok = []

  if (opts.goal) {
    if (sameTitle(opts.goal, catho.goal)) ok.push(`Objetivo: ${catho.goal}`)
    else steps.push({ label: `Objetivo: “${catho.goal || '—'}” → “${opts.goal}”`, url: `${base}/objetivo-profissional`, msg: { type: 'catho:goal', data: { goal: opts.goal } } })
  }

  for (const e of structured.experiencias) {
    const found = catho.experiences.find((c) => sameCompany(c.company, e.empresa))
    if (found) ok.push(`Experiência: ${e.empresa}`)
    else steps.push({ label: `Adicionar experiência: ${e.cargo} – ${e.empresa}`, url: `${base}/experiencia-profissional`,
      msg: { type: 'catho:exp', data: { role: e.cargo, company: e.empresa, current: e.atual, start: e.inicio, end: e.fim, description: experienceText(e) } } })
  }
  for (const c of catho.experiences) {
    if (structured.experiencias.some((e) => sameCompany(c.company, e.empresa))) continue
    if (opts.removeExtra) steps.push({ label: `Remover experiência que não está no currículo: ${c.role} – ${c.company}`, url: c.editUrl, msg: { type: 'catho:delete', data: { expect: c.company } } })
    else keep.push(`Experiência só na Catho: ${c.role} – ${c.company}`)
  }

  for (const f of structured.formacoes) {
    const found = catho.educations.find((c) => sameCompany(c.school, f.instituicao) || sameCompany(c.course, f.curso))
    if (found) { ok.push(`Formação: ${f.curso}`); continue }
    const values = [['^N[íi]vel', LEVEL_LABEL[f.nivel]], ['Nome do curso', f.curso], ['Nome da institui', f.instituicao], ['Estou cursando', f.cursando], ['in[íi]cio', ym(f.inicio)]]
    if (!f.cursando) values.push(['conclus', ym(f.fim, true)])
    steps.push({ label: `Adicionar formação: ${f.curso} – ${f.instituicao}`, url: `${base}/formacao`, msg: { type: 'catho:form', data: { values } } })
  }
  for (const c of catho.educations) {
    if (structured.formacoes.some((f) => sameCompany(c.school, f.instituicao) || sameCompany(c.course, f.curso))) continue
    if (opts.removeExtra) steps.push({ label: `Remover formação que não está no currículo: ${c.course}`, url: c.editUrl, msg: { type: 'catho:delete', data: { expect: c.course } } })
    else keep.push(`Formação só na Catho: ${c.course} – ${c.school}`)
  }

  if (structured.resumo) {
    const want = summaryText(structured, opts.skills)
    if (norm(catho.summary).includes(norm(structured.resumo).slice(0, 80))) ok.push('Resumo das qualificações')
    else steps.push({ label: 'Reescrever o resumo das qualificações com o currículo base', url: `${base}/resumo-qualificacoes`, msg: { type: 'catho:form', data: { values: [['Descri', want]] } } })
  }

  return { steps, keep, ok, dropped: structured.dropped || [] }
}
