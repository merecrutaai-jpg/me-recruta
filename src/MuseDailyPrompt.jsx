import { useState } from 'react'
import { MUSE_DAILY_PROMPT } from './queue'

// Prompt diário do Modo Muse (celular, 08/12/2026): o texto pronto para a
// usuária copiar e colar no chat com o Muse, que faz a rodada do dia
// (entrar nas plataformas, buscar vagas novas e enviar os currículos pelo
// Me Recruta). Não há abertura automática do app Muse — não existe deep
// link dele no repo e nenhum foi inventado: o caminho é copiar o prompt e
// colar no chat. Nada aqui envia currículo nem toca na fila: é só o texto.
export default function MuseDailyPrompt() {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(MUSE_DAILY_PROMPT)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* área de transferência indisponível: selecione o texto e copie */ }
  }
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
      <h3 className="text-sm font-medium">Prompt diário para o Muse</h3>
      <p className="mt-1 text-xs text-slate-500">Copie o prompt abaixo e cole no chat com o Muse — ele faz a rodada do dia: entra nas plataformas com os seus logins, busca vagas novas nos cargos de foco e envia os currículos pelo Me Recruta. O prompt vai pela área de transferência: não há botão que abra o app do Muse sozinho.</p>
      <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">{MUSE_DAILY_PROMPT}</pre>
      <button type="button" onClick={copy} className="mt-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700">
        {copied ? 'Copiado!' : 'Copiar prompt'}
      </button>
    </div>
  )
}
