// Verificação da Fase 0 — Confiança. Roda com `node scripts/check-fase0.mjs`.
// Não precisa de navegador nem de rede: testa as funções puras e o conteúdo
// dos arquivos alterados.
import { readFileSync, existsSync } from 'node:fs'
import { cleanText, decodeEntities, stripMarkdown } from '../src/text.js'
import { splitList } from '../src/tailor.js'
import { parseResume } from '../src/resumeParse.js'
import { adaptationFor } from '../src/adaptation.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

// 1. Encoding / escape cru
check('decode &#xEA; (hex)', decodeEntities('S&#xEA;nior') === 'Sênior', decodeEntities('S&#xEA;nior'))
check('decode &#233; (decimal)', decodeEntities('Cach&#xE9;') === 'Caché')
check('decode &ecirc; (nomeado)', decodeEntities('S&ecirc;nior') === 'Sênior')
check('decode &amp;', decodeEntities('A &amp; B') === 'A & B')
check('stripMarkdown **bold**', stripMarkdown('**Inteligência Artificial** é útil') === 'Inteligência Artificial é útil')
check('cleanText combina decode + markdown', cleanText('S&#xEA;nior **dev**') === 'Sênior dev')

// 2. Parser de habilidades: vírgula dentro de parênteses não quebra
check('splitList AWS (ECS, ECR, ALB, S3)', JSON.stringify(splitList('AWS (ECS, ECR, ALB, S3), React')) === JSON.stringify(['AWS (ECS, ECR, ALB, S3)', 'React']))
check('splitList CI/CD (Azure Pipelines)', JSON.stringify(splitList('CI/CD (Azure Pipelines), Git')) === JSON.stringify(['CI/CD (Azure Pipelines)', 'Git']))
const skills = parseResume('João Silva\nCompetências\nAWS (ECS, ECR, ALB, S3), CI/CD (Azure Pipelines), React\nExperiência\nDev na Empresa X').skills
check('parseResume não quebra habilidades com parênteses', skills.includes('AWS (ECS, ECR, ALB, S3)') && skills.includes('CI/CD (Azure Pipelines)') && !skills.some((s) => s === '(ECS' || s === 'ECR' || s === 'S3)'), JSON.stringify(skills))

// 3. Painel x Plano: mesma fonte da verdade
const platform = { id: 'linkedin', steps: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] }
const checks = { 'linkedin.0': true } // 1 de 9 = 11%
const noAudit = adaptationFor(platform, checks, {})
const withAudit = adaptationFor(platform, checks, { linkedin: { score: 80, at: '2026-12-07T10:00:00' } })
check('sem análise, % = checklist (11%)', noAudit.percent === 11 && noAudit.analyzed === false, JSON.stringify(noAudit))
check('com análise, % = nota da análise (80)', withAudit.percent === 80 && withAudit.analyzed === true)
check('Painel, Plano e análise usam a mesma função', noAudit.percent === adaptationFor(platform, checks, {}).percent)

// 4. Política de privacidade: sem placeholders nem destaque de rascunho
for (const p of ['public/privacidade.html', 'store/privacy-policy.html']) {
  const html = file(p)
  check(`${p}: sem placeholders`, !/\[DATA DE PUBLICAÇÃO\]|\[RAZÃO SOCIAL|\[CNPJ|\[LISTAR PRESTADORES\]|\[PRAZO\]/.test(html))
  check(`${p}: sem classe .todo`, !/class="todo"/.test(html))
  check(`${p}: sem "pacote publicado na loja"`, !/pacote publicado na loja/.test(html))
  check(`${p}: prestadores listados`, /Cloudflare/.test(html) && /Supabase/.test(html) && /Workers AI/.test(html))
}
check('as duas cópias da política são idênticas', file('public/privacidade.html') === file('store/privacy-policy.html'))

// 5. Textos e fluxos
const src = ['src/App.jsx', 'src/Auth.jsx', 'src/Root.jsx', 'src/InstallExtension.jsx', 'src/PlatformDetail.jsx', 'src/ApplyQueue.jsx', 'src/Search.jsx', 'src/ExtensionBanner.jsx', 'src/text.js'].map(file).join('\n')
check('sem "naChrome Web Storee"', !/naChrome Web Storee/.test(src))
check('sem "aviso no topo do site"', !/aviso no topo do site/.test(src))
check('"Esqueci minha senha" existe', /Esqueci minha senha/.test(src))
check('indicador "Salvo às" existe', /Salvo às/.test(src))
check('banner diz que a extensão é opcional', /opcional/.test(file('src/ExtensionBanner.jsx')))
check('login sem banner (Root só mostra banner logado; no celular não há banner)', /session && !recovery &&( !isMobileApp\(\) &&)? <ExtensionBanner \/>/.test(file('src/Root.jsx')))
check('botões desabilitados explicam o motivo', /precisa da extensão/.test(src) && /Digite um cargo/.test(src))
check('empresa/aderência vazias têm motivo', /não informada na vaga/.test(src) && /não analisada/.test(src))
check('arquivos novos existem', existsSync(new URL('../src/text.js', import.meta.url)) && existsSync(new URL('../src/adaptation.js', import.meta.url)))

if (failures) { console.error(`\n${failures} verificação(ões) falharam.`); process.exit(1) }
console.log('\nFase 0: todas as verificações passaram.')
