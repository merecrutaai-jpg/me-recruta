import { useState } from 'react'
import { extractText } from './extract'
import { setLocal, uploadResume } from './supabase'

// Entrada obrigatória: currículo anexado OU LinkedIn com histórico profissional.
export default function Onboarding({ setResume, prefs, setPrefs }) {
  const [mode, setMode] = useState('cv')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [url, setUrl] = useState(prefs.linkedinUrl || '')
  const [hasHistory, setHasHistory] = useState(null)

  const onFile = async (file) => {
    if (!file) return
    setErr(''); setBusy(true)
    try {
      const text = (await extractText(file)).trim()
      if (text.length < 200) throw new Error('Não consegui ler texto suficiente. Se o PDF for imagem/escaneado, envie em DOCX ou TXT.')
      let resumePath = null
      try { resumePath = await uploadResume(file) } catch { /* segue só com o texto; o arquivo pode ser reenviado */ }
      setPrefs((p) => ({ ...p, source: 'Currículo em anexo', resumeFile: file.name, ...(resumePath ? { resumePath } : {}) }))
      if (file.size <= 3 * 1024 * 1024) {
        const dataUrl = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(file) })
        setLocal('resumeFile', { name: file.name, type: file.type, dataUrl })
      }
      setResume(text)
    } catch (e) {
      setErr(e.message || 'Falha ao ler o arquivo.')
    } finally {
      setBusy(false)
    }
  }

  const validUrl = /^https:\/\/(www\.)?linkedin\.com\/in\/[^/\s]+/i.test(url.trim())
  const useLinkedin = () => setPrefs((p) => ({ ...p, source: 'LinkedIn', linkedinUrl: url.trim(), linkedinHasHistory: true }))

  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 px-4 py-10 text-slate-800">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold">Me Recruta</h1>
        <p className="mt-1 text-sm text-slate-500">
          Para começar, precisamos dos seus dados profissionais. Eles são a fonte da verdade: nada será inventado.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1 text-sm font-medium">
          {[['cv', 'Anexar currículo'], ['li', 'Usar meu LinkedIn']].map(([k, l]) => (
            <button key={k} onClick={() => { setMode(k); setErr('') }}
              className={`rounded-md py-2 ${mode === k ? 'bg-white shadow-sm' : 'text-slate-500'}`}>{l}</button>
          ))}
        </div>

        {mode === 'cv' && (
          <label className={`mt-6 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 px-6 py-12 text-center hover:border-slate-900 ${busy ? 'opacity-60' : ''}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files?.[0]) }}>
            <span className="text-base font-semibold">{busy ? 'Lendo currículo…' : 'Arraste ou clique para anexar'}</span>
            <span className="mt-1 text-sm text-slate-500">PDF, DOCX ou TXT. O arquivo é lido no seu navegador.</span>
            <input type="file" accept=".pdf,.docx,.txt" className="hidden" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
        )}

        {mode === 'li' && (
          <div className="mt-6 space-y-4 text-sm">
            <label className="block">
              <span className="mb-1 block font-medium text-slate-600">URL do seu perfil</span>
              <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.linkedin.com/in/seu-nome"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-slate-900" />
            </label>
            <fieldset>
              <legend className="mb-2 font-medium text-slate-600">Seu LinkedIn tem experiências profissionais preenchidas?</legend>
              <div className="flex gap-2">
                {[[true, 'Sim'], [false, 'Não / quase nada']].map(([v, l]) => (
                  <button key={l} onClick={() => setHasHistory(v)}
                    className={`flex-1 rounded-lg border px-3 py-2 ${hasHistory === v ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300'}`}>{l}</button>
                ))}
              </div>
            </fieldset>
            {hasHistory === false && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                Sem histórico no LinkedIn, precisamos do currículo.{' '}
                <button onClick={() => setMode('cv')} className="font-semibold underline">Anexar currículo</button>
              </div>
            )}
            {hasHistory === true && (
              <div className="space-y-3">
                <p className="rounded-lg bg-slate-50 p-3 text-slate-600">
                  Dica: no LinkedIn, abra seu perfil → <strong>Recursos</strong> (ou “Mais”) → <strong>Salvar como PDF</strong> e anexe aqui.
                  Assim a análise de cargos começa na hora. Sem o PDF, o agente lê o perfil pelo navegador depois do login.
                </p>
                <div className="flex gap-2">
                  <label className="flex-1 cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-center font-medium hover:bg-slate-50">
                    Anexar PDF do LinkedIn
                    <input type="file" accept=".pdf" className="hidden" onChange={(e) => { setPrefs((p) => ({ ...p, linkedinUrl: url.trim() })); onFile(e.target.files?.[0]) }} />
                  </label>
                  <button disabled={!validUrl} onClick={useLinkedin}
                    className="flex-1 rounded-lg bg-slate-900 px-3 py-2 font-medium text-white disabled:opacity-40">Continuar só com a URL</button>
                </div>
                {!validUrl && url && <p className="text-red-600">Use o formato https://www.linkedin.com/in/seu-nome</p>}
              </div>
            )}
          </div>
        )}

        {err && <p className="mt-4 text-sm text-red-600">{err}</p>}
      </div>
    </div>
  )
}
