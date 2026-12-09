// Verificação da busca em países de língua portuguesa (08/12/2026).
// Roda com `node scripts/check-busca-lusofonos.mjs`. Não precisa de navegador
// nem de rede: testa as funções puras e o conteúdo dos arquivos alterados.
//
// O problema: a busca era só Brasil (cidade, só remoto, cargos de foco). A
// usuária pediu vagas fora do Brasil, só onde se fala português, só home
// office, com meta de 50 envios, no escopo "Portugal e outros países
// lusófonos".
//
// A correção: preferência nova em Configurações, desligada por padrão —
// "Buscar vagas fora do Brasil (países de língua portuguesa)". Ligada, o
// escopo passa a ser Portugal, Angola, Moçambique, Cabo Verde, Guiné-Bissau,
// São Tomé e Príncipe e Timor-Leste (Portugal primeiro/prioritário), só
// remoto, mesmos cargos de foco. LinkedIn, Indeed e Glassdoor passam a mirar
// Portugal (único país lusófono com busca por URL nos três sites); Gupy,
// Catho e Sólides são plataformas brasileiras e continuam só no Brasil. O
// prompt diário reflete o escopo e traz a regra de pretensão para vagas de
// fora (faixas de Portugal 2026, sem valor fixo, alinhada por vaga). A fila,
// o kit, o envio, os limites e a automática não mudam; nenhum campo novo de
// salário, nenhuma mudança no banco de respostas.
import { readFileSync } from 'node:fs'
import {
  MUSE_DAILY_PROMPT, museDailyPrompt, isLusofonoSearch,
  LUSOFONO_COUNTRIES, lusofonoCountriesText, canSharePrompt,
} from '../src/queue.js'
import { searchLinks } from '../src/searchLinks.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')
const byId = (links) => Object.fromEntries(links.map((l) => [l.id, l.url]))

// 1. O escopo: 7 países lusófonos, Portugal primeiro.
check('são 7 países lusófonos', LUSOFONO_COUNTRIES.length === 7, String(LUSOFONO_COUNTRIES.length))
check('Portugal é o primeiro (prioritário)', LUSOFONO_COUNTRIES[0] === 'Portugal')
for (const c of ['Angola', 'Moçambique', 'Cabo Verde', 'Guiné-Bissau', 'São Tomé e Príncipe', 'Timor-Leste']) {
  check(`escopo inclui ${c}`, LUSOFONO_COUNTRIES.includes(c))
}
check('texto dos países lista todos com Portugal primeiro',
  lusofonoCountriesText().startsWith('Portugal, Angola') && LUSOFONO_COUNTRIES.every((c) => lusofonoCountriesText().includes(c)))

// 2. A preferência é desligada por padrão.
check('sem prefs o escopo é Brasil', isLusofonoSearch(undefined) === false)
check('prefs sem a chave: escopo Brasil', isLusofonoSearch({}) === false)
check('lusofonoSearch false: escopo Brasil', isLusofonoSearch({ lusofonoSearch: false }) === false)
check('lusofonoSearch true: escopo lusófono', isLusofonoSearch({ lusofonoSearch: true }) === true)

// 3. Prompt diário: padrão (Brasil) intacto.
const br = museDailyPrompt(undefined)
check('sem prefs o prompt é o texto padrão', br === MUSE_DAILY_PROMPT)
check('prompt padrão diz "só remotas no Brasil"', br.includes('só remotas no Brasil'))
check('prompt padrão não fala em língua portuguesa', !br.includes('língua portuguesa'))
check('prompt padrão mantém a pretensão em reais', br.includes('a pretensão salarial é R$ 15.000'))
check('prompt padrão mantém o inglês básico a intermediário', br.includes('básico a intermediário'))
check('prompt padrão mantém "nunca envie a vaga fictícia"', br.includes('nunca envie a vaga fictícia de teste'))

