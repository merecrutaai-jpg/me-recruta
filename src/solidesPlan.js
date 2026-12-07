// Plano de atualização do currículo na Sólides a partir do currículo base (estruturado).
// Só copia o que está no currículo; o que existe só na Sólides vira pergunta para a pessoa.
const bare = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const STOP = new Set(['sa', 'ltda', 'me', 'agencia', 'digital', 'grupo', 'de', 'do', 'da', 'servicos', 'em', 'tecnologia', 'brasil', 'universidade', 'federal', 'colegio', 'escola'])
const key = (s) => bare(s).split(' ').filter((w) => w.length >= 3 && !STOP.has(w))
export const sameOrg = (a, b) => { const ka = key(a), kb = key(b); return ka.length > 0 && kb.length > 0 && ka.some((w) => kb.includes(w)) }

const LEVEL = { 'Graduação': 'Graduação', 'Pós-graduação': 'Pós Graduação', MBA: 'MBA', Mestrado: 'Mestrado', Doutorado: 'Doutorado', 'Técnico': 'Ensino Técnico', 'Ensino Médio': 'Ensino Médio' }
const year = (s) => (String(s || '').match(/(19|20)\d{2}/g) || []).pop() || ''

// Lê a Sólides a partir do texto da página do currículo (perfil.vagas.solides.com.br).
export function parseSolides(text) {
  const t = String(text || '')
  const sec = (a, b) => { const i = t.indexOf(a); if (i < 0) return ''; const j = b ? t.indexOf(b, i + a.length) : -1; return t.slice(i + a.length, j > 0 ? j : undefined) }
  const about = sec('Sobre você', 'Suas experiências').replace(/^\s*Editar\s*/, '').trim()
  const expBlock = sec('Suas experiências', 'Suas habilidades').replace(/Exibir (todas|apenas)[^\n]*/g, '')
  const lines = expBlock.split('\n').map((l) => l.trim()).filter((l) => l && l !== 'Editar')
  const experiences = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === 'Período' && i >= 2) {
      const m = (lines[i + 1] || '').match(/(\d{2}\/\d{4})\s*até\s*(\d{2}\/\d{4}|o momento|atual)?/i)
      experiences.push({ role: lines[i - 2], company: lines[i - 1], start: m?.[1] || '', end: m?.[2] || '' })
    }
  }
  const eduBlock = sec('Suas formações', 'Seus cursos')
  const el = eduBlock.split('\n').map((l) => l.trim()).filter((l) => l && l !== 'Editar')
  const educations = []
  for (let i = 0; i < el.length; i++) if (/^Ano de conclus/.test(el[i]) && i >= 2) educations.push({ course: el[i - 2], school: el[i - 1], year: el[i + 1] || '' })
  const langs = sec('Idiomas cadastrados', 'Suas formações').split('\n').map((l) => l.trim()).filter(Boolean)
  const place = (t.match(/\n([^\n|]+-[A-Z]{2})\s*\|/) || [])[1] || ''
  const cl = sec('Seus cursos profissionalizantes', 'Mantenha-se atualizado').split('\n').map((l) => l.trim()).filter((l) => l && l !== 'Editar')
  const courses = []
  for (let i = 0; i < cl.length; i++) if (/^Ano de conclus/.test(cl[i]) && i >= 2) courses.push({ course: cl[i - 2], school: cl[i - 1], year: cl[i + 1] || '' })
  return { about, experiences, educations, courses, languages: langs, place, hasCourses: !/Campo não preenchido[^\n]*cursos/i.test(t) }
}

// Cursos e certificações do currículo base: "Nome – Instituição | Mês AAAA"
export function resumeCourses(resume) {
  const t = String(resume || '')
  const i = t.search(/\n\s*Cursos e certifica[cç][oõ]es\s*\n/i)
  if (i < 0) return []
  const block = t.slice(i).split('\n').slice(2)
  const out = []
  for (const l of block) {
    if (/^\s*(Idiomas|Habilidades|Compet[eê]ncias|Experi[eê]ncia)/i.test(l)) break
    // separador é o travessão "–" (o hífen comum pode fazer parte do nome do curso)
    const m = l.match(/^\s*(.+)\s+–\s+(.+?)\s*\|\s*(.+)$/) || l.match(/^\s*(.+?)\s+-\s+(.+?)\s*\|\s*(.+)$/)
    if (m) out.push({ course: m[1].trim(), school: m[2].trim(), year: year(m[3]) })
  }
  return out
}

