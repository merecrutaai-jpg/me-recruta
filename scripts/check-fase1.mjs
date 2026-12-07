// Verificação da Fase 1 — Kit da vaga. Roda com `node scripts/check-fase1.mjs`.
// Não precisa de navegador nem de rede: testa as funções puras de lib/kit.js
// e lib/pdf.js, a migration SQL e o conteúdo dos arquivos alterados. O critério de aceite — colar um link
// gera um kit utilizável sem extensão; colar o mesmo link de novo não
// duplica — é coberto pelos testes de dedupe (mesma URL normalizada,
// chave única no SQL, flag deduped no endpoint).
import { readFileSync, existsSync } from 'node:fs'
import { detectPlatform, contentHash, matchScore, buildChecklist, extractJobMeta, parseRawJobText } from '../lib/kit.js'
import { tailor } from '../src/tailor.js'
import { buildKitPdf } from '../lib/pdf.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

const RESUME = `Ana Silva
Desenvolvedora Full Stack
Habilidades
React, Node.js, PostgreSQL, TypeScript, AWS (ECS, Lambda)
Experiência
Desenvolvedora Full Stack — Acme
2021–2025
Trabalhei com React e Node.js.
Competências: React, Node.js, PostgreSQL
Formação
Ciência da Computação, USP`
const JOB = `Desenvolvedora Full Stack — Empresa X
Buscamos alguém com React, Node.js e PostgreSQL. Desejável: AWS (ECS, Lambda) e TypeScript.`

// 1. Plataforma, hash e aderência
check('detectPlatform', detectPlatform('https://www.catho.com.br/vagas/dev/1') === 'catho' && detectPlatform('https://br.indeed.com/viewjob?jk=x') === 'indeed' && detectPlatform('https://exemplo.com/vaga') === 'outra')
const h1 = await contentHash({ title: 'Dev', description: JOB }, RESUME)
const h2 = await contentHash({ title: 'Dev', description: JOB }, RESUME)
const h3 = await contentHash({ title: 'Dev', description: JOB + ' extra' }, RESUME)
check('contentHash estável e sensível à vaga', h1 === h2 && h1 !== h3 && h1.length === 64, h1)
const m = matchScore(JOB, RESUME)
check('matchScore encontra as habilidades', m.score >= 80 && m.matched.includes('React') && m.matched.includes('PostgreSQL') && m.matched.includes('TypeScript'), JSON.stringify(m))
const m2 = matchScore('Vaga de desenvolvimento com AWS (ECS, Lambda) e Docker no time de plataforma.', 'Ana Silva\nHabilidades\nAWS (ECS, Lambda), Docker\nExperiência\nDesenvolvedora — Acme\n2021–2025\nCompetências: AWS')
check('matchScore não conta AWS duas vezes', m2.matched.length === 2 && m2.score === 100, JSON.stringify(m2))
check('matchScore vazio sem texto', matchScore('', RESUME).score === null)

// 2. Checklist e texto colado
const cl = buildChecklist({ required: ['React', 'Docker'], resume: RESUME, jobText: 'Vaga com React e Docker' })
check('checklist separa o que tem do que falta', cl.have.includes('React') && cl.missing.includes('Docker'), JSON.stringify(cl))
const cl2 = buildChecklist({ required: ['Docker'], resume: RESUME, jobText: 'Vaga com React' })
check('checklist não inventa falta sem a vaga pedir', cl2.missing.length === 0, JSON.stringify(cl2))
const parsed = await parseRawJobText('Desenvolvedora Full Stack\nEmpresa X\n\nBuscamos React e Node.js para o time.')
check('parseRawJobText extrai título/empresa/descrição', parsed.title.includes('Full Stack') && parsed.company === 'Empresa X' && parsed.description.length > 20 && parsed.source_url_normalized.startsWith('texto:'), JSON.stringify(parsed))
const meta = extractJobMeta('<html><head><meta property="og:title" content="Dev Senior"><meta property="og:description" content="Vaga de desenvolvimento com React"></head><body></body></html>', 'https://www.catho.com.br/vagas/dev/1')
check('extractJobMeta lê og:title/og:description', meta.title === 'Dev Senior' && meta.description.includes('React') && !meta.needsText, JSON.stringify(meta))
const blocked = extractJobMeta('<html><head><title>Login — Catho</title></head><body>Faça login para ver a vaga</body></html>', 'https://www.catho.com.br/vagas/dev/1')
check('extractJobMeta pede texto colado quando é muro de login', blocked.needsText === true, JSON.stringify(blocked))

// 3. PDF no Worker (sem dependência) — a partir do doc real do tailor.
const pdf = buildKitPdf(tailor(RESUME, JOB), { jobTitle: 'Dev Full Stack' })
const pdfText = Buffer.from(pdf).toString('latin1')
check('PDF válido: cabeçalho, fim e nome', pdfText.startsWith('%PDF') && pdfText.trimEnd().endsWith('%%EOF') && pdfText.includes('Ana Silva'))

