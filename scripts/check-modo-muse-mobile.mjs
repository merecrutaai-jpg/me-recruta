// Verificação do Modo Muse no celular (08/12/2026).
// Roda com `node scripts/check-modo-muse-mobile.mjs`. Não precisa de
// navegador nem de rede: testa a detecção de celular/PWA em
// src/isMobileApp.js, o prompt diário em src/queue.js e o conteúdo dos
// arquivos alterados.
//
// O que a feature promete: no celular ou com o app instalado, nenhuma aba
// pede instalação da extensão; no lugar, o Painel mostra o botão "Utilize
// no modo Muse", que abre o painel do Modo Muse (aba Candidaturas) com o
// prompt diário pronto para enviar ao Muse pelo compartilhamento do sistema
// (Web Share API — o Muse deixa o texto no composer pronto para enviar) ou,
// sem compartilhamento, para copiar e colar no chat com o Muse. No desktop
// web, tudo continua como antes — o pedido de extensão só some no modo
// aplicativo/celular. O fluxo de envio não muda.
//
// Negativos incluídos: desktop não é celular; tela de toque larga não é
// celular; sem window não há detecção; o prompt não traz dado pessoal
// (nada de e-mail); nenhum deep link do Muse foi inventado; com extensão
// instalada, o botão do modo não aparece no lugar do automático.
import { readFileSync, existsSync } from 'node:fs'
import { isMobileApp } from '../src/isMobileApp.js'
import { MUSE_DAILY_PROMPT, canSharePrompt, museSendable, startMuseRound, confirmMuseSent } from '../src/queue.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

const aq = file('src/ApplyQueue.jsx')
const appJsx = file('src/App.jsx')
const rootJsx = file('src/Root.jsx')
const marketJsx = file('src/Market.jsx')
const promptJsx = file('src/MuseDailyPrompt.jsx')
const allSrc = ['src/App.jsx', 'src/ApplyQueue.jsx', 'src/Market.jsx', 'src/MuseDailyPrompt.jsx', 'src/Root.jsx', 'src/queue.js', 'src/isMobileApp.js'].map(file).join('\n')

// Ambiente falso para testar a detecção sem navegador.
const env = ({ ua = '', standalone = false, userAgentDataMobile = undefined, displayStandalone = false, coarse = false, narrow = false } = {}) => ({
  navigator: { userAgent: ua, standalone, ...(userAgentDataMobile === undefined ? {} : { userAgentData: { mobile: userAgentDataMobile } }) },
  matchMedia: (q) => ({ matches: (q === '(display-mode: standalone)' && displayStandalone) || (q === '(pointer: coarse)' && coarse) || (q === '(max-width: 768px)' && narrow) }),
})
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'

// 1. Detecção de modo aplicativo/celular.
check('detecção: PWA instalado (display-mode standalone) é celular', isMobileApp(env({ ua: DESKTOP_UA, displayStandalone: true })) === true)
check('detecção: navigator.standalone (iOS instalado) é celular', isMobileApp(env({ ua: IPHONE_UA, standalone: true })) === true)
check('detecção: user agent Android é celular', isMobileApp(env({ ua: ANDROID_UA })) === true)
check('detecção: user agent iPhone é celular', isMobileApp(env({ ua: IPHONE_UA })) === true)
check('detecção: userAgentData.mobile é celular', isMobileApp(env({ ua: DESKTOP_UA, userAgentDataMobile: true })) === true)
check('detecção: toque + viewport estreita é celular', isMobileApp(env({ ua: DESKTOP_UA, coarse: true, narrow: true })) === true)
check('detecção: desktop não é celular (negativo)', isMobileApp(env({ ua: DESKTOP_UA })) === false)
check('detecção: tela de toque larga não é celular (negativo)', isMobileApp(env({ ua: DESKTOP_UA, coarse: true, narrow: false })) === false)
check('detecção: viewport estreita sem toque não é celular (negativo)', isMobileApp(env({ ua: DESKTOP_UA, coarse: false, narrow: true })) === false)
check('detecção: sem window não há detecção (negativo)', isMobileApp(undefined) === false)

