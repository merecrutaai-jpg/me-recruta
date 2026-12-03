// Lê o PRÓPRIO perfil do usuário no LinkedIn (só quando há controles de edição na página,
// ou seja, o perfil é dele). Nada é lido de perfis de outras pessoas.
// Layout de dez/2026: classes ofuscadas e seções sem âncoras; as seções são achadas pelo
// título visível (h2) e as de baixo só carregam ao rolar o painel <main id="workspace">.
/* eslint-disable no-unused-vars */
function erLinkedinIsProfilePage() {
  return /^\/in\/[^/]+\/?$/.test(location.pathname)
}

function erLinkedinIsOwnProfile() {
  const sel = [
    'a[href*="/edit/intro"]', 'a[href*="/edit/forms/intro"]', 'a[href*="/edit/forms/summary"]',
    'button[aria-label*="Editar introdução" i]', 'button[aria-label*="Edit intro" i]',
    'a[aria-label*="Editar introdução" i]', 'a[aria-label*="Edit intro" i]',
  ]
  if (sel.some((s) => { try { return document.querySelector(s) } catch { return false } })) return true
  return [...document.querySelectorAll('main a, main button')].some((b) =>
    /^(Adicionar seção|Add (profile )?section|Aprimorar perfil|Enhance profile)$/i.test((b.textContent || '').trim()))
}

const ER_LI_HEADS = {
  about: /^(sobre|about)$/i,
  experience: /^(experiência|experience)$/i,
  education: /^(formação acadêmica|formação|education)$/i,
  skills: /^(competências|skills)(\s*\(\d+\))?$/i,
  certifications: /^(licenças e certificações|licenses (&|and) certifications)(\s*\(\d+\))?$/i,
  languages: /^(idiomas|languages)$/i,
  featured: /^(em destaque|destaques|featured)$/i,
}

function erLiSections() {
  const map = {}
  for (const s of document.querySelectorAll('main section')) {
    const h = s.querySelector('h2')
    const t = (h?.textContent || '').replace(/\s+/g, ' ').trim()
    for (const [k, re] of Object.entries(ER_LI_HEADS)) if (!map[k] && re.test(t)) map[k] = { el: s, heading: t }
  }
  return map
}

function erLiLines(el) {
  const raw = (el?.innerText || '').split('\n').map((l) => l.trim()).filter(Boolean)
  const out = []
  for (const l of raw) if (out[out.length - 1] !== l) out.push(l) // LinkedIn duplica textos p/ leitor de tela
  return out
}

// Rola o painel principal para o LinkedIn carregar as seções de baixo; devolve ao topo.
async function erLiLoadAll(maxMs = 15000) {
  const scroller = document.querySelector('main#workspace') || document.scrollingElement || document.documentElement
  const start = Date.now()
  let last = -1
  while (Date.now() - start < maxMs) {
    scroller.scrollBy(0, 900)
    window.scrollBy(0, 900)
    await new Promise((r) => setTimeout(r, 350))
    const secs = erLiSections()
    const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 10
    if (secs.experience && secs.education && secs.skills && atEnd) break
    if (atEnd && scroller.scrollHeight === last) break
    last = scroller.scrollHeight
  }
  scroller.scrollTo(0, 0)
  window.scrollTo(0, 0)
  await new Promise((r) => setTimeout(r, 300))
}

async function erLinkedinSnapshot() {
  await erLiLoadAll()
  const secs = erLiSections()
  const body = (k) => erLiLines(secs[k]?.el).slice(1).join('\n').slice(0, 6000)
  const dateRanges = (text) => (text.match(/\b(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez|feb|apr|may|aug|sep|oct|dec)[a-z]*\.?( de)? \d{4}\s*[-–]\s*/gi) || []).length
    || (text.match(/\b\d{4}\s*[-–]\s*(\d{4}|o momento|present)/gi) || []).length

  // Cartão do topo: primeira seção cujo h2 é o nome (igual ao <title>).
  const name = (document.title.replace(/^\(\d+\)\s*/, '').split('|')[0] || '').trim()
  // O LinkedIn aninha seções: a de fora (com o mesmo h2) engloba a página toda. Usa a menor.
  const topSec = [...document.querySelectorAll('main section')]
    .filter((s) => (s.querySelector('h2')?.textContent || '').trim() === name)
    .sort((a, b) => a.innerText.length - b.innerText.length)[0]
  const top = erLiLines(topSec)
  const headline = top[1] && top[1] !== name ? top[1] : ''
  const locLine = top.find((l, i) => i > 1 && /,/.test(l) && !/conex|seguidor|connection|follower/i.test(l)) || ''
  const imgs = [...(topSec?.querySelectorAll('img') || [])]
  const hasPhoto = imgs.some((i) => /profile-displayphoto|profile-framedphoto/.test(i.src || '') ||
    (/media\.licdn\.com/.test(i.src || '') && !/capa|cover|background/i.test(i.alt || '') && !/company-logo|school-logo/.test(i.src || '')))
  const topText = top.join('\n')

  const slug = decodeURIComponent((location.pathname || '').split('/')[2] || '')
  const experience = body('experience')
  const education = body('education')
  return {
    url: `https://www.linkedin.com/in/${slug}/`,
    slug,
    customUrl: !/-[a-z0-9]*\d[a-z0-9]{4,}$/i.test(slug),
    name,
    headline: headline.slice(0, 400),
    location: locLine.slice(0, 120),
    hasPhoto,
    // Selo na foto / cartão "Disponível para trabalhar" (não confundir com o botão "Disponível para").
    openToWork: Boolean(document.querySelector('img[alt*="OPEN_TO_WORK" i], img[alt*="OpenToWork" i]')) ||
      top.slice(0, 14).some((l) => /^(open to work|disponível para trabalhar|aberto a trabalho|#opentowork)$/i.test(l)),
    // Só a seção "Em destaque" (publicações fixadas no perfil); posts em Atividades não contam.
    openToWorkMention: /#opentowork|procuro (uma )?(nova )?oportunidade|em busca de (uma )?(nova )?oportunidade/i.test(body('featured')),
    about: body('about'),
    experience,
    experienceCount: dateRanges(experience),
    education,
    educationCount: secs.education ? Math.max(1, dateRanges(education)) : 0,
    skills: body('skills').split('\n').filter((l) => !/número máximo|maximum number|^exibir tudo|^show all/i.test(l)).join('\n'),
    certifications: body('certifications'),
    languages: body('languages'),
    sectionsFound: Object.keys(secs),
    capturedAt: new Date().toISOString(),
  }
}
