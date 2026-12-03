// Analisa o perfil do LinkedIn (lido pela extensão) contra a vaga de foco.
// Regras do projeto: só recomenda usar o que já está no currículo ou nas habilidades
// confirmadas; nunca sugere inventar experiência; sem "Open to Work" nem urgência.
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'para', 'com', 'a', 'o', 'jr', 'pl', 'sr', 'junior', 'pleno', 'senior'])
const words = (s) => norm(s).split(/[^a-z0-9+#]+/).filter((w) => w.length >= 3 && !STOP.has(w))

export function focusRole(prefs) {
  return String(prefs?.roles || '').split(/[,;/|]/)[0].trim()
}

function mentions(text, focus) {
  const f = words(focus)
  if (!f.length) return true
  const t = norm(text)
  const hits = f.filter((w) => t.includes(w)).length
  return hits >= Math.max(1, Math.ceil(f.length / 2))
}

// Cada item: { level: 'ok'|'melhorar'|'atencao', title, detail }
export function linkedinAdvice(snap, { prefs, skills, resume }) {
  const focus = focusRole(prefs)
  const items = []
  const add = (level, title, detail) => items.push({ level, title, detail })
  const resumeN = norm(resume)

  if (snap.openToWork) add('atencao', 'Selo “Open to Work” ativo', 'Pelas suas regras, o perfil não deve mostrar que está aberto a oportunidades. Desative em “Disponível para” → editar → excluir da visualização.')
  else if (snap.openToWorkMention) add('atencao', 'Publicação em destaque pede oportunidades', 'Há um texto com #OpenToWork ou pedido de oportunidade no topo do perfil (destaques/atividades). Pelas suas regras, evite linguagem de urgência ou disponibilidade: considere tirar essa publicação dos destaques.')

  if (!snap.hasPhoto) add('melhorar', 'Adicione uma foto profissional', 'Perfis com foto recebem mais visitas de recrutadores. Use fundo neutro e rosto visível.')
  else add('ok', 'Foto de perfil', 'Você tem foto no perfil.')

  if (!snap.headline) add('melhorar', 'Escreva o título (headline)', focus ? `Comece pelo cargo “${focus}” e complete com 2 ou 3 competências reais do seu currículo.` : 'Use o cargo que você busca e 2 ou 3 competências reais do seu currículo.')
  else if (focus && !mentions(snap.headline, focus)) add('melhorar', 'Título não menciona a vaga de foco', `Seu título hoje: “${snap.headline}”. Inclua “${focus}” no começo, que é o termo que recrutadores buscam.`)
  else if (snap.headline.length < 40) add('melhorar', 'Título curto', `“${snap.headline}” tem ${snap.headline.length} caracteres. Acrescente competências do seu currículo (o limite é 220).`)
  else add('ok', 'Título alinhado à vaga de foco', snap.headline)

  if (!snap.about) add('melhorar', 'Seção “Sobre” vazia', 'Escreva 3 a 5 frases com sua experiência real, resultados e o que você busca. Use a aba “Gerar perfis” como base.')
  else if (snap.about.length < 300) add('melhorar', '“Sobre” muito curto', `Tem cerca de ${snap.about.length} caracteres. Detalhe experiências e resultados que estão no seu currículo.`)
  else if (focus && !mentions(snap.about, focus)) add('melhorar', '“Sobre” não fala da vaga de foco', `Cite a área de “${focus}” e as experiências do currículo ligadas a ela.`)
  else add('ok', 'Seção “Sobre”', 'Preenchida e ligada à vaga de foco.')

  if (!snap.experienceCount && !snap.experience) add('melhorar', 'Nenhuma experiência no perfil', 'Cadastre as experiências do seu currículo, com cargo, empresa e período iguais aos do currículo.')
  else if (focus && !mentions(snap.experience, focus)) add('melhorar', 'Experiências não destacam a vaga de foco', `Nas descrições, destaque as atividades ligadas a “${focus}” que você realmente fez — sem acrescentar o que não fez.`)
  else add('ok', 'Experiências', `${snap.experienceCount || 'Algumas'} experiência(s) cadastrada(s).`)

  if (!snap.educationCount && !snap.education && /(gradua|bacharel|tecnologo|tecnico|licenciatura|ensino medio|pos-gradua|mba|universidade|faculdade)/.test(resumeN)) {
    add('melhorar', 'Formação não cadastrada', 'Seu currículo tem formação que não aparece no LinkedIn. Cadastre igual ao currículo.')
  }

  const profileN = norm([snap.headline, snap.about, snap.experience, snap.skills, snap.certifications].join(' '))
  const missing = (skills?.confirmed || []).filter((s) => !profileN.includes(norm(s)))
  const visible = (snap.skills || '').split('\n').filter(Boolean).length
  const partial = snap.skillsTotal && snap.skillsTotal > visible
  if (missing.length && partial) add('melhorar', 'Confira estas competências confirmadas', `${missing.slice(0, 12).join(', ')}${missing.length > 12 ? '…' : ''}. A página principal mostra só ${visible} das suas ${snap.skillsTotal} competências; confira em “Competências → Exibir tudo” se elas estão lá.${snap.skillsTotal >= 100 ? ' Você está no limite de 100: troque as que não têm a ver com a vaga.' : ''} Fixe no topo as 3 mais ligadas a “${focus || 'sua vaga'}”.`)
  else if (missing.length) add('melhorar', 'Competências confirmadas que não aparecem no perfil', `${missing.slice(0, 12).join(', ')}${missing.length > 12 ? '…' : ''}. Adicione em “Competências” e fixe as 3 mais ligadas a “${focus || 'sua vaga'}”.`)
  else if ((skills?.confirmed || []).length) add('ok', 'Competências', 'As habilidades confirmadas aparecem no perfil.')
  else if (snap.skillsTotal >= 100) add('melhorar', 'Competências no limite (100)', `Mantenha no topo as 3 mais ligadas a “${focus || 'sua vaga'}” e troque as que não têm relação com ela.`)

  if (!snap.location) add('melhorar', 'Localização vazia', prefs?.city ? `Informe “${prefs.city}”: recrutadores filtram candidatos por região.` : 'Informe sua cidade: recrutadores filtram por região.')
  if (snap.slug && !snap.customUrl) add('melhorar', 'URL do perfil com números', `Hoje: linkedin.com/in/${snap.slug}. Personalize para algo como seu nome (Perfil → Editar perfil público e URL).`)

  const order = { atencao: 0, melhorar: 1, ok: 2 }
  return { focus, items: items.sort((a, b) => order[a.level] - order[b.level]) }
}
