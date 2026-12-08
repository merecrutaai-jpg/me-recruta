// Verificação do currículo de uma página (12/2026). Roda com
// `node scripts/check-curriculo-uma-pagina.mjs`. Não precisa de navegador
// nem de rede: testa as funções puras (organização, PDF, hash) e o conteúdo
// dos arquivos alterados.
//
// O requisito: o currículo gerado em "Gerar perfis" saía com erros de
// digitação e mal formatado. A correção é o passo de organização com a IA
// da plataforma (a mesma do kit — runJson) + o PDF impondo UMA página A4.
// A IA corrige digitação, estrutura em seções e condensa — e NUNCA inventa
// dados: só fatos do texto original.
import { readFileSync } from 'node:fs'
import { organizePrompt, sanitizeOrganizedDoc, organizeDoc, ORGANIZE_VERSION } from '../lib/organize.js'
import { buildKitPdf, buildKitPdfInfo, measureHeight, USABLE_HEIGHT } from '../lib/pdf.js'
import { contentHash } from '../lib/kit.js'
import { tailor } from '../src/tailor.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')
const pagesIn = (pdfText) => (pdfText.match(/\/Type \/Page[^s]/g) || []).length

// Currículo longo e realista: 5 empregos, resumo longo, acentos. Em fonte
// cheia passa de uma página (h1 > 746pt); no piso (9pt) cabe.
const RESUME_LONGO = `Karolaine Brandeler
karolaine.b@gmail.com | (13) 99999-9999 | Praia Grande - SP
Engenheira de software com 8 anos de experiência em sistemas distribuídos, microsserviços e arquitetura de soluções, com foco em backend Java e Node.js e atuação em times ágeis de produto, sempre com atenção a qualidade, testes automatizados e entrega contínua.
Habilidades
Java, Spring Boot, Node.js, TypeScript, React, PostgreSQL, AWS (ECS, Lambda, SQS), Docker, Kubernetes, CI/CD, Kafka, Redis
Experiência
Arquiteta de Software — Empresa Alpha
2022–atual
Lidero o desenho de microsserviços em Java e Spring Boot para o produto principal da empresa, com foco em escalabilidade e observabilidade.
Defini padrões de arquitetura e revisei projetos de outros times antes de irem para produção.
Migramos o monolito para serviços independentes sem indisponibilidade para os clientes.
Coordeno a evolução da plataforma de eventos com Kafka e a adoção de práticas de SRE no time.
Apresento a arquitetura em revisões técnicas e mentoro engenheiros do time.
Também participo da definição do roadmap técnico do produto com o time de produto.
Competências: Java, Spring Boot, AWS, Docker, Kubernetes
Engenheira de Software Sênior — Empresa Beta
2019–2022
Desenvolvi APIs REST em Node.js e TypeScript para o time de pagamentos, com testes automatizados e deploy contínuo.
Participei da modernização do sistema legado e da migração do banco de dados para PostgreSQL.
Atuei na integração com parceiros externos e na documentação das APIs do time.
Também participei do plantão do time e da escrita de runbooks para os serviços críticos.
Competências: Node.js, TypeScript, PostgreSQL, CI/CD
Desenvolvedora Full Stack — Empresa Gama
2017–2019
Construí telas em React e serviços em Node.js para o portal do cliente.
Participei do plantão de suporte e da correção de incidentes em produção.
Competências: React, Node.js, PostgreSQL
Desenvolvedora Júnior — Empresa Delta
2015–2017
Comecei a carreira com manutenção de sistemas internos em Java e suporte a usuários.
Competências: Java, SQL
Estagiária de Desenvolvimento — Empresa Épsilon
2013–2015
Apoiei o time de desenvolvimento na correção de defeitos e na escrita de testes para o sistema interno da empresa.
Participei da migração de relatórios para uma nova ferramenta de BI.
Competências: Java, SQL, Testes
Formação
Ciência da Computação, Universidade de São Paulo
2013–2017
Cursos
Formação em Arquitetura de Software, Alura, 2023
Certificação AWS Solutions Architect, 2022
Curso de Liderança Técnica, 2021
Idiomas
Português (fluente), Inglês (básico a intermediário)`
const JOB = 'Arquiteta de Software — vaga com Java, Spring Boot e AWS'
const docLongo = tailor(RESUME_LONGO, JOB)

