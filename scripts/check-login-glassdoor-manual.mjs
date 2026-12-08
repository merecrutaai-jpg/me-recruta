// Verificação da confirmação manual de login por plataforma (12/2026).
// Roda com `node scripts/check-login-glassdoor-manual.mjs`. Não precisa de
// navegador nem de rede: testa as funções puras em src/loginConfirm.js e o
// conteúdo dos arquivos alterados.
//
// O problema: o login do Glassdoor nunca é detectado — a extensão só vigia
// 5 plataformas (LOGIN_URL/ER_SITES em extension/background.js não têm
// glassdoor, e o manifest não tem content script para glassdoor.com), então
// `ext.status.glassdoor` nunca existe e o Painel mostra "Ainda não
// verificado" para sempre, mesmo depois de a pessoa entrar no Glassdoor.
//
// A correção: a própria pessoa confirma que está logada ("Já estou logada").
// A confirmação vive em `prefs.loginConfirmed` (plataforma → ISO da data) e
// persiste na conta pelo `useStored('er.prefs', ...)` — localStorage +
// tabela user_state, como o resto das preferências. Nenhuma tabela nova e
// nenhuma detecção por cookie inventada: o texto deixa claro que foi a
// pessoa quem confirmou, nunca a extensão.
//
// Regra de precedência: a confirmação manual só preenche a lacuna — quando
// a extensão NÃO sabe o status. Se ela sabe positivamente que não há login,
// o "Não logado" dela continua valendo. Sem extensão, a confirmação vale
// direto. O fluxo de envio não muda: nada aqui toca em museSendable,
// startMuseRound ou confirmMuseSent.
//
// Negativos incluídos: plataforma desconhecida não confirma; prefs inválido
// não quebra; valor não-string no banco não conta como confirmação; limpar
// uma plataforma não toca nas outras; limpar sem confirmação não faz nada.
import { readFileSync, existsSync } from 'node:fs'
import {
  loginConfirmedAt, isLoginConfirmed, confirmLogin, clearLoginConfirm, isKnownPlatform,
} from '../src/loginConfirm.js'
import { museSendable } from '../src/queue.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')
const FIXED = new Date('2026-12-08T12:00:00.000Z')

// 1. Leitura: sem confirmação, o status segue desconhecido.
check('sem prefs, nada confirmado', loginConfirmedAt(null, 'glassdoor') === '')
check('prefs vazio, nada confirmado', loginConfirmedAt({}, 'glassdoor') === '')
check('prefs sem loginConfirmed, nada confirmado', loginConfirmedAt({ city: 'Praia Grande' }, 'glassdoor') === '')
check('valor não-string não conta como confirmação', loginConfirmedAt({ loginConfirmed: { glassdoor: true } }, 'glassdoor') === '')
check('valor vazio não conta como confirmação', loginConfirmedAt({ loginConfirmed: { glassdoor: '  ' } }, 'glassdoor') === '')
check('isLoginConfirmed falso sem confirmação', isLoginConfirmed({}, 'glassdoor') === false)
check('glassdoor é plataforma conhecida', isKnownPlatform('glassdoor') === true)
check('plataforma inventada não é conhecida', isKnownPlatform('outra') === false)

// 2. Confirmar: grava a data, preserva o resto, só aquela plataforma.
const base = { city: 'Praia Grande', remote: 'sim' }
const confirmed = confirmLogin(base, 'glassdoor', FIXED)
check('confirmar glassdoor grava a data exata', loginConfirmedAt(confirmed, 'glassdoor') === '2026-12-08T12:00:00.000Z')
check('confirmar preserva os outros campos de prefs', confirmed.city === 'Praia Grande' && confirmed.remote === 'sim')
check('confirmar não toca nas outras plataformas', loginConfirmedAt(confirmed, 'linkedin') === '')
check('confirmar não muta o prefs original', loginConfirmedAt(base, 'glassdoor') === '')
check('isLoginConfirmed verdadeiro após confirmar', isLoginConfirmed(confirmed, 'glassdoor') === true)
const two = confirmLogin(confirmed, 'solides', FIXED)
check('segunda plataforma não apaga a primeira', loginConfirmedAt(two, 'glassdoor') === '2026-12-08T12:00:00.000Z' && loginConfirmedAt(two, 'solides') === '2026-12-08T12:00:00.000Z')
check('confirmar plataforma desconhecida não faz nada', confirmLogin(base, 'outra', FIXED) === base)
check('confirmar com prefs nulo não quebra', confirmLogin(null, 'glassdoor', FIXED) === null)
check('confirmar com data inválida usa a hora atual', /^\d{4}-\d{2}-\d{2}T/.test(loginConfirmedAt(confirmLogin(base, 'glassdoor', new Date('inválida')), 'glassdoor')))

