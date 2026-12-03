// Lê o PRÓPRIO perfil do usuário no LinkedIn (só quando há controles de edição na página,
// ou seja, o perfil é dele). Nada é lido de perfis de outras pessoas. Seletores são
// "melhor esforço": o LinkedIn muda o layout com frequência.
/* eslint-disable no-unused-vars */
function erLinkedinIsProfilePage() {
  return /^\/in\/[^/]+\/?$/.test(location.pathname)
}

function erLinkedinIsOwnProfile() {
  const sel = [
    'a[href*="/edit/intro"]', 'a[href*="/edit/forms/intro"]',
    'button[aria-label*="Editar introdução" i]', 'button[aria-label*="Edit intro" i]',
    'a[href*="/add-edit/"]', 'button[aria-label*="Adicionar seção" i]', 'button[aria-label*="Add profile section" i]',
  ]
  if (sel.some((s) => { try { return document.querySelector(s) } catch { return false } })) return true
  return [...document.querySelectorAll('main button, main a')].some((b) =>
    /^(Adicionar seção( do perfil)?|Add profile section|Abrir para|Open to)$/i.test(b.textContent.trim()))
}

function erLinkedinSnapshot() {
  const q = (s) => { try { return document.querySelector(s) } catch { return null } }
  const txt = (el) => (el?.innerText || el?.textContent || '').replace(/\s+\n/g, '\n').trim()
  const section = (anchorId) => document.getElementById(anchorId)?.closest('section') || null
  const sectionText = (anchorId) => {
    const s = section(anchorId)
    if (!s) return ''
    // remove o título e linhas repetidas que o LinkedIn duplica para leitores de tela
    const lines = txt(s).split('\n').map((l) => l.trim()).filter(Boolean)
    const out = []
    for (const l of lines) if (out[out.length - 1] !== l) out.push(l)
    return out.slice(1).join('\n').slice(0, 6000)
  }
  const countItems = (anchorId) => {
    const s = section(anchorId)
    if (!s) return 0
    const items = s.querySelectorAll(':scope li.artdeco-list__item, :scope li.pvs-list__paged-list-item, :scope ul > li')
    return [...items].filter((li) => !li.parentElement.closest('li')).length
  }
  const main = q('main') || document.body
  const h1 = main.querySelector('h1')
  const top = h1?.closest('section') || h1?.parentElement?.parentElement
  const headline = txt(q('.text-body-medium.break-words')) || txt(h1?.parentElement?.parentElement?.nextElementSibling)
  const loc = txt(q('.text-body-small.inline.t-black--light.break-words'))
  const photoEl = q('img.pv-top-card-profile-picture__image, img.pv-top-card-profile-picture__image--show, img.profile-photo-edit__preview')
  const photoSrc = photoEl?.getAttribute('src') || ''
  const hasPhoto = Boolean(photoEl) && !/ghost|static\.licdn\.com\/aero/i.test(photoSrc)
  const topText = txt(top)
  const slug = decodeURIComponent((location.pathname || '').split('/')[2] || '')
  return {
    url: `https://www.linkedin.com/in/${slug}/`,
    slug,
    customUrl: !/-[a-z0-9]*\d[a-z0-9]{4,}$/i.test(slug),
    name: txt(h1).slice(0, 120),
    headline: headline.slice(0, 400),
    location: loc.slice(0, 120),
    hasPhoto,
    openToWork: /#?open\s?to\s?work|aberto a trabalho|disponível para trabalhar|#opentowork/i.test(topText) ||
      Boolean(q('img[alt*="OPEN_TO_WORK" i], img[alt*="#OpenToWork" i]')),
    about: sectionText('about'),
    experience: sectionText('experience'),
    experienceCount: countItems('experience'),
    education: sectionText('education'),
    educationCount: countItems('education'),
    skills: sectionText('skills'),
    certifications: sectionText('licenses_and_certifications'),
    languages: sectionText('languages'),
    capturedAt: new Date().toISOString(),
  }
}