// 1. O prompt de organização: corrige, estrutura, condensa para uma página
// — e proíbe inventar dados.
const prompt = organizePrompt(docLongo, 'Arquiteta de Software')
check('organizar: prompt pede correção de digitação e estrutura em seções', /erros de digitação/i.test(prompt) && /seções claras/i.test(prompt), prompt.slice(0, 200))
check('organizar: prompt pede UMA página', /UMA página/i.test(prompt) && /no máximo ~60 linhas/i.test(prompt))
check('organizar: prompt proíbe inventar dados', /NUNCA inventar dados/i.test(prompt) && /não estejam no texto original/i.test(prompt))
check('organizar: prompt proíbe mudar nomes, empresas e datas', /Não mudar nomes, empresas, datas/i.test(prompt))
check('organizar: prompt pede só JSON no formato do tailor', /Responda só JSON/.test(prompt) && /"sections"/.test(prompt) && /"entries"/.test(prompt))
check('organizar: versão do passo é 1', ORGANIZE_VERSION === 1, String(ORGANIZE_VERSION))

// 2. Validação da saída da IA: o que é válido passa; o que é inválido cai
// para o documento original — nunca um currículo estragado.
const aiOk = {
  header: ['Karolaine Brandeler', 'karolaine.b@gmail.com | Praia Grande - SP'],
  summaryText: 'Engenheira de software com 8 anos de experiência.',
  highlights: ['Java', 'Spring Boot'],
  sections: [
    { title: 'Experiência', kind: 'exp', entries: [{ title: 'Arquiteta de Software — Empresa Alpha', dates: '2022–atual', desc: ['Lidero o desenho de microsserviços.'], skills: ['Java'] }] },
    { title: 'Habilidades', kind: 'skills', items: ['Java', 'Spring Boot', 'AWS'] },
  ],
}
const sane = sanitizeOrganizedDoc(aiOk, docLongo)
check('organizar: saída válida passa (nome, seções e ordem preservados)', sane !== docLongo && sane.header[0] === 'Karolaine Brandeler' && sane.sections[0].kind === 'exp' && sane.sections[1].kind === 'skills', JSON.stringify(sane).slice(0, 200))
check('organizar: sem nome no cabeçalho cai para o original (negativo)', sanitizeOrganizedDoc({ ...aiOk, header: [] }, docLongo) === docLongo)
check('organizar: seção com kind desconhecido é descartada (negativo)', (() => { const s = sanitizeOrganizedDoc({ ...aiOk, sections: [{ title: 'Projetos Secretos', kind: 'projetos', lines: ['Projeto X'] }] }, docLongo); return s !== docLongo && s.sections.every((x) => x.kind !== 'projetos' && x.title !== 'Projetos Secretos') })())
check('organizar: saída que não é objeto cai para o original (negativo)', sanitizeOrganizedDoc('texto', docLongo) === docLongo && sanitizeOrganizedDoc(null, docLongo) === docLongo && sanitizeOrganizedDoc([], docLongo) === docLongo)
check('organizar: highlights acima de 10 são cortados', sanitizeOrganizedDoc({ ...aiOk, highlights: Array.from({ length: 15 }, (_, i) => `Skill ${i}`) }, docLongo).highlights.length === 10)
check('organizar: seção vazia é descartada', sanitizeOrganizedDoc({ ...aiOk, sections: [...aiOk.sections, { title: 'Idiomas', kind: 'lang', lines: [] }] }, docLongo).sections.length === 2)

// 3. Sem IA, o passo não trava: devolve o tailor como está, sem rede.
const semAi = await organizeDoc({}, docLongo, 'Arquiteta de Software')
check('organizar: sem IA configurada usa o tailor com aviso (sem travar)', semAi.doc === docLongo && semAi.organized === false && /não está configurada/i.test(semAi.warning || ''), JSON.stringify(semAi).slice(0, 200))
const semAi2 = await organizeDoc({ AI: null }, docLongo, 'Arquiteta de Software')
check('organizar: env sem binding nem chave também não trava', semAi2.doc === docLongo && semAi2.organized === false)

// 4. Uma página no PDF do Worker: o documento longo passa de uma página em
// fonte cheia, mas cabe no piso (9pt) — e o PDF nunca derrama em silêncio.
check('pdf: altura útil é 746pt (A4 menos margens)', USABLE_HEIGHT === 746, String(USABLE_HEIGHT))
check('pdf: documento longo passa de uma página em fonte cheia', measureHeight(docLongo, { scale: 1 }) > USABLE_HEIGHT, String(measureHeight(docLongo, { scale: 1 })))
check('pdf: documento longo cabe no piso de 9pt', measureHeight(docLongo, { scale: 0.9 }) <= USABLE_HEIGHT, String(measureHeight(docLongo, { scale: 0.9 })))
const info = buildKitPdfInfo(docLongo, { jobTitle: 'Arquiteta de Software' })
check('pdf: documento longo vira 1 página com escala menor que 1', info.pages === 1 && info.overflow === false && info.scale < 1, JSON.stringify({ pages: info.pages, overflow: info.overflow, scale: info.scale }))
const pdfText = Buffer.from(info.bytes).toString('latin1')
check('pdf: 1 página no marcador /Type /Page', pagesIn(pdfText) === 1, String(pagesIn(pdfText)))
check('pdf: buildKitPdf continua devolvendo bytes válidos (compat)', (() => { const b = buildKitPdf(docLongo, {}); const t = Buffer.from(b).toString('latin1'); return b instanceof Uint8Array && t.startsWith('%PDF') && t.trimEnd().endsWith('%%EOF') })())