export function buildSolidesPlan(structured, sol, resume) {
  const steps = [], ask = [], ok = []
  if (structured.resumo && bare(sol.about) !== bare(structured.resumo))
    steps.push({ id: 'about', label: 'Trocar o “Sobre você” pelo resumo do currículo base', detail: structured.resumo, action: 'about', data: { text: structured.resumo } })
  for (const e of structured.experiencias || []) {
    const found = sol.experiences.find((s) => sameOrg(s.company, e.empresa))
    if (found) {
      const end = e.atual ? '' : e.fim
      const endSol = /\d/.test(found.end || '') ? found.end : ''
      if ((e.inicio && found.start && e.inicio !== found.start) || (e.inicio && end !== endSol))
        steps.push({ id: `expdate-${bare(e.empresa)}`, label: `Corrigir datas de ${found.company}: ${found.start} – ${endSol || 'atual'} → ${e.inicio} – ${end || 'atual'}`, action: 'editExperience', data: { company: found.company, start: e.inicio, end, current: !!e.atual } })
      else ok.push(`Experiência: ${e.empresa}`)
      continue
    }
    steps.push({ id: `exp-${bare(e.empresa)}`, label: `Adicionar experiência: ${e.cargo} – ${e.empresa} (${e.inicio} – ${e.atual ? 'atual' : e.fim})`, action: 'addExperience',
      data: { role: e.cargo, company: e.empresa, start: e.inicio, end: e.atual ? '' : e.fim, current: !!e.atual, description: String(e.descricao || '').slice(0, 2000) } })
  }
  for (const s of sol.experiences) if (!(structured.experiencias || []).some((e) => sameOrg(s.company, e.empresa)))
    ask.push({ id: `only-${bare(s.company)}`, label: `Só na Sólides: ${s.role} – ${s.company} (${s.start} – ${s.end || 'atual'})`, action: 'deleteExperience', data: { company: s.company, role: s.role } })
  for (const f of structured.formacoes || []) {
    const found = sol.educations.find((s) => sameOrg(s.school, f.instituicao) && (sameOrg(s.course, f.curso) || !f.curso))
    const fy = year(f.fim)
    if (found) {
      if (fy && found.year && found.year !== fy) steps.push({ id: `eduyear-${bare(f.curso)}`, label: `Corrigir ano de conclusão de “${found.course}”: ${found.year} → ${fy}`, action: 'editEducationYear', data: { course: found.course, year: fy } })
      else ok.push(`Formação: ${f.curso}`)
      continue
    }
    steps.push({ id: `edu-${bare(f.curso)}`, label: `Adicionar formação: ${f.curso} – ${f.instituicao}${fy ? ` (${f.cursando ? 'previsão' : 'conclusão'} ${fy})` : ''}`, action: 'addEducation',
      data: { course: f.curso, college: f.instituicao, level: LEVEL[f.nivel] || 'Graduação', endYear: fy } })
  }
  for (const c of resumeCourses(resume).filter((c) => !(sol.courses || []).some((x) => bare(x.course) === bare(c.course))))
    steps.push({ id: `course-${bare(c.course)}`, label: `Adicionar curso/certificação: ${c.course} – ${c.school}${c.year ? ` (${c.year})` : ''}`, action: 'addCourse',
      data: { course: c.course, college: c.school, level: /certif/i.test(c.course) ? 'Certificação' : 'Curso', endYear: c.year } })
  const langs = (structured.idiomas || []).map((l) => bare(l.idioma))
  for (const l of sol.languages) if (langs.length && !langs.some((x) => bare(l).includes(x) || x.includes(bare(l))))
    ask.push({ id: `lang-${bare(l)}`, label: `Idioma só na Sólides: ${l} (não está no currículo base)`, action: 'removeLanguage', data: { language: l } })
  return { steps, ask, ok }
}
