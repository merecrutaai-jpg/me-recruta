import { useState } from 'react'
import { museDailyPrompt, canSharePrompt } from './queue'

// Prompt diário do Modo Muse (celular, 08/12/2026): o texto pronto para a
// usuária mandar para o Muse, que faz a rodada do dia (entrar nas
// plataformas, buscar vagas novas e enviar os currículos pelo Me Recruta).
// O botão principal usa a Web Share API (navigator.share): o app Muse é
// um destino de compartilhamento no Android e deixa o texto no composer
// pronto para enviar — nada é enviado sozinho, é só tocar em enviar por
// lá. Sem deep link: não existe nenhum no repo e nenhum foi inventado. Onde
// não há compartilhamento, o botão nem aparece e o caminho continua sendo
// copiar o prompt e colar no chat. Se o compartilhamento for cancelado ou
// falhar, não há erro: a cópia continua disponível. Nada aqui envia
// currículo nem toca na fila: é só o texto.
export default function MuseDailyPrompt({ prefs }) {
  const [copied, setCopied] = useState(false)
  const [shared, setShared] = useState(false)
  // O texto muda com o escopo: com a busca lusófona ligada, o prompt manda
  // buscar em países de língua portuguesa (só remoto) e traz a regra de
  // pretensão para vagas de fora; desligado, é o texto padrão (só Brasil).
  const text = museDailyPrompt(prefs)
  const shareable = canSharePrompt(undefined, text)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* área de transferência indisponível: selecione o texto e copie */ }
  }
  const share = async () => {
    try {
      await navigator.share({ text })
      setShared(true)
      setTimeout(() => setShared(false), 5000)
    } catch { /* cancelado ou falhou: sem alarme, a cópia continua disponível */ }
  }
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
      <h3 className="text-sm font-medium">Prompt diário para o Muse</h3>
      <p className="mt-1 text-xs text-slate-500">Envie o prompt abaixo para o Muse — ele faz a rodada do dia: entra nas plataformas com os seus logins, busca vagas novas nos cargos de foco e envia os currículos pelo Me Recruta. O texto chega no chat do Muse pronto para enviar; nada é enviado sozinho, é só tocar em enviar por lá.{shareable ? '' : ' Neste navegador não há compartilhamento direto: copie o prompt e cole no chat com o Muse.'}</p>
      <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">{text}</pre>
      <div className="mt-2 flex flex-wrap gap-2">
        {shareable && (
          <button type="button" onClick={share} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700">
            Enviar para o Muse
          </button>
        )}
        <button type="button" onClick={copy} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
          {copied ? 'Copiado!' : 'Copiar prompt'}
        </button>
      </div>
      {shared && <p className="mt-2 text-xs font-medium text-emerald-700">Aberto para enviar no Muse — é só tocar em enviar por lá.</p>}
    </div>
  )
}