// 5. Acentos funcionam (Latin-1 de verdade) e palavras não quebram.
check('pdf: acentos saem certos (não viram ÃŠ)', pdfText.includes('EXPERIÊNCIA') && pdfText.includes('São Paulo') && pdfText.includes('Épsilon') && !pdfText.includes('ÃŠ') && !pdfText.includes('Ã©'), pdfText.slice(pdfText.indexOf('stream'), pdfText.indexOf('stream') + 200))
check('pdf: palavra longa não é quebrada no meio', pdfText.includes('Desenvolvedora'), 'Desenvolvedora não aparece inteira')

// 6. Documento longo demais: não cabe nem no piso — devolve 2+ páginas
// com overflow explícito (nunca silencioso).
const huge = { ...docLongo, sections: [...docLongo.sections, ...Array.from({ length: 6 }, (_, i) => ({ title: `Experiência ${i}`, kind: 'exp', entries: Array.from({ length: 3 }, (_, j) => ({ title: `Cargo ${j}`, dates: '2020–2021', desc: ['Fez coisas importantes no time de produto com Java e Spring Boot.', 'Outra entrega relevante com testes e deploy contínuo.'], skills: ['Java'] })) }))] }
const infoHuge = buildKitPdfInfo(huge, {})
check('pdf: documento enorme não cabe — overflow explícito com contagem', infoHuge.pages >= 2 && infoHuge.overflow === true && infoHuge.overflowLines > 0, JSON.stringify({ pages: infoHuge.pages, overflow: infoHuge.overflow, overflowLines: infoHuge.overflowLines, scale: infoHuge.scale }))
check('pdf: documento enorme mantém o piso de 9pt (não encolhe além)', infoHuge.scale === 0.9, String(infoHuge.scale))

// 7. Cache: a versão da organização entra no hash — kits antigos são
// regenerados organizados em vez de servidos do cache.
const h1 = await contentHash({ title: 'Dev', description: JOB }, RESUME_LONGO)
const h2 = await contentHash({ title: 'Dev', description: JOB }, RESUME_LONGO)
const h3 = await contentHash({ title: 'Dev', description: JOB + ' extra' }, RESUME_LONGO)
check('cache: hash estável e sensível à vaga', h1 === h2 && h1 !== h3 && h1.length === 64, h1)
check('cache: kit.js inclui a versão da organização no hash', /organize:\$\{ORGANIZE_VERSION\}/.test(file('lib/kit.js')) && /ORGANIZE_VERSION/.test(file('lib/kit.js')))
check('cache: organize.js exporta ORGANIZE_VERSION', /export const ORGANIZE_VERSION/.test(file('lib/organize.js')))

// 8. Fiação: generateKit organiza, impõe uma página e registra o resultado.
const gen = file('lib/generate-kit.js')
check('fiação: generateKit importa organizeDoc e buildKitPdfInfo', /organizeDoc/.test(gen) && /buildKitPdfInfo/.test(gen))
check('fiação: generateKit registra pdfPages e organized no checklist', /checklist\.pdfPages = pdfPages/.test(gen) && /checklist\.organized = organized\.organized/.test(gen))
check('fiação: generateKit marca pdfOverflow e avisa quando não cabe', /checklist\.pdfOverflow = true/.test(gen) && /não coube em uma página/.test(gen))
check('fiação: falha da organização não trava o kit (usa o tailor)', /hasAi \? await organizeDoc/.test(gen) && /organized\.warning/.test(gen))
check('fiação: e-mail continua usando buildKitPdf (bytes, compat)', /buildKitPdf\(tailor\(resume/.test(file('functions/api/email/send.js')))

// 9. PDF do navegador (fallback): também tenta caber numa página.
const cv = file('src/cvPdf.js')
check('fiação: cvPdf tenta escalas até caber numa página', /FIT_SCALES = \[1, 0\.95, 0\.9\]/.test(cv) && /getNumberOfPages\(\) <= 1/.test(cv))
check('fiação: cvPdf devolve a contagem de páginas', /pages: pdf\.getNumberOfPages\(\)/.test(cv))
check('fiação: cvPdf respeita o piso de 9pt', /MIN_BODY_PT = 9/.test(cv))

console.log(failures === 0 ? 'todas as asserções passaram' : `${failures} asserção(ões) falharam`)
process.exit(failures ? 1 : 0)
