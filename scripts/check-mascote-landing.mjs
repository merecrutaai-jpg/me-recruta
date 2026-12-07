// Verificação da página inicial pública e do mascote Pipo (pedido da Karolaine, 07/12/2026).
// Roda com `node scripts/check-mascote-landing.mjs`. Não precisa de navegador nem
// de rede: confere as imagens do Pipo, a Landing antes do login e cada aparição
// do mascote no sistema. O Pipo-viva (comemorando com o check verde) é o mascote
// principal e vai no hero da Landing; o Pipo-oi fica no login e o Pipo-hero
// (voando com o currículo) é secundário — como funciona e kit pronto.
// Nota: as imagens vão embutidas como data URI em src/mascote.js porque o envio
// pelo conector do GitHub não aceita arquivos binários (public/mascote/*.webp
// seria o ideal, mas o push rejeita binário — ver PR #8, icon128.png).
import { readFileSync, existsSync } from 'node:fs'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

// 1. Mascote: módulo com as 3 imagens embutidas (webp base64)
check('mascote: src/mascote.js existe', existsSync(new URL('../src/mascote.js', import.meta.url)))
const mascote = file('src/mascote.js')
check('mascote: exporta PIPO com viva, hero e oi', /export const PIPO = \{/.test(mascote) && /viva: 'data:image\/webp;base64,/.test(mascote) && /hero: 'data:image\/webp;base64,/.test(mascote) && /oi: 'data:image\/webp;base64,/.test(mascote))
check('mascote: imagens têm conteúdo (base64 não vazio)', (mascote.match(/data:image\/webp;base64,[A-Za-z0-9+/=]{1000,}/g) || []).length === 3)

// 2. Landing: página inicial pública antes do login
check('Landing: src/Landing.jsx existe', existsSync(new URL('../src/Landing.jsx', import.meta.url)))
const landing = file('src/Landing.jsx')
check('Landing: importa PIPO de ./mascote', /import \{ PIPO \} from '\.\/mascote'/.test(landing))
check('Landing: hero com Pipo-viva (mascote principal)', /PIPO\.viva/.test(landing) && /Seu currículo voando para as vagas certas/.test(landing))
check('Landing: Pipo-hero como secundário no como funciona', /PIPO\.hero/.test(landing) && /Como funciona/.test(landing))
check('Landing: 3 passos (currículo → fila → kit)', /Cadastre seu currículo/.test(landing) && /Monte a fila de vagas/.test(landing) && /Candidate-se com o kit/.test(landing))
check('Landing: botões Entrar e Criar conta', /onEnter/.test(landing) && /onCreate/.test(landing) && /Criar conta grátis/.test(landing))
check('Landing: gratuito + LGPD (dados seus, sem inventar)', /Grátis/.test(landing) && /seus dados são seus/i.test(landing) && /Nunca pedimos as senhas/.test(landing))
check('Landing: plataformas citadas', /LinkedIn/.test(landing) && /Catho/.test(landing) && /Gupy/.test(landing) && /Indeed/.test(landing) && /Sólides/.test(landing))
check('Landing: rodapé com CNPJ, contato e privacidade', /61\.012\.683\/0001-91/.test(landing) && /merecrutaai@gmail\.com/.test(landing) && /privacidade\.html/.test(landing))

// 3. Root: Landing para quem não tem sessão, Auth preservado
const root = file('src/Root.jsx')
check('Root: importa Landing', /import Landing from '\.\/Landing'/.test(root))
check('Root: sem sessão mostra Landing com Entrar/Criar', /<Landing onEnter=\{\(\) => setAuthMode\('entrar'\)\} onCreate=\{\(\) => setAuthMode\('criar'\)\} \/>/.test(root))
check('Root: Auth abre no modo escolhido com volta', /<Auth key=\{authMode\} initialMode=\{authMode\} onBack=\{\(\) => setAuthMode\(null\)\} \/>/.test(root))
check('Root: recuperação de senha intacta (não passa pela Landing)', /recovery\) page = <Auth initialMode="nova-senha"/.test(root))
check('Root: com sessão continua abrindo o App', /else page = <App key=\{userId\}/.test(root))

// 4. Auth: Pipo-oi acenando com fala
const auth = file('src/Auth.jsx')
check('Auth: importa PIPO', /import \{ PIPO \} from '\.\/mascote'/.test(auth))
check('Auth: Pipo-oi acenando acima do formulário', /PIPO\.oi/.test(auth) && /Oi! Eu sou o Pipo/.test(auth))
check('Auth: botão voltar para a página inicial', /onBack/.test(auth) && /Voltar para a página inicial/.test(auth))

// 5. Fila vazia: Pipo-viva comemorando
const aq = file('src/ApplyQueue.jsx')
check('Fila: importa PIPO', /import \{ PIPO \} from '\.\/mascote'/.test(aq))
check('Fila: fila vazia com Pipo-viva', /PIPO\.viva/.test(aq) && /A fila está vazia — que tal mandar o Pipo voar com seu currículo\?/.test(aq))

// 6. Kit pronto: dica do Pipo com Pipo-hero
const kit = file('src/JobKit.jsx')
check('Kit: importa PIPO', /import \{ PIPO \} from '\.\/mascote'/.test(kit))
check('Kit: dica do Pipo quando o kit está pronto', /PIPO\.hero/.test(kit) && /Kit pronto!/.test(kit) && /É só baixar, copiar e enviar/.test(kit))

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-mascote-landing: tudo certo')
process.exit(failures ? 1 : 0)
