// Verificação da busca do Jobbol (09/12/2026). Roda com
// `node scripts/check-busca-jobbol.mjs`. Não precisa de navegador nem de
// rede: testa as funções puras e o conteúdo dos arquivos alterados.
//
// O problema: o Jobbol (jobbol.com.br) era a única plataforma de vagas
// pedida pela usuária que ainda não estava no Me Recruta.
//
// A correção (só busca — sem automação de envio): Jobbol registrado como
// plataforma manual (ready:false, como Sólides/Glassdoor), com link de
// busca no canal /home-office com ?cargo= (já filtra remoto), presença na
// lista de busca do Modo Muse (via navegador) e detecção de plataforma
// pela URL (queueItem, dedupe e vaga externa). O envio continua manual:
// abrir a vaga, kit, confirmação no app.
//
// Probe de 09/12/2026: o Jobbol bloqueia o datacenter (HTTP 403 + desafio
// Cloudflare "Just a moment..." em /, /busca e /pesquisa-vagas), como o
// Glassdoor em 07/12/2026 — por isso só a integração pelo navegador.
// Conferido por fetch no navegador: /busca?cargo=Seguranca&cidade=Brasilia
// devolve a página de resultados com os filtros refletidos;
// /home-office devolve só vagas remotas ("Modalidade Remota");
// /home-office?cargo=Desenvolvedor%20Full%20Stack devolve 2 vagas remotas
// de Desenvolvedor Full Stack Sênior. Login em /login ("Área do
// candidato", e-mail/senha). Não há API pública conhecida.
import { readFileSync } from 'node:fs'
import { PLATFORMS } from '../src/platforms.js'
import { AUTO_PLATFORMS } from '../src/autoApply.js'
import { searchLinks } from '../src/searchLinks.js'
import {
  platformFromUrl, queueItem, MUSE_SEARCH_PLATFORMS, MUSE_DAILY_PROMPT,
  museDailyPrompt, usageToday,
} from '../src/queue.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')
const aq = file('src/ApplyQueue.jsx')
const search = file('src/Search.jsx')
const usage = file('src/Usage.jsx')
const app = file('src/App.jsx')

// 1. Plataforma registrada (Plano).
{
  const byId = Object.fromEntries(PLATFORMS.map((p) => [p.id, p]))
  check('PLATFORMS: Jobbol registrado', !!byId.jobbol && byId.jobbol.name === 'Jobbol')
  check('PLATFORMS: login em jobbol.com.br/login', byId.jobbol?.loginUrl === 'https://www.jobbol.com.br/login')
  check('PLATFORMS: jobs no canal home-office', byId.jobbol?.jobsUrl === 'https://www.jobbol.com.br/home-office')
  check('PLATFORMS: agora são 7 plataformas', PLATFORMS.length === 7, PLATFORMS.map((p) => p.id).join(','))
}