// 4. Prompt diário: variante lusófona.
const pt = museDailyPrompt({ lusofonoSearch: true })
check('variante lusófona não diz "só remotas no Brasil"', !pt.includes('só remotas no Brasil'))
check('variante lusófona diz "países de língua portuguesa"', pt.includes('países de língua portuguesa'))
check('variante lusófona lista os 7 países', LUSOFONO_COUNTRIES.every((c) => pt.includes(c)))
check('variante lusófona diz "só remotas"', pt.includes('só remotas em países de língua portuguesa'))
check('variante lusófona qualifica a pretensão em reais como "no Brasil"', pt.includes('a pretensão salarial no Brasil é R$ 15.000'))
check('variante lusófona proíbe usar os reais fora', pt.includes('não use a pretensão em reais do banco'))
check('variante lusófona traz a faixa local sénior €45–60 mil', pt.includes('€45–60 mil/ano'))
check('variante lusófona traz a faixa internacional €60–85 mil', pt.includes('€60–85 mil/ano'))
check('variante lusófona traz a faixa arquiteto €70–90 mil', pt.includes('€70–90 mil+/ano'))
check('variante lusófona traz o acréscimo PJ/B2B de 20%', pt.includes('cerca de 20% acima'))
check('variante lusófona traz o mensal = anual/14', pt.includes('mensal = anual/14'))
check('variante lusófona nunca aceita abaixo do piso local', pt.includes('Nunca aceite abaixo do piso do mercado sénior local'))
check('variante lusófona mantém as regras duras', pt.includes('nunca envie a vaga fictícia de teste') && pt.includes('básico a intermediário'))
check('variante lusófona é o texto padrão + escopo + regra', pt.startsWith(MUSE_DAILY_PROMPT.split('só remotas no Brasil')[0]))
check('canSharePrompt aceita o texto lusófono', canSharePrompt({ share: () => {}, canShare: ({ text }) => text === pt }, pt) === true)

// 5. Links de busca: Brasil (padrão) intactos.
const brLinks = byId(searchLinks('Engenheiro de Software', { city: 'Praia Grande', mode: 'remoto', easyApply: false }))
check('BR: 7 links', Object.keys(brLinks).length === 7)
check('BR: Jobbol em /home-office?cargo= (remoto, sem cidade)', brLinks.jobbol === 'https://www.jobbol.com.br/home-office?cargo=Engenheiro%20de%20Software', brLinks.jobbol || '')
check('BR: LinkedIn com location=Brasil e f_WT=2 (remoto)',
  brLinks.linkedin.includes('location=Brasil') && brLinks.linkedin.includes('f_WT=2'))
check('BR: Indeed em br.indeed.com com l=Remoto',
  brLinks.indeed.startsWith('https://br.indeed.com/jobs?') && brLinks.indeed.includes('l=Remoto'))
check('BR: Glassdoor no formato /Job/<slug>-jobs-SRCH_KO0,<n>.htm',
  brLinks.glassdoor === 'https://www.glassdoor.com.br/Job/engenheiro-de-software-jobs-SRCH_KO0,22.htm')

// 6. Links de busca: escopo lusófono, remoto.
const ptLinks = byId(searchLinks('Engenheiro de Software', { city: 'Praia Grande', mode: 'remoto', easyApply: false, lusofono: true }))
check('PT: 7 links', Object.keys(ptLinks).length === 7)
check('PT: Jobbol igual ao BR (plataforma brasileira, só Brasil)', ptLinks.jobbol === brLinks.jobbol, ptLinks.jobbol || '')
check('PT: LinkedIn com location=Portugal e f_WT=2 (remoto)',
  ptLinks.linkedin.includes('location=Portugal') && ptLinks.linkedin.includes('f_WT=2'))
check('PT: LinkedIn sem location=Brasil', !ptLinks.linkedin.includes('Brasil'))
check('PT: Indeed em pt.indeed.com com l=Remoto',
  ptLinks.indeed.startsWith('https://pt.indeed.com/jobs?') && ptLinks.indeed.includes('l=Remoto'))
check('PT: Glassdoor no formato /Vaga/portugal-<slug>-vagas-SRCH_IL.0,8_IN195_KO9,<n>.htm',
  ptLinks.glassdoor === 'https://www.glassdoor.com.br/Vaga/portugal-engenheiro-de-software-vagas-SRCH_IL.0,8_IN195_KO9,31.htm')