// 2. Supressão dos pedidos de extensão no celular/modo aplicativo.
check('supressão: banner do topo só sem celular', /\{session && !recovery && !isMobileApp\(\) && <ExtensionBanner \/>/.test(rootJsx))
check('supressão: Root importa isMobileApp', /import \{ isMobileApp \} from '\.\/isMobileApp'/.test(rootJsx))
check('supressão: cartão "Instale a extensão" do Painel só no desktop', /\) : isMobileApp\(\) \? \(/.test(appJsx) && /Instale a extensão Me Recruta/.test(appJsx))
check('supressão: Mercado só mostra InstallExtension sem celular', /\{!isMobileApp\(\) && <div className="mt-3"><InstallExtension \/>/.test(marketJsx))
check('supressão: texto "Instale a extensão para detectar o login" só no desktop', /isMobileApp\(\) \? 'Login conferido ao enviar com o Muse' : 'Instale a extensão para detectar o login'/.test(appJsx))

// 3. Botão "Utilize no modo Muse" no celular.
check('botão: "Utilize no modo Muse" presente no Painel', /Utilize no modo Muse/.test(appJsx))
check('botão: só no ramo sem extensão e com celular', /\) : isMobileApp\(\) \? \([\s\S]*?Utilize no modo Muse/.test(appJsx))
check('botão: abre a aba Candidaturas (painel do Modo Muse)', /onClick=\{\(\) => goTo\('Candidaturas'\)\}[\s\S]*?Utilize no modo Muse|Utilize no modo Muse[\s\S]*?goTo\('Candidaturas'\)/.test(appJsx) && /onClick=\{\(\) => goTo\('Candidaturas'\)\}/.test(appJsx))
check('botão: explica que no celular não precisa da extensão', /no celular não precisa instalar a extensão/.test(appJsx))

// 4. Prompt diário (constante única em queue.js).
check('prompt: constante MUSE_DAILY_PROMPT exportada em queue.js', typeof MUSE_DAILY_PROMPT === 'string' && MUSE_DAILY_PROMPT.length > 200)
check('prompt: cita o Me Recruta', /me-recruta\.pages\.dev/.test(MUSE_DAILY_PROMPT))
check('prompt: traz o link completo e clicável do Me Recruta na primeira frase', /Use o Me Recruta \(https:\/\/me-recruta\.pages\.dev\/\)/.test(MUSE_DAILY_PROMPT))
check('prompt: manda entrar nas 6 plataformas', ['LinkedIn', 'Catho', 'Gupy', 'Indeed', 'Sólides', 'Glassdoor'].every((p) => MUSE_DAILY_PROMPT.includes(p)), MUSE_DAILY_PROMPT.slice(0, 200))
check('prompt: cargos de foco, só remoto, Brasil', /cargos de foco/.test(MUSE_DAILY_PROMPT) && /só remotas no Brasil/.test(MUSE_DAILY_PROMPT))
check('prompt: preparar a fila e enviar com a ajuda do Muse', /prepare a fila para gerar os kits/.test(MUSE_DAILY_PROMPT) && /envie os currículos com a ajuda do Muse/.test(MUSE_DAILY_PROMPT))
check('prompt: marcar como enviada só após confirmação no site', /marcando cada vaga como enviada só depois de confirmar o envio no site da plataforma/.test(MUSE_DAILY_PROMPT))
check('prompt: repetir todos os dias', /Repita isso todos os dias/.test(MUSE_DAILY_PROMPT))
check('prompt: nunca a vaga fictícia de teste', /nunca envie a vaga fictícia de teste/i.test(MUSE_DAILY_PROMPT))
check('prompt: nunca inventar dados', /nunca invente dados ou competências/.test(MUSE_DAILY_PROMPT))
check('prompt: inglês básico a intermediário, nunca Avançado/C1/Duolingo', /básico a intermediário/.test(MUSE_DAILY_PROMPT) && /nunca responda Avançado, C1 nem cite Duolingo/.test(MUSE_DAILY_PROMPT))
check('prompt: pretensão R$ 15.000 e piso R$ 6.000', /R\$ 15\.000/.test(MUSE_DAILY_PROMPT) && /acima de R\$ 6\.000/.test(MUSE_DAILY_PROMPT))
check('prompt: parar em teste/verificação/pergunta sem resposta', /se a vaga pedir teste ou verificação, ou tiver pergunta sem resposta no kit ou no banco, pare a vaga/.test(MUSE_DAILY_PROMPT))
check('prompt: sem dado pessoal, nada de e-mail (negativo)', !/@/.test(MUSE_DAILY_PROMPT))
check('prompt: uma única constante guarda o texto-base (definida 1x; o componente resolve a variante com museDailyPrompt(prefs))', (file('src/queue.js').match(/export const MUSE_DAILY_PROMPT = `/g) || []).length === 1 && /import \{ museDailyPrompt, canSharePrompt \} from '\.\/queue'/.test(promptJsx) && /const text = museDailyPrompt\(prefs\)/.test(promptJsx))

// 5. Componente do prompt (compartilhar + copiar; sem deep link inventado).
check('componente: MuseDailyPrompt renderiza o prompt e o botão de copiar', /\{text\}/.test(promptJsx) && /Copiar prompt/.test(promptJsx) && /Copiado!/.test(promptJsx))
check('componente: copiar usa a área de transferência', /navigator\.clipboard\.writeText\(text\)/.test(promptJsx))
check('componente: botão "Enviar para o Muse" existe e usa navigator.share com o prompt', /Enviar para o Muse/.test(promptJsx) && /navigator\.share\(\{ text \}\)/.test(promptJsx))
check('componente: compartilhar só aparece quando disponível (canSharePrompt)', /canSharePrompt\(undefined, text\)/.test(promptJsx) && /import \{ museDailyPrompt, canSharePrompt \} from '\.\/queue'/.test(promptJsx) && /\{shareable && \(/.test(promptJsx))
check('componente: botão de copiar mantido como alternativa ao compartilhar', /Enviar para o Muse/.test(promptJsx) && /Copiar prompt/.test(promptJsx))
check('componente: feedback após compartilhar, sem erro ao cancelar', /Aberto para enviar no Muse — é só tocar em enviar por lá\./.test(promptJsx) && /catch \{ \/\* cancelado ou falhou/.test(promptJsx))
check('componente: explica que nada é enviado sozinho', /nada é enviado sozinho/.test(promptJsx))
check('componente: sem compartilhamento, orienta a copiar e colar no chat com o Muse', /cole no chat com o Muse/.test(promptJsx))
check('componente: ApplyQueue renderiza o prompt no bloco sem extensão', /<MuseDailyPrompt prefs=\{prefs\} \/>/.test(aq) && /import MuseDailyPrompt from '\.\/MuseDailyPrompt'/.test(aq))
check('componente: nenhum deep link do Muse inventado (negativo)', !/muse:\/\//.test(allSrc))

// 5b. Disponibilidade do compartilhamento (canSharePrompt, puro em queue.js).
check('share: com share e canShare aceitando o texto, pode compartilhar', canSharePrompt({ share: () => {}, canShare: () => true }) === true)
check('share: com share e sem canShare, pode compartilhar', canSharePrompt({ share: () => {} }) === true)
check('share: com canShare recusando o texto, não pode (negativo)', canSharePrompt({ share: () => {}, canShare: () => false }) === false)
check('share: sem navigator.share, não pode (negativo)', canSharePrompt({}) === false)
check('share: share que não é função, não pode (negativo)', canSharePrompt({ share: 'não-função' }) === false)
check('share: sem navegador (Node), não pode (negativo)', canSharePrompt() === false)
check('share: canShare que lança exceção, não pode (negativo)', canSharePrompt({ share: () => {}, canShare: () => { throw new Error('x') } }) === false)

// 6. Desktop continua como antes.
check('desktop: ExtensionBanner continua no Root para quem entrou', /<ExtensionBanner \/>/.test(rootJsx) && /session && !recovery/.test(rootJsx))
check('desktop: InstallExtension continua no Painel e no Mercado', /<InstallExtension \/>/.test(appJsx) && /<InstallExtension \/>/.test(marketJsx))
check('desktop: texto da busca do Mercado sem extensão continua', /Sem a extensão, a busca roda pelo servidor/.test(marketJsx))

// 7. Fluxo de envio não muda.
check('envio: museSendable/startMuseRound/confirmMuseSent intactos em queue.js', typeof museSendable === 'function' && typeof startMuseRound === 'function' && typeof confirmMuseSent === 'function')
check('envio: ApplyQueue continua com o botão do modo e a confirmação do Muse', /Enviar com a ajuda do Muse/.test(aq) && /confirmMuse\(museCurrent\)/.test(aq))
check('envio: botão automático com extensão continua', /Enviar \$\{pending\.length\} currículo/.test(aq) && /\{ext\.installed \? \(/.test(aq))

check('arquivo do check existe', existsSync(new URL('../scripts/check-modo-muse-mobile.mjs', import.meta.url)))

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-modo-muse-mobile: tudo certo')
process.exit(failures ? 1 : 0)