// 3. Remover: só aquela plataforma, sem tocar no resto.
const cleared = clearLoginConfirm(two, 'glassdoor')
check('remover tira só a plataforma', loginConfirmedAt(cleared, 'glassdoor') === '' && loginConfirmedAt(cleared, 'solides') === '2026-12-08T12:00:00.000Z')
check('remover preserva os outros campos de prefs', cleared.city === 'Praia Grande')
check('remover sem confirmação não faz nada', clearLoginConfirm(base, 'glassdoor') === base)
check('remover com prefs nulo não quebra', clearLoginConfirm(null, 'glassdoor') === null)

// 4. Causa raiz documentada no código: a extensão não vigia o Glassdoor.
const bg = file('extension/background.js')
check('background.js: LOGIN_URL não tem glassdoor', !/glassdoor/.test(bg))
const manifest = JSON.parse(file('extension/manifest.json'))
const matches = (manifest.content_scripts || []).flatMap((c) => c.matches || [])
check('manifest: nenhum content script para glassdoor.com', !matches.some((m) => m.includes('glassdoor')))
const serverQueue = file('extension/server-queue.js')
check('server-queue: Glassdoor fora do envio automático', /Sólides\/Glassdoor/.test(serverQueue))

// 5. Painel (src/App.jsx): status manual, textos verdadeiros, botão.
const app = file('src/App.jsx')
check('App.jsx importa os helpers de confirmação', /import \{ loginConfirmedAt, confirmLogin \} from '\.\/loginConfirm'/.test(app))
check('App.jsx: statusOf consulta a confirmação manual', /loginConfirmedAt\(prefs, id\)/.test(app))
check('App.jsx: confirmação só vale quando a extensão não sabe', /manualAt && \(!e \|\| e\.logged == null\)/.test(app))
check('App.jsx: cartão mostra "Logado (confirmado por você)"', /Logado\{st\.manual \? ' \(confirmado por você\)'/.test(app))
check('App.jsx: linha mostra "Confirmado por você" com a data', /st\.manual \? 'Confirmado por você'/.test(app))
check('App.jsx: sem extensão e sem confirmação o texto do Muse continua', /Login conferido ao enviar com o Muse/.test(app))
check('App.jsx: botão "Já estou logada" só quando o status é desconhecido', /\{!st\.known && \(\s*\n?\s*<button[^>]*onClick=\{\(\) => setPrefs\(\(prev\) => confirmLogin\(prev, p\.id\)\)\}/.test(app))
check('App.jsx: botão explica que o Painel não detecta o login', /title="O Painel não detecta o login nesta plataforma: confirme você mesma que já entrou no site"/.test(app))
check('App.jsx: texto "Ainda não verificado" continua para o desconhecido', /Ainda não verificado — abra o site/.test(app))

// 6. Detalhe da plataforma (src/PlatformDetail.jsx): mesma confirmação.
const detail = file('src/PlatformDetail.jsx')
check('PlatformDetail importa os helpers de confirmação', /import \{ confirmLogin, clearLoginConfirm \} from '\.\/loginConfirm'/.test(detail))
check('PlatformDetail mostra "Logado (confirmado por você)"', /status\.manual \? `Logado \(confirmado por você\)/.test(detail))
check('PlatformDetail tem botão "Já estou logada"', /Já estou logada no \{platform\.name\}/.test(detail))
check('PlatformDetail tem botão "Remover confirmação"', /Remover confirmação/.test(detail))
check('PlatformDetail: botão de confirmar só quando o status é desconhecido', /\{!status\.known && \(\s*\n?\s*<button[^>]*onClick=\{\(\) => setPrefs\(\(prev\) => confirmLogin\(prev, platform\.id\)\)\}/.test(detail))

// 7. Nenhuma detecção por cookie do Glassdoor inventada.
check('nenhum cookie do Glassdoor inventado na extensão', !/glassdoor/.test(bg))
check('loginConfirm.js não importa nada de navegador', !/^import .* from '\.\/(supabase|useExtension)/m.test(file('src/loginConfirm.js')))

// 8. Fluxo de envio intacto (controle: nada aqui toca nele).
check('museSendable aceita item Na fila (controle)', museSendable([{ status: 'fila', platform: 'glassdoor' }]).length === 1)
check('museSendable não aceita item já enviado (controle)', museSendable([{ status: 'enviada', platform: 'glassdoor' }]).length === 0)

check('arquivo do check existe', existsSync(new URL('../scripts/check-login-glassdoor-manual.mjs', import.meta.url)))

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-login-glassdoor-manual: tudo certo')
process.exit(failures ? 1 : 0)
