// scripts/check-functions-imports.mjs
// Resolve cada import relativo de functions/ e lib/ no sistema de arquivos
// e falha se algum não existir — o `npm run build` só compila o Vite, não
// as Pages Functions, então um import quebrado aqui só aparecia no deploy.
// (Em 07/12/2026, functions/api/queue.js importava '../../../lib/ai.js',
// que sai da raiz do repo; todos os builds da main falhavam no Cloudflare
// Pages com "Could not resolve ../../../lib/ai.js" e a produção ficou presa
// no commit da Fase 2.)
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname, resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const files = []
const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (extname(p) === '.js') files.push(p) } }
walk(join(root, 'functions'))
walk(join(root, 'lib'))
const IMPORT_RE = /import\s+(?:[^'"]+\s+from\s+)?['"](\.[^'"]+)['"]/g
let bad = 0, checked = 0
// Um import pode apontar para um arquivo sem extensão ou para um diretório;
// tenta o caminho exato, depois + '.js' e + '/index.js', como o bundler faz.
const resolves = (target) => existsSync(target) || existsSync(target + '.js') || existsSync(join(target, 'index.js'))
for (const f of files) {
  for (const m of readFileSync(f, 'utf8').matchAll(IMPORT_RE)) {
    checked++
    const target = resolve(dirname(f), m[1])
    if (!resolves(target)) { console.log(`falta  ${f.replace(root + '/', '')} -> ${m[1]}`); bad++ }
    else console.log(`ok     ${f.replace(root + '/', '')} -> ${m[1]}`)
  }
}
console.log(`\ncheck-functions-imports: ${checked - bad}/${checked} imports resolvem.`)
if (bad) { console.log('ERRO: há imports que não resolvem — o build das Functions falharia.'); process.exit(1) }