// 7. Links de busca: escopo lusófono, modalidade não-remota.
const ptAny = byId(searchLinks('Desenvolvedor Full Stack', { city: '', mode: 'qualquer', easyApply: false, lusofono: true }))
check('PT qualquer: LinkedIn com location=Portugal e sem f_WT', ptAny.linkedin.includes('location=Portugal') && !ptAny.linkedin.includes('f_WT'))
check('PT qualquer: Indeed em pt.indeed.com com l=Portugal',
  ptAny.indeed.startsWith('https://pt.indeed.com/jobs?') && ptAny.indeed.includes('l=Portugal'))
check('PT qualquer: Glassdoor com slug acentuado normalizado',
  ptAny.glassdoor === 'https://www.glassdoor.com.br/Vaga/portugal-desenvolvedor-full-stack-vagas-SRCH_IL.0,8_IN195_KO9,33.htm')

// 8. Gupy, Catho e Sólides: fora do escopo externo — mesmas URLs nos dois escopos.
for (const id of ['gupy', 'catho', 'solides']) {
  check(`${id}: mesma URL no Brasil e no escopo lusófono`, brLinks[id] === ptLinks[id], `${brLinks[id]} <> ${ptLinks[id]}`)
}
check('Gupy continua no portal brasileiro', brLinks.gupy.startsWith('https://portal.gupy.io/'))
check('Catho continua no .com.br', brLinks.catho.startsWith('https://www.catho.com.br/'))
check('Sólides continua no vagas.solides.com.br', brLinks.solides.startsWith('https://vagas.solides.com.br/'))

// 9. easyApply preservado nos dois escopos.
const brEA = byId(searchLinks('Analista', { city: '', mode: 'remoto', easyApply: true }))
const ptEA = byId(searchLinks('Analista', { city: '', mode: 'remoto', easyApply: true, lusofono: true }))
check('easyApply: f_AL=true no Brasil', brEA.linkedin.includes('f_AL=true'))
check('easyApply: f_AL=true no lusófono', ptEA.linkedin.includes('f_AL=true'))

// 10. Fiação na interface: preferência, busca, prompt e nota do painel.
const app = file('src/App.jsx')
check('Configurações tem o checkbox lusófono', app.includes('Buscar vagas fora do Brasil (países de língua portuguesa)'))
check('Configurações grava lusofonoSearch', app.includes('lusofonoSearch: e.target.checked'))
check('prefs padrão traz lusofonoSearch: false', app.includes('lusofonoSearch: false'))
check('aba de busca recebe prefs', app.includes('<Search resume={resume} filters={filters} setFilters={setFilters} roles={roles} setRoles={setRoles} prefs={prefs} />'))
const search = file('src/Search.jsx')
check('Search importa searchLinks do módulo puro', search.includes("import { searchLinks } from './searchLinks'"))
check('Search passa lusofono para os links', search.includes('lusofono: !!prefs?.lusofonoSearch'))
check('Search avisa o escopo lusófono ligado', search.includes('Escopo lusófono ligado'))
const queue = file('src/queue.js')
check('queue.js exporta museDailyPrompt', queue.includes('export function museDailyPrompt'))
check('queue.js mantém o prompt padrão com Brasil', queue.includes("só remotas no Brasil"))
const applyQueue = file('src/ApplyQueue.jsx')
check('ApplyQueue importa searchLinks do módulo puro', applyQueue.includes("import { searchLinks } from './searchLinks'"))
check('ApplyQueue passa lusofono na busca do Muse', applyQueue.includes('lusofono: !!prefs.lusofonoSearch'))
check('ApplyQueue passa prefs ao prompt diário', applyQueue.includes('<MuseDailyPrompt prefs={prefs} />'))
check('ApplyQueue explica o escopo lusófono no painel', applyQueue.includes('Escopo lusófono ligado (Configurações)'))
const prompt = file('src/MuseDailyPrompt.jsx')
check('MuseDailyPrompt usa museDailyPrompt(prefs)', prompt.includes('museDailyPrompt(prefs)'))
check('MuseDailyPrompt não usa mais o texto estático', !prompt.includes('MUSE_DAILY_PROMPT'))
check('searchLinks.js não importa React nem supabase', !file('src/searchLinks.js').includes('react') && !file('src/searchLinks.js').includes('supabase'))

if (failures) { console.log(`\n${failures} FALHA(S)`); process.exit(1) }
console.log('\ncheck-busca-lusofonos: tudo certo')