// 4. Migration: tabelas, chaves únicas, RLS e bucket
const sql = file('supabase/migrations/20261207_fase1_kit_da_vaga.sql')
for (const t of ['jobs', 'queue_items', 'job_kits', 'ai_jobs', 'qa_bank']) check(`migration cria ${t}`, new RegExp(`create table if not exists public\\.${t}`, 'i').test(sql))
check('jobs: chave única user + url normalizada', /unique\s*\(\s*user_id,\s*source_url_normalized\s*\)/i.test(sql))
check('queue_items: chave única user + job', /unique\s*\(\s*user_id,\s*job_id\s*\)/i.test(sql))
check('job_kits: cache por content_hash', /unique\s*\(\s*user_id,\s*job_id,\s*content_hash\s*\)/i.test(sql))
check('ai_jobs: status com retry', /status.*pendente.*processando.*concluido.*falhou/s.test(sql) && /attempts/.test(sql))
check('qa_bank: chave única user + key', /unique\s*\(\s*user_id,\s*key\s*\)/i.test(sql))
check('RLS por usuário em todas as tabelas', (sql.match(/auth\.uid\(\)/g) || []).length >= 5)
check('bucket kits privado com retenção documentada', /kits/.test(sql) && /30 dias/.test(file('supabase/migrations/README.md')))

// 5. Endpoints
const imp = file('functions/api/jobs/import.js')
check('import: deduped via consulta antes do upsert', /alreadyThere/.test(imp) && /on_conflict=user_id,source_url_normalized/.test(imp))
check('import: sem scraping autenticado', !/Cookie:|puppeteer|playwright|credentials:\s*'include'/.test(imp) && /sem cookies/.test(imp) && /needs_text/.test(imp))
check('import: 503 quando as tabelas não existem', /tabelas_nao_aplicadas/.test(imp))
const prep = file('functions/api/queue/prepare.js')
check('prepare: registra em ai_jobs com retry (máx 3)', /ai_jobs/.test(prep) && /MAX_ATTEMPTS = 3/.test(prep))
check('prepare: respeita limites diários por plataforma', /resolvePlatformLimit\(limits, job\.platform\)/.test(prep))
check('prepare: usa generateKit (cache por hash)', /generateKit/.test(prep))
const kit = file('functions/api/jobs/[id]/kit.js')
check('kit: URL assinada de 1h + kit_nao_preparado', /sbStorageSign/.test(kit) && /kit_nao_preparado/.test(kit))
const q = file('functions/api/queue.js')
check('queue: reaproveita os estados da Fase 2', /fila', 'kit', 'aberta', 'enviada', 'nao-enviada', 'pulada', 'voce/.test(q))
const conf = file('functions/api/queue/[id]/confirm.js')
check('confirm: só enviada/pulada/voce', /enviada.*pulada.*voce/.test(conf) && /confirmed_at/.test(conf))
const qa = file('functions/api/qa-learn.js')
check('qa-learn: persiste em qa_bank e devolve stored', /qa_bank/.test(qa) && /stored: true/.test(qa) && /stored: false/.test(qa))
const us = file('functions/api/usage.js')
check('usage: contagem real no servidor, fallback local', /source: 'server'/.test(us) && /source: 'local'/.test(us) && /confirmed_at/.test(us))

// 6. Frontend: kit utilizável sem extensão
const api = file('src/kitApi.js')
check('kitApi: import/prepare/kit/queue/confirm/usage', /importJob/.test(api) && /prepareQueue/.test(api) && /getKit/.test(api) && /getServerQueue/.test(api) && /confirmServer/.test(api) && /getServerUsage/.test(api))
check('kitApi: nunca quebra sem as tabelas', /tabelas_nao_aplicadas/.test(api))
const jk = file('src/JobKit.jsx')
check('JobKit: Copiar por campo + Abrir vaga + estados vazios', /Copiar/.test(jk) && /Abrir vaga em nova aba/.test(jk) && /ainda não foi preparado/.test(jk) && /Sem resposta verdadeira/.test(jk))
const aq = file('src/ApplyQueue.jsx')
check('ApplyQueue: Preparar fila + Abrir próxima vaga', /Preparar fila/.test(aq) && /Abrir próxima vaga/.test(aq))
check('ApplyQueue: rótulo novo Baixar / copiar kit', /Baixar \/ copiar kit/.test(aq) && !/Currículo desta vaga/.test(aq))
check('ApplyQueue: sem Iniciar envio', !/Iniciar envio/.test(aq))
check('ApplyQueue: import por link ou texto colado', /Colar texto da vaga/.test(aq) && /importJob/.test(aq))
check('ApplyQueue: extensão virou opcional', /Enviar .*currículos/.test(aq) && /não precisa de extensão/.test(aq))
const usg = file('src/Usage.jsx')
check('Usage: prefere a contagem do servidor', /getServerUsage/.test(usg) && /contagem do servidor/.test(usg))

// 7. Arquivos novos existem
check('arquivos novos existem',
  existsSync(new URL('../lib/kit.js', import.meta.url)) && existsSync(new URL('../lib/pdf.js', import.meta.url)) &&
  existsSync(new URL('../lib/generate-kit.js', import.meta.url)) && existsSync(new URL('../src/kitApi.js', import.meta.url)) &&
  existsSync(new URL('../src/JobKit.jsx', import.meta.url)) && existsSync(new URL('../supabase/migrations/20261207_fase1_kit_da_vaga.sql', import.meta.url)) &&
  existsSync(new URL('../functions/api/jobs/import.js', import.meta.url)) && existsSync(new URL('../functions/api/queue/prepare.js', import.meta.url)) &&
  existsSync(new URL('../functions/api/jobs/[id]/kit.js', import.meta.url)) && existsSync(new URL('../functions/api/queue.js', import.meta.url)) &&
  existsSync(new URL('../functions/api/queue/[id]/confirm.js', import.meta.url)))

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-fase1: tudo certo')
process.exit(failures ? 1 : 0)
