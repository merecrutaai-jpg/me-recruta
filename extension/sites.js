// Configuração por plataforma. Seletores são "melhor esforço" e devem ser calibrados
// quando os sites mudarem de layout. A detecção usa: URL de login, elementos de
// usuário logado, elementos de visitante e onde ler o nome/e-mail da conta.
/* eslint-disable no-unused-vars */
const ER_SITES = {
  linkedin: {
    name: 'LinkedIn',
    hosts: ['linkedin.com'],
    checkUrl: 'https://www.linkedin.com/feed/',
    // Cookie que só existe com login (a extensão lê só o nome e a validade, nunca o valor).
    authCookies: { url: 'https://www.linkedin.com/', names: ['li_at'] },
    profileUrl: 'https://www.linkedin.com/in/me/',
    loginPath: /\/(login|authwall|signup|checkpoint\/lg|uas\/login)/i,
    // Layout dez/2026: cabeçalho sem ids; links de Mensagens/Notificações só existem logado.
    signedIn: ['header a[href*="/messaging/"]', 'header a[href*="/notifications/"]', '#global-nav', 'img.global-nav__me-photo'],
    signedOut: ['form.login__form', 'a[href*="/login"][data-tracking-control-name*="guest"]', '.nav__button-secondary', 'input#username'],
    account: [
      { sel: 'header [aria-label$=" Eu"]', attr: 'aria-label' },
      { sel: 'header [aria-label$=" Me"]', attr: 'aria-label' },
      { sel: 'img.global-nav__me-photo', attr: 'alt' },
      { sel: '.global-nav__me img', attr: 'alt' },
      { sel: '.feed-identity-module__actor-meta a div', attr: 'text' },
      { sel: '.profile-card-name', attr: 'text' },
    ],
    jobPage: /\/jobs\/(view|collections|search)/i,
  },
  catho: {
    name: 'Catho',
    hosts: ['catho.com.br'],
    checkUrl: 'https://www.catho.com.br/area-candidato/',
    authCookies: { url: 'https://www.catho.com.br/', names: ['cactk'] },
    loginPath: /\/(signin|login|signup|cadastro)/i,
    signedIn: ['[data-testid*="user-menu"]', '[class*="UserMenu"]', 'a[href*="/area-candidato"][class*="user" i]', 'a[href*="logout"]'],
    signedOut: ['a[href*="/signin"]', 'a[href*="/login"]', 'input[name="password"]'],
    account: [
      { sel: '[data-testid*="user-name"]', attr: 'text' },
      { sel: '[class*="UserMenu"] [class*="name" i]', attr: 'text' },
    ],
    jobPage: /\/vagas\/[^?]+\/\d+/i,
  },
  gupy: {
    name: 'Gupy',
    hosts: ['gupy.io'],
    checkUrl: 'https://portal.gupy.io/candidate/applications',
    loginPath: /\/(candidates\/signin|signin|login|signup)/i,
    signedIn: ['[data-testid*="avatar"]', 'button[aria-label*="perfil" i]', 'a[href*="/candidate/"]', '[data-testid*="user-menu"]'],
    signedOut: ['input[type="password"]', 'a[href*="login.gupy.io"]', 'button[data-testid*="login" i]'],
    account: [
      { sel: '[data-testid*="user-name"]', attr: 'text' },
      { sel: '[data-testid*="avatar"] img', attr: 'alt' },
      { sel: 'button[aria-label*="perfil" i]', attr: 'aria-label' },
    ],
    jobPage: /\/jobs\/\d+|\/job\//i,
  },
  indeed: {
    name: 'Indeed',
    hosts: ['indeed.com'],
    checkUrl: 'https://myjobs.indeed.com/',
    loginPath: /\/(auth|account\/login|account\/register)/i,
    signedIn: ['[data-gnav-element-name="AccountMenu"]', '#AccountMenu', 'a[href*="/account/view"]', '[data-testid="UserMenu"]'],
    signedOut: ['a[href*="secure.indeed.com/auth"]', 'a[data-gnav-element-name="SignIn"]', 'input[type="email"][name="__email"]'],
    account: [
      { sel: '[data-gnav-element-name="AccountMenu"] [class*="email" i]', attr: 'text' },
      { sel: '#AccountMenu', attr: 'aria-label' },
      { sel: '[data-testid="UserMenu"]', attr: 'aria-label' },
    ],
    jobPage: /viewjob|\/rc\/clk|vjk=/i,
  },
  solides: {
    name: 'Sólides',
    hosts: ['vagas.solides.com.br', 'solides.jobs'],
    // Calibrado em 01/12/2026: a área do candidato fica em perfil.vagas.solides.com.br
    checkUrl: 'https://perfil.vagas.solides.com.br/',
    loginPath: /\/(login|entrar|signin|auth)/i,
    signedIn: ['a[href*="logout"]'],
    signedInText: ['Suas experiências', 'Suas habilidades', 'Preencher currículo'],
    signedOut: ['input[type="password"]'],
    signedOutText: ['Entrar', 'Cadastrar-se'],
    account: [
      { sel: 'main h3.font-bold', attr: 'text' },
      { sel: 'main h3', attr: 'text' },
    ],
    jobPage: /\/vaga\/|\/vagas\/[^/]+\/\d+/i,
  },

}

function erSiteFor(hostname) {
  for (const [id, s] of Object.entries(ER_SITES)) {
    if (s.hosts.some((h) => hostname === h || hostname.endsWith('.' + h))) return id
  }
  return null
}
