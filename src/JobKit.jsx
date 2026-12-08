// Tela do kit da vaga (Fase 1, plano §4): uma tela por vaga com aderência
// e o que falta, PDF para baixar, respostas com botão "Copiar" por campo e
// botão grande "Abrir vaga" em nova aba. Todo estado vazio explica o porquê
// e a próxima ação — nunca um botão mudo.
import { useState } from 'react'
import { cleanText } from './text'
import { PIPO } from './mascote'

async function copyText(text, setCopied, key) {
  try { await navigator.clipboard.writeText(text) } catch {
    const ta = document.createElement('textarea')
    ta.value = text; document.body.appendChild(ta); ta.select()
    try { document.execCommand('copy') } catch { /* sem clipboard */ }
    ta.remove()
  }
  setCopied(key)
  setTimeout(() => setCopied(''), 1500)
}

export default function JobKit({ job, kit, loading, error, notice, localPdfHint, onClose, onOpenJob, onDownloadLocal }) {
  const [copied, setCopied] = useState('')
  const match = kit?.match_score ?? kit?.match ?? null
  const answers = kit?.answers || []
  const checklist = kit?.checklist || {}
  const missing = checklist.missing || []
  const have = checklist.have || []
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Kit da vaga">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
        <header className="border-b border-slate-200 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold">Kit da vaga</h3>
              <p className="text-sm text-slate-500">
                {job?.url
                  ? <a href={job.url} target="_blank" rel="noreferrer" className="text-sky-700 underline">{cleanText(job?.title) || 'Vaga'}</a>
                  : <span>{cleanText(job?.title) || 'Vaga'}</span>}
                {job?.company ? ` — ${cleanText(job.company)}` : ' — empresa não informada na vaga'}
              </p>
            </div>
            <button onClick={onClose} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">Fechar</button>
          </div>
          {loading && <p className="mt-3 text-sm text-slate-500">Preparando o kit…</p>}
          {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
          {notice && <p className="mt-3 text-sm text-emerald-700">{notice}</p>}
          {!loading && !error && kit && (
            <div className="mt-3">
              <div className="mb-1 flex justify-between text-sm">
                <span className="font-medium">Aderência ao seu currículo</span>
                <span className="text-slate-500">{match == null ? 'não analisada — a descrição da vaga não veio com texto suficiente' : `${match}%`}</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100">
                <div className={`h-2 rounded-full ${match != null && match >= 70 ? 'bg-emerald-500' : match != null && match >= 40 ? 'bg-amber-500' : 'bg-slate-400'}`} style={{ width: `${match ?? 0}%` }} />
              </div>
              {have.length > 0 && <p className="mt-2 text-sm text-emerald-700">Você cobre: {have.join(', ')}</p>}
              {missing.length > 0 && <p className="mt-1 text-sm text-amber-700">O que falta no currículo para esta vaga: {missing.join(', ')} — não invente: só candidate se aceitar aprender ou já tiver algo próximo.</p>}
              {checklist.aiWarning && <p className="mt-1 text-xs text-slate-500">{checklist.aiWarning}</p>}
            </div>
          )}
        </header>
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          {!loading && !error && kit && (
            <>
              <div className="flex flex-wrap gap-2">
                {kit.pdf_url
                  ? <a href={kit.pdf_url} target="_blank" rel="noreferrer" className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white">Baixar PDF do kit</a>
                  : <button onClick={onDownloadLocal} className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white">Baixar PDF do kit</button>}
                {job?.url && <button onClick={onOpenJob} className="rounded-lg border border-sky-300 bg-sky-50 px-4 py-2 font-medium text-sky-800">Abrir vaga em nova aba →</button>}
              </div>
              {/* Dica do Pipo quando o kit está pronto. */}
              <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-emerald-900">
                <img src={PIPO.hero} alt="Pipo voando com um mini currículo" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                <span><strong>Kit pronto!</strong> É só baixar, copiar e enviar — o Pipo já deixou tudo no jeito. ✈️</span>
              </p>
              {!kit.pdf_url && localPdfHint && <p className="text-xs text-slate-500">{localPdfHint}</p>}
              <div>
                <h4 className="font-semibold">Respostas prontas para colar</h4>
                {answers.length === 0 && <p className="mt-1 text-slate-500">Nenhuma resposta prevista para esta vaga — responda na página da vaga com os seus dados. Se editar uma resposta depois, salve-a no banco pela fila.</p>}
                <ul className="mt-2 space-y-3">
                  {answers.map((a) => (
                    <li key={a.id} className="rounded-lg border border-slate-200 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium">{cleanText(a.label)}</span>
                        <button onClick={() => copyText(a.resposta || '', setCopied, a.id)} disabled={!a.resposta} className="shrink-0 rounded border border-slate-300 px-2 py-0.5 text-xs disabled:opacity-50">
                          {copied === a.id ? 'Copiado!' : 'Copiar'}
                        </button>
                      </div>
                      {a.resposta
                        ? <p className="mt-1 text-slate-700">{cleanText(a.resposta)}</p>
                        : <p className="mt-1 text-slate-500">Sem resposta verdadeira no currículo{ a.motivo ? ` — ${a.motivo}` : '. Responda você mesma na página da vaga.'}</p>}
                      {a.fonte && <p className="mt-1 text-xs text-slate-400">Fonte: {a.fonte}{a.origem ? ` · ${a.origem}` : ''}</p>}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="font-semibold">Checklist para candidatar</h4>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-slate-600">
                  <li>Anexe o PDF do kit (currículo adaptado para esta vaga).</li>
                  <li>Cole as respostas acima, uma por campo, conferindo cada uma.</li>
                  <li>Confira salário, modalidade e cidade antes de enviar.</li>
                  <li>De volta aqui, toque em “Marquei como enviada” na fila.</li>
                </ul>
              </div>
            </>
          )}
          {/* Sem kit: o botão de PDF local existe aqui também — o texto de
              erro acima promete "Baixar PDF do kit" abaixo, e antes esse
              botão só existia com o kit pronto, então o diálogo ficava sem
              nenhuma ação além de "Fechar". */}
          {!loading && !kit && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <button onClick={onDownloadLocal} className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white">Baixar PDF do kit</button>
                {job?.url && <button onClick={onOpenJob} className="rounded-lg border border-sky-300 bg-sky-50 px-4 py-2 font-medium text-sky-800">Abrir vaga em nova aba →</button>}
              </div>
              {localPdfHint && <p className="text-xs text-slate-500">{localPdfHint}</p>}
              {!error && <p className="text-slate-500">Este kit ainda não foi preparado. Toque em “Preparar fila” na aba Candidaturas — leva segundos por vaga e respeita os limites do dia.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
