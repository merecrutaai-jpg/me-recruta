// Verificação dos botões de envio de currículos (pedido da Karolaine, 07/12/2026).
// Roda com `node scripts/check-botoes-envio.mjs`. Não precisa de navegador nem
// de rede: confere os rótulos, os ícones lucide e os estados dos controles de
// envio (parado, enviando, pausado) no conteúdo dos arquivos alterados. A lógica
// de envio não muda aqui — só a apresentação: o botão que inicia o envio tem
// que dizer o que vai acontecer (quantos currículos, quais plataformas) e as
// ações de pausar/continuar/parar têm que ter ícone + rótulo explícito.
import { readFileSync, existsSync } from 'node:fs'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

// 1. Biblioteca de ícones: lucide-react instalada e usada (padrão Vite+React+Tailwind)
const pkg = JSON.parse(file('package.json'))
check('lucide-react instalada', !!pkg.dependencies?.['lucide-react'], pkg.dependencies?.['lucide-react'])
check('lucide-react no lockfile', /"node_modules\/lucide-react"/.test(file('package-lock.json')))
const aq = file('src/ApplyQueue.jsx')
const mk = file('src/Market.jsx')
const app = file('src/App.jsx')
check('ApplyQueue importa Play, Pause, Square, RotateCcw, FileText, Send e Plus', /import \{ Play, Pause, Square, RotateCcw, FileText, Send, Plus \} from 'lucide-react'/.test(aq))
check('Market importa Play e Plus', /import \{ Play, Plus \} from 'lucide-react'/.test(mk))
check('App importa Play e Pause', /import \{ Play, Pause \} from 'lucide-react'/.test(app))

// 2. Botão primário de envio: ícone Play + rótulo explícito com quantidade e plataformas
check('envio: botão primário com ícone Play e rótulo explícito', /<Play className="h-4 w-4" aria-hidden="true" \/>\s*\n\s*\{pending\.length \? `Enviar \$\{pending\.length\} currículo/.test(aq))
check('envio: rótulo traz as plataformas dos currículos', /pending\.map\(\(q\) => q\.platform\)\)\]\.map\(\(id\) => PLATFORMS\.find\(\(p\) => p\.id === id\)\?\.name/.test(aq))
check('envio: sem rótulo antigo genérico', !/Enviar com a extensão/.test(aq))

// 3. Estados desabilitados explicando o porquê. Sem extensão, o botão
// automático não aparece desabilitado: entra o botão "Enviar com a ajuda do
// Muse" (habilitado quando há itens enviáveis) — ver check-modo-muse.mjs.
check('envio: sem extensão, o botão automático some e entra o modo Muse', /\{ext\.installed \? \(/.test(aq) && /: !museActive && \(/.test(aq) && /Enviar com a ajuda do Muse/.test(aq))
check('envio: com extensão, o botão desabilita sem vaga na fila', /disabled=\{!pending\.length\}/.test(aq))
check('envio: aviso de que o automático precisa da extensão continua', /O envio automático precisa da extensão instalada/.test(aq))
check('envio: desabilitado sem vaga na fila, com motivo', /Nenhuma vaga na fila para enviar/.test(aq))

// 4. Cartão de status durante o envio: progresso + ações com ícone e rótulo
check('status: cartão de envio com progresso X de Y', /Enviando currículos'\} — \{job\.done\} de \{job\.total\}/.test(aq) && /Math\.round\(\(job\.done \/ job\.total\) \* 100\)/.test(aq))
check('status: Pausar envio com ícone Pause', /<Pause className="h-4 w-4" aria-hidden="true" \/>Pausar envio/.test(aq))
check('status: Continuar envio com ícone Play', /<Play className="h-4 w-4" aria-hidden="true" \/>Continuar envio/.test(aq))
check('status: Parar envio com ícone Square', /<Square className="h-4 w-4" aria-hidden="true" \/>Parar envio/.test(aq))
check('status: sem botõezinhos de texto pelados', !/>\s*Pausar<\/button>/.test(aq) && !/>\s*Continuar<\/button>/.test(aq) && !/>\s*Parar<\/button>/.test(aq))
check('status: pausado e pausando/parando explicados', /Envio pausado/.test(aq) && /Pausando envio \(termina a vaga atual\)/.test(aq) && /Parando envio \(termina a vaga atual\)/.test(aq))

// 5. Preparar fila: ícone + linha explicando que não envia nada
check('Preparar fila: ícone FileText', /<FileText className="h-4 w-4" aria-hidden="true" \/>/.test(aq))
check('Preparar fila: explica que só gera o kit e não envia', /só gera o kit de cada vaga \(PDF adaptado \+ respostas\) no servidor — não envia nada/.test(aq))

// 6. Reiniciar as que falharam: ícone RotateCcw + rótulo claro
check('falhadas: ícone RotateCcw + Tentar de novo', /<RotateCcw className="h-4 w-4" aria-hidden="true" \/>Tentar de novo as que falharam/.test(aq))
check('falhadas: sem rótulo antigo', !/Reiniciar as que falharam/.test(aq))

// 7. Diálogo de confirmação: botão explícito com ícone
check('confirmação: Sim, enviar currículos com ícone Send', /<Send className="h-4 w-4" aria-hidden="true" \/>Sim, enviar currículos/.test(aq))
check('confirmação: sem Pode enviar pelado', !/>\s*Pode enviar<\/button>/.test(aq))

// 8. Envio diário: ação clara com ícone
check('diário: Rodar o envio diário agora com ícone Play', /<Play className="h-3 w-3" aria-hidden="true" \/>Rodar o envio diário agora/.test(aq))

// 9. Busca de vagas (Mercado): "Candidatar" não promete o que não faz
check('Mercado: sem botão Candidatar que só adiciona à fila', !/>Candidatar<\/button>/.test(mk))
check('Mercado: Adicionar à fila com ícone Plus', /<Plus className="h-3 w-3" aria-hidden="true" \/>Adicionar à fila/.test(mk))
check('Mercado: explica que adicionar não envia nada', /Adicionar à fila não envia nada ainda — o envio dos currículos começa na aba Candidaturas/.test(mk))
check('Mercado: botão Ver fila e enviar currículos com Play', /<Play className="h-3\.5 w-3\.5" aria-hidden="true" \/>Ver fila e enviar currículos/.test(mk) && /goTo\('Candidaturas'\)/.test(mk))

// 10. Configurações: toggle por plataforma com ícone
check('App: toggle com ícones Pause/Play', /<Pause className="h-3 w-3" aria-hidden="true" \/>Ligado · pausar/.test(app) && /<Play className="h-3 w-3" aria-hidden="true" \/>Pausado · retomar/.test(app))

// 11. Comportamento e lógica de envio intactos
check('lógica: início respeita confirmação das 3 primeiras', /needConfirm \? setConfirm\(pending\) : start\(pending\)/.test(aq))
check('lógica: pausa/retomada/parada chamam a extensão', /ext\.applyPause\(\)/.test(aq) && /ext\.applyResume\(\)/.test(aq) && /ext\.applyStop\(\)/.test(aq))
check('lógica: início chama applyJobs', /ext\.applyJobs\(go\)/.test(aq))
check('arquivos novos existem', existsSync(new URL('../scripts/check-botoes-envio.mjs', import.meta.url)))

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-botoes-envio: tudo certo')
process.exit(failures ? 1 : 0)
