// Verificação do rótulo das plataformas manuais (08/12/2026). Roda com
// `node scripts/check-rotulo-manual.mjs`. Não precisa de navegador nem de
// rede: testa as funções puras e o conteúdo dos arquivos alterados.
//
// O problema: Sólides e Glassdoor apareciam com "(em breve)" em
// Configurações (lista da automática diária) e em Uso, porque
// AUTO_PLATFORMS as marca ready:false. Mas `ready` ali significa só
// ENVIO AUTOMÁTICO pela extensão: o envio manual / pelo Modo Muse
// funciona nas 6 plataformas (museSendable não depende de `ready`),
// os kits são preparados para elas e o "Preparar fila" usa o limite
// configurado até nas manuais (prepareLimits lê o limite configurado).
// O rótulo fazia parecer que o sistema não atendia essas plataformas.
//
// A correção: em Configurações, as manuais mostram "só manual — sem envio
// automático" e o campo de limite por dia (sem o botão ligar/pausar do
// automático); em Uso, o selo vira "manual" e a contagem de enviadas do
// dia aparece ("X enviada(s) hoje · só manual"). Nenhum comportamento de
// envio, limite, fila, kit ou automática muda.
import { readFileSync, existsSync } from 'node:fs'
import { AUTO_PLATFORMS, autoCfg, prepareLimits } from '../src/autoApply.js'
import { usageToday, museSendable } from '../src/queue.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

// 1. O que `ready` significa: só o envio automático pela extensão.
// Sólides, Glassdoor e Jobbol são as únicas com ready:false; as outras 4 têm.
const byId = Object.fromEntries(AUTO_PLATFORMS.map((p) => [p.id, p]))
check('são 7 plataformas em AUTO_PLATFORMS', AUTO_PLATFORMS.length === 7, String(AUTO_PLATFORMS.length))
check('Sólides, Glassdoor e Jobbol são ready:false', byId.solides?.ready === false && byId.glassdoor?.ready === false && byId.jobbol?.ready === false)
check('Catho/LinkedIn/Indeed/Gupy são ready:true', ['catho', 'linkedin', 'indeed', 'gupy'].every((id) => byId[id]?.ready === true))
check('manuais têm limite padrão 5', byId.solides?.limit === 5 && byId.glassdoor?.limit === 5 && byId.jobbol?.limit === 5)

// 2. O uso do dia já conta confirmações nas manuais (só o texto escondia).
// Uma enviada da Sólides na fila e uma do Glassdoor nas registradas.
const today = new Date().toLocaleDateString('pt-BR')
const queue = [
  { status: 'enviada', confirmedAt: new Date().toISOString(), url: 'https://example.com/vaga-solides', platform: 'solides' },
  { status: 'enviada', confirmedAt: new Date().toISOString(), url: 'https://example.com/vaga-linkedin', platform: 'linkedin' },
]
const apps = [
  { status: 'Enviada', date: today, link: 'https://example.com/vaga-glassdoor', platform: 'glassdoor' },
]
const rows = Object.fromEntries(usageToday({ queue, apps, prefs: {} }).rows.map((r) => [r.id, r]))
check('uso do dia conta a enviada da Sólides', rows.solides?.used === 1, JSON.stringify(rows.solides))
check('uso do dia conta a enviada do Glassdoor', rows.glassdoor?.used === 1, JSON.stringify(rows.glassdoor))
check('uso do dia conta a enviada do LinkedIn (controle)', rows.linkedin?.used === 1, JSON.stringify(rows.linkedin))
check('uso do dia é 0 nas sem envio hoje (controle)', rows.catho?.used === 0 && rows.indeed?.used === 0 && rows.gupy?.used === 0)
check('linhas do uso trazem ready:false só nas manuais', rows.solides?.ready === false && rows.glassdoor?.ready === false && rows.catho?.ready === true)

// 3. O "Preparar fila" usa o limite configurado também nas manuais —
// por isso Configurações precisa deixar mudar esse limite.
const configured = prepareLimits(autoCfg({ autoApply: { platforms: { solides: { on: false, limit: 2 }, glassdoor: { on: false, limit: 3 } } } }))
check('limite configurado da Sólides chega ao prepare (2)', configured.solides === 2, JSON.stringify(configured))
check('limite configurado do Glassdoor chega ao prepare (3)', configured.glassdoor === 3, JSON.stringify(configured))
check('sem configuração, manuais usam o padrão 5', prepareLimits(autoCfg({})).solides === 5 && prepareLimits(autoCfg({})).glassdoor === 5)
check('limite zerado é respeitado nas manuais', prepareLimits(autoCfg({ autoApply: { platforms: { solides: { on: false, limit: 0 } } } })).solides === 0)
check('padrões das automáticas intactos', prepareLimits(autoCfg({})).catho === 10 && prepareLimits(autoCfg({})).linkedin === 5)

// 4. O envio manual/Muse não depende de `ready` (guardar: nada mudou aqui).
check('museSendable aceita item manual Na fila', museSendable([{ status: 'fila', platform: 'solides' }]).length === 1)
check('museSendable aceita item manual Kit pronto', museSendable([{ status: 'kit', platform: 'glassdoor' }]).length === 1)
check('museSendable não aceita item já enviado (controle)', museSendable([{ status: 'enviada', platform: 'solides' }]).length === 0)

// 5. Configurações (src/App.jsx): rótulo verdadeiro + limite, sem botão
// de ligar/pausar nas manuais; o automático das prontas continua igual.
const app = file('src/App.jsx')
check('App.jsx não tem mais "em breve"', !/em breve/.test(app))
check('App.jsx marca as manuais como só manual', /só manual — sem envio automático/.test(app))
check('App.jsx: botão ligar/pausar existe só uma vez (ramo das prontas)', (app.match(/plat\(p\.id, \{ on: !c\.on \}\)/g) || []).length === 1)
check('App.jsx: botão "Ligado · pausar" existe só uma vez', (app.match(/Ligado · pausar/g) || []).length === 1)
check('App.jsx: campo de limite por dia continua presente', /até <input type="number" min="0" max="50"/.test(app))
check('App.jsx: texto "só manual" fica no ramo sem botão (depois do limite)', /por dia<\/label>\s*\{p\.ready \? \(/.test(app))

// 6. Uso (src/Usage.jsx): selo "manual" + contagem do dia nas manuais;
// o texto das prontas e a barra de progresso não mudam.
const usage = file('src/Usage.jsx')
check('Usage.jsx não tem mais "em breve"', !/em breve/.test(usage))
check('Usage.jsx não esconde mais a contagem atrás do automático', !/envio automático ainda não disponível/.test(usage))
check('Usage.jsx marca as manuais com o selo manual', /!r\.ready && <span[^>]*>manual<\/span>/.test(usage))
check('Usage.jsx mostra a contagem nas manuais', /\$\{r\.used\} enviada\(s\) hoje · só manual/.test(usage))
check('Usage.jsx mantém "X/Y hoje" nas automáticas', /\$\{r\.used\}\/\$\{r\.limit\} hoje/.test(usage))
check('Usage.jsx mantém a barra só nas automáticas', /\{r\.ready && \(/.test(usage))

check('arquivo do check existe', existsSync(new URL('../scripts/check-rotulo-manual.mjs', import.meta.url)))

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-rotulo-manual: tudo certo')
process.exit(failures ? 1 : 0)