// 2. Manual: ready:false, limite 5 (Configurações + Uso de hoje).
{
  const byId = Object.fromEntries(AUTO_PLATFORMS.map((p) => [p.id, p]))
  check('AUTO_PLATFORMS: Jobbol registrado', !!byId.jobbol)
  check('AUTO_PLATFORMS: Jobbol ready:false (só manual)', byId.jobbol?.ready === false)
  check('AUTO_PLATFORMS: Jobbol limite padrão 5', byId.jobbol?.limit === 5)
  check('AUTO_PLATFORMS: agora são 7 plataformas', AUTO_PLATFORMS.length === 7, AUTO_PLATFORMS.map((p) => p.id).join(','))
  check('Uso de hoje: linha manual existe para ready:false', /!r\.ready/.test(usage) && usage.includes('só manual'))
  check('Configurações: rótulo "só manual" vem de ready:false', app.includes('só manual — sem envio automático') && /p\.ready \? \(/.test(app))
}

// 3. Link de busca: canal /home-office com ?cargo= (remoto).
{
  const br = searchLinks('Engenheiro de Software', { city: 'Praia Grande', mode: 'remoto', easyApply: false })
  const jb = br.find((l) => l.id === 'jobbol')
  check('searchLinks: inclui Jobbol', !!jb)
  check('searchLinks: Jobbol em /home-office?cargo= codificado', jb?.url === 'https://www.jobbol.com.br/home-office?cargo=Engenheiro%20de%20Software', jb?.url || '')
  check('searchLinks: Jobbol sem cidade na URL (canal nacional)', !jb?.url.includes('Praia'))
  const pt = searchLinks('Engenheiro de Software', { city: 'Praia Grande', mode: 'remoto', easyApply: false, lusofono: true })
  const jbPt = pt.find((l) => l.id === 'jobbol')
  check('searchLinks: Jobbol igual com escopo lusófono (só Brasil)', jbPt?.url === jb?.url, jbPt?.url || '')
  check('searchLinks: agora são 7 links', br.length === 7, String(br.length))
}

// 4. Detecção de plataforma pela URL (fila, dedupe, vaga externa).
{
  check('platformFromUrl: home-office → jobbol', platformFromUrl('https://www.jobbol.com.br/home-office?cargo=Desenvolvedor') === 'jobbol')
  check('platformFromUrl: busca → jobbol', platformFromUrl('https://www.jobbol.com.br/busca?cargo=Seguranca&cidade=Brasilia') === 'jobbol')
  check('platformFromUrl: vaga → jobbol', platformFromUrl('https://www.jobbol.com.br/vaga/desenvolvedor-123') === 'jobbol')
  const it = queueItem({ url: 'https://www.jobbol.com.br/home-office', title: 'Desenvolvedor', company: 'Acme' })
  check('queueItem: plataforma jobbol pela URL', it.platform === 'jobbol' && it.status === 'fila')
}

// 5. Busca do Modo Muse: via navegador; só Gupy via servidor.
{
  const ids = MUSE_SEARCH_PLATFORMS.map((p) => p.id)
  check('MUSE_SEARCH_PLATFORMS: inclui Jobbol', ids.includes('jobbol'))
  check('MUSE_SEARCH_PLATFORMS: Jobbol via navegador', MUSE_SEARCH_PLATFORMS.find((p) => p.id === 'jobbol')?.via === 'navegador')
  check('MUSE_SEARCH_PLATFORMS: só Gupy via servidor', MUSE_SEARCH_PLATFORMS.filter((p) => p.via === 'servidor').map((p) => p.id).join(',') === 'gupy')
  check('MUSE_SEARCH_PLATFORMS: agora são 7', MUSE_SEARCH_PLATFORMS.length === 7, ids.join(','))
  check('MUSE_SEARCH_PLATFORMS: via navegador são 6', MUSE_SEARCH_PLATFORMS.filter((p) => p.via === 'navegador').length === 6)
}

// 6. Uso de hoje conta o Jobbol como manual (limite 5, 0 enviadas).
{
  const rows = usageToday({}).rows
  const jb = rows.find((r) => r.id === 'jobbol')
  check('usageToday: linha do Jobbol existe', !!jb)
  check('usageToday: Jobbol manual (ready false)', jb?.ready === false)
}

// 7. Fiação na interface: textos e prompt diário.
{
  check('ApplyQueue: "Como a busca é feita" cita Jobbol', /Como a busca é feita: Gupy via servidor; Catho, LinkedIn, Indeed, Sólides, Glassdoor e Jobbol pelo navegador/.test(aq))
  check('ApplyQueue: parágrafo lusófono cita Jobbol como só Brasil', aq.includes('Gupy, Catho, Sólides e Jobbol são plataformas brasileiras'))
  check('ApplyQueue: placeholder do link aceita Jobbol', aq.includes('Indeed, Glassdoor ou Jobbol'))
  check('Search: texto lusófono cita Jobbol como só Brasil', search.includes('Gupy, Catho, Sólides e Jobbol continuam só no Brasil'))
  check('Prompt diário: cita Jobbol entre as plataformas', MUSE_DAILY_PROMPT.includes('Sólides, Glassdoor e Jobbol'))
  check('Prompt diário lusófono: mantém Jobbol (base do texto)', museDailyPrompt({ lusofonoSearch: true }).includes('Sólides, Glassdoor e Jobbol'))
}

// 8. Jobbol NÃO aparece onde não deve: sem mercado, sem salários, sem automação.
{
  const ext = file('extension/background.js')
  const market = file('src/market.js')
  check('Extensão: sem automação do Jobbol', !/jobbol/i.test(ext))
  check('Mercado: sem busca Jobbol no servidor', !/jobbol/i.test(market))
  check('Perfil: análise continua com 6 plataformas (sem Jobbol)', !file('src/queue.js').includes("id: 'jobbol', home:"))
}

if (failures) { console.log(`\n${failures} FALHA(S)`); process.exit(1) }
console.log('\ncheck-busca-jobbol: todas as verificações passaram')
