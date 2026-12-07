// Gera o zip da extensão para a Chrome Web Store / Edge Add-ons.
// Uso: npm run ext:store -- --domain app.seudominio.com.br --version 1.0.0
//   --domain   domínio do painel hospedado (substitui localhost na ponte). Obrigatório para a loja.
//   --version  versão publicada (precisa ser maior que a anterior a cada envio).
//   --keep-localhost  mantém a ponte com localhost (só para testes).
//   --out / --name    pasta e nome do zip (o build do site usa public/downloads).
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { deflateRawSync } from 'node:zlib'

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true])
  return acc
}, []))

const SRC = 'extension'
const SKIP = new Set(['README.md', 'STORE.md']) // docs fora do pacote da loja
const manifest = JSON.parse(readFileSync(join(SRC, 'manifest.json'), 'utf8'))

if (args.version) {
  if (!/^\d+(\.\d+){0,3}$/.test(args.version)) throw new Error('--version deve ser como 1.0.0')
  manifest.version = args.version
}
const bridge = manifest.content_scripts.find((c) => c.js.includes('content/bridge.js'))
if (args.domain) {
  const d = String(args.domain).replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d)) throw new Error('--domain inválido')
  bridge.matches = [...new Set([`https://${d}/*`, ...(args["keep-localhost"] ? bridge.matches : [])])]
} else if (!args['keep-localhost']) {
  console.warn('⚠  Sem --domain: o pacote mantém só localhost e não serve para usuários da loja.')
}

// ---- zip mínimo (deflate) sem dependências ----
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

const files = walk(SRC)
  .filter((p) => !SKIP.has(relative(SRC, p)))
  .map((p) => {
    const name = relative(SRC, p).split(sep).join('/')
    const data = name === 'manifest.json' ? Buffer.from(JSON.stringify(manifest, null, 2)) : readFileSync(p)
    return { name, data }
  })

const now = new Date()
const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)
const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
const local = [], central = []
let offset = 0
for (const f of files) {
  const nameBuf = Buffer.from(f.name)
  const comp = deflateRawSync(f.data, { level: 9 })
  const crc = crc32(f.data)
  const h = Buffer.alloc(30)
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8)
  h.writeUInt16LE(dosTime, 10); h.writeUInt16LE(dosDate, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(f.data.length, 22)
  h.writeUInt16LE(nameBuf.length, 26); h.writeUInt16LE(0, 28)
  local.push(h, nameBuf, comp)
  const c = Buffer.alloc(46)
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10)
  c.writeUInt16LE(dosTime, 12); c.writeUInt16LE(dosDate, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(f.data.length, 24)
  c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(offset, 42)
  central.push(c, nameBuf)
  offset += 30 + nameBuf.length + comp.length
}
const cd = Buffer.concat(central)
const end = Buffer.alloc(22)
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10)
end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16)

const outDir = args.out ? String(args.out) : 'store'
mkdirSync(outDir, { recursive: true })
const out = join(outDir, args.name ? String(args.name) : `me-recruta-extension-${manifest.version}.zip`)
writeFileSync(out, Buffer.concat([...local, cd, end]))
console.log(`✓ ${out} (${files.length} arquivos) — ponte: ${bridge.matches.join(', ')}`)
