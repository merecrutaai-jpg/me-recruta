// Links de busca por plataforma — módulo puro (sem React), testável em Node.
// Formatos conferidos no navegador em 01/12/2026. Localidade/modalidade só
// são aplicadas onde o site aceita pela URL; nos demais, filtre na própria
// página. Glassdoor BR: /Job/<cargo-slug>-jobs-SRCH_KO0,<tamanho-do-slug>.htm
// (formato público do site).
//
// Escopo lusófono (08/12/2026): com f.lusofono, LinkedIn, Indeed e Glassdoor
// passam a mirar Portugal — prioritário, único país lusófono com busca por
// URL nos três sites — sempre remoto no sentido do escopo (a modalidade
// continua vindo de f.mode). Gupy, Catho, Sólides e Jobbol são plataformas
// brasileiras e continuam só no Brasil, com as mesmas URLs. Os demais países
// lusófonos (Angola, Moçambique, Cabo Verde, Guiné-Bissau, São Tomé e
// Príncipe, Timor-Leste) entram pelo prompt diário: o Muse estende a busca
// a eles nos sites. Glassdoor PT usa o formato público de busca por país do
// próprio site: /Vaga/portugal-<slug>-vagas-SRCH_IL.0,8_IN195_KO9,<n>.htm
// (IN195 = Portugal; KO9 = início da palavra-chave depois do prefixo
// "portugal-"; n = tamanho de "portugal-<slug>"), conferido nas páginas
// indexadas do Glassdoor para Portugal. Indeed PT: pt.indeed.com.
//
// Jobbol (09/12/2026): canal /home-office com ?cargo= — o probe conferiu
// que a página honra o cargo e já vem com o filtro "Modalidade Remota"
// ativo. A cidade NÃO vai na URL: o canal é nacional e as vagas remotas
// listam várias cidades; passar a cidade da usuária estreitaria a busca
// sem motivo (o padrão de busca remota do módulo é escopo nacional, como
// LinkedIn location=Brasil e Indeed l=Remoto).

const enc = encodeURIComponent
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export function searchLinks(term, f) {
  const loc = f.city || ''
  const li = new URLSearchParams({ keywords: term })
  if (f.lusofono) {
    li.set('location', 'Portugal')
    if (f.mode === 'remoto') li.set('f_WT', '2')
    if (f.mode === 'hibrido') li.set('f_WT', '3')
    if (f.mode === 'presencial') li.set('f_WT', '1')
  } else {
    if (loc && f.mode !== 'remoto') li.set('location', loc)
    if (f.mode === 'remoto') { li.set('f_WT', '2'); li.set('location', 'Brasil') }
    if (f.mode === 'hibrido') li.set('f_WT', '3')
    if (f.mode === 'presencial') li.set('f_WT', '1')
  }
  if (f.easyApply) li.set('f_AL', 'true')
  const gd = slug(term)
  const indeed = f.lusofono
    ? `https://pt.indeed.com/jobs?q=${enc(term)}&l=${enc(f.mode === 'remoto' ? 'Remoto' : 'Portugal')}`
    : `https://br.indeed.com/jobs?q=${enc(term)}&l=${enc(f.mode === 'remoto' ? 'Remoto' : loc)}`
  const glassdoor = f.lusofono
    ? `https://www.glassdoor.com.br/Vaga/portugal-${gd}-vagas-SRCH_IL.0,8_IN195_KO9,${9 + gd.length}.htm`
    : `https://www.glassdoor.com.br/Job/${gd}-jobs-SRCH_KO0,${gd.length}.htm`
  return [
    { id: 'linkedin', name: 'LinkedIn', url: `https://www.linkedin.com/jobs/search/?${li}` },
    { id: 'catho', name: 'Catho', url: `https://www.catho.com.br/vagas/?q=${enc(term)}` },
    { id: 'gupy', name: 'Gupy', url: `https://portal.gupy.io/job-search/term=${enc(term)}` },
    { id: 'indeed', name: 'Indeed', url: indeed },
    { id: 'solides', name: 'Sólides', url: `https://vagas.solides.com.br/vagas/todos/${slug(term)}` },
    { id: 'glassdoor', name: 'Glassdoor', url: glassdoor },
    { id: 'jobbol', name: 'Jobbol', url: `https://www.jobbol.com.br/home-office?cargo=${enc(term)}` },
  ]
}
