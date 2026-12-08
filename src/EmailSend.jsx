// Enviar por e-mail (Fase 1, 07/12/2026): currículo em PDF por e-mail a uma
// empresa com e-mail no cadastro público do CNPJ.
// Fluxo: CNPJ → "Buscar empresa" preenche razão social, e-mail e endereço
// (e-mail editável) → "Gerar rascunho com a IA" sugere assunto e corpo a
// partir do perfil/currículo e da empresa (sem inventar dados; sem IA, cai
// para o modelo fixo) → a pessoa revisa e edita tudo → escolhe o anexo
// (kit da vaga ou currículo base) → "Enviar e-mail". O PDF vai SEMPRE em
// anexo — é parte do fluxo, não um opcional escondido. Nada é enviado sem
// o clique dela. Depois do envio, o registro aparece em "E-mails enviados".
// Salvaguardas: um e-mail por empresa (segundo exige confirmação), limite
// de 50/dia com contador visível, rodapé com identificação/origem/opt-out.
// Sem a chave da Brevo ou sem a migration, a tela explica o que falta.
import { useEffect, useState } from 'react'
import { draftEmail, getServerQueue, listEmailSends, lookupCompany, sendEmail } from './kitApi'
import { areaLabelForCnae } from './cnaeAreas'
import { cleanText } from './text'

const field = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900'
const fmtDate = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) } catch { return '' } }

// Pré-preenchimento sem IA: só dados do perfil e da empresa.
function prefill(prefs, company, areaLabel) {
  const name = String(prefs?.name || '').trim()
  const role = String(prefs?.roles || '').split(',').map((s) => s.trim()).filter(Boolean)[0] || ''
  const comp = String(company?.nome_fantasia || company?.razao_social || 'a empresa')
  const area = String(areaLabel || company?.cnae_descricao || '').trim()
  return {
    subject: `Currículo: ${name || 'candidata'}${role ? ` — ${role}` : ''}`,
    body: [
      'Olá, tudo bem?',
      '',
      `Meu nome é ${name || '—'}${role ? `, e atuo como ${role}` : ''}. Encontrei ${comp.startsWith('a ') ? comp : `a ${comp}`}${area ? `, que atua com ${area.toLowerCase()}` : ''}, e gostaria de apresentar meu currículo para oportunidades na área${prefs?.city ? ` — moro em ${prefs.city}` : ''}.`,
      '',
      'Segue meu currículo em anexo. Fico à disposição para uma conversa.',
      '',
      'Atenciosamente,',
      name || '',
    ].join('\n'),
  }
}

export default function EmailSend({ resume, prefs }) {
  const [cnpj, setCnpj] = useState('')
  const [company, setCompany] = useState(null)
  const [lookupBusy, setLookupBusy] = useState(false)
  const [lookupError, setLookupError] = useState('')
  const [toEmail, setToEmail] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [kitJobId, setKitJobId] = useState('base')
  const [jobs, setJobs] = useState([])
  const [draftBusy, setDraftBusy] = useState(false)
  const [aiNote, setAiNote] = useState('')
  const [sendBusy, setSendBusy] = useState(false)
  const [sendMsg, setSendMsg] = useState('')
  const [sendError, setSendError] = useState('')
  const [duplicate, setDuplicate] = useState(null)
  const [confirmDuplicate, setConfirmDuplicate] = useState(false)
  const [sends, setSends] = useState([])
  const [sentToday, setSentToday] = useState(0)
  const [dailyLimit, setDailyLimit] = useState(50)
  const [listNote, setListNote] = useState('')

  const loadSends = async () => {
    const r = await listEmailSends()
    if (r.ok) { setSends(r.sends || []); setSentToday(r.sent_today ?? 0); setDailyLimit(r.limit || 50); setListNote('') }
    else if (r.error === 'tabelas_nao_aplicadas') setListNote('As tabelas do envio de e-mail ainda não foram aplicadas no Supabase (migration 20261207_envio_email.sql). Aplique no Dashboard para ativar.')
    else setListNote(r.message || 'Não consegui carregar os e-mails enviados agora.')
  }
  const loadJobs = async () => {
    const r = await getServerQueue()
    if (r.ok && Array.isArray(r.items)) setJobs(r.items.filter((j) => j.title))
  }
  // Carrega a lista e os kits na montagem (o setState só acontece depois
  // dos awaits, dentro da função assíncrona — não direto no efeito).
  useEffect(() => {
    let cancelled = false
    const load = async () => { if (!cancelled) { await loadSends(); await loadJobs() } }
    load()
    return () => { cancelled = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const lookup = async () => {
    setLookupError(''); setCompany(null); setSendMsg(''); setSendError(''); setDuplicate(null)
    if (!resume?.trim()) { setLookupError('Cadastre o currículo base antes de enviar.'); return }
    setLookupBusy(true)
    const r = await lookupCompany(cnpj)
    setLookupBusy(false)
    if (!r.ok) { setLookupError(r.message || 'Não consegui buscar essa empresa agora.'); return }
    setCompany(r.company)
    setToEmail(r.company.email || '')
    const areaLabel = areaLabelForCnae(r.company.cnae)
    const p = prefill(prefs, r.company, areaLabel)
    setSubject(p.subject); setBody(p.body)
    if (!r.company.email) setLookupError('Esta empresa não tem e-mail no cadastro do CNPJ. Edite o campo de e-mail abaixo com o endereço certo, se souber.')
  }

  const draft = async () => {
    if (!company) return
    setDraftBusy(true); setAiNote('')
    const r = await draftEmail({ company: { ...company, area: areaLabelForCnae(company.cnae) }, resume, prefs })
    setDraftBusy(false)
    if (!r.ok) { setAiNote(r.message || 'Não consegui gerar o rascunho agora — edite o texto abaixo à vontade.'); return }
    setSubject(r.subject); setBody(r.body)
    setAiNote(r.ai ? 'Rascunho gerado com a IA a partir do seu currículo e dos dados da empresa. Revise e edite antes de enviar.' : (r.aiWarning || 'Rascunho gerado com o modelo padrão (a IA não respondeu). Revise e edite antes de enviar.'))
  }

  const canSend = company && toEmail.trim() && subject.trim() && body.trim() && !sendBusy && sentToday < dailyLimit
  const sendReason = !company ? 'busque a empresa por CNPJ primeiro'
    : !toEmail.trim() ? 'informe o e-mail de destino'
    : !subject.trim() || !body.trim() ? 'preencha assunto e corpo'
    : sentToday >= dailyLimit ? 'limite diário atingido (50/dia)'
    : sendBusy ? 'enviando…' : ''

  const send = async () => {
    if (!canSend) return
    setSendBusy(true); setSendMsg(''); setSendError('')
    const r = await sendEmail({
      cnpj: company.cnpj, companyName: company.nome_fantasia || company.razao_social,
      to: toEmail, subject, body, kitJobId: kitJobId === 'base' ? null : kitJobId,
      resume, prefs, answerBank: prefs?.answerBank || {}, confirmDuplicate,
    })
    setSendBusy(false)
    if (r.ok) {
      setSendMsg(`E-mail enviado para ${toEmail}.${r.kitWarning ? ` ${r.kitWarning}` : ''} Anexo: ${r.attachment === 'kit' ? 'kit da vaga em PDF' : 'currículo base em PDF'}.`)
      setDuplicate(null); setConfirmDuplicate(false)
      setCnpj(''); setCompany(null); setToEmail(''); setSubject(''); setBody(''); setKitJobId('base')
      loadSends()
      return
    }
    if (r.error === 'ja_enviado') { setDuplicate({ sent_at: r.sent_at, message: r.message }); return }
    if (r.error === 'provedor_nao_configurado') { setSendError(r.message || 'O envio de e-mail ainda não está ativo.'); return }
    setSendError(r.message || 'Não consegui enviar agora. Tente de novo em instantes.')
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold">Enviar currículo por e-mail</h2>
        <p className="mt-1 text-sm text-slate-500">
          Envie seu currículo em PDF a uma empresa com e-mail no cadastro público do CNPJ. Você revisa tudo antes de enviar — nada sai sozinho.
          O e-mail sempre vai com o currículo em PDF em anexo.
        </p>
        <p className="mt-2 text-sm text-slate-500">Hoje: <strong>{sentToday}/{dailyLimit}</strong> e-mails enviados.</p>
        {listNote && <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">{listNote}</p>}
      </div>

      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-600">CNPJ da empresa</label>
          <div className="flex gap-2">
            <input value={cnpj} onChange={(e) => setCnpj(e.target.value)} placeholder="00.000.000/0001-00"
              className={field} inputMode="numeric" />
            <button onClick={lookup} disabled={lookupBusy || !cnpj.trim()}
              className="shrink-0 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
              {lookupBusy ? 'Buscando…' : 'Buscar empresa'}
            </button>
          </div>
          {lookupError && <p className="mt-2 text-sm text-amber-700">{lookupError}</p>}
        </div>

        {company && (
          <>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              <p><strong>{cleanText(company.nome_fantasia || company.razao_social)}</strong>{company.razao_social && company.nome_fantasia ? ` (${cleanText(company.razao_social)})` : ''}</p>
              <p className="text-slate-500">{cleanText(company.cnae_descricao)}{company.cnae ? ` (CNAE ${company.cnae})` : ''}{company.mei ? ' · MEI' : ''}</p>
              {areaLabelForCnae(company.cnae) && <p className="text-slate-500">Área: {areaLabelForCnae(company.cnae)}</p>}
              {company.porte && <p className="text-slate-500">Porte: {cleanText(company.porte)}</p>}
              <p className="text-slate-500">{cleanText(company.endereco) || 'Endereço não informado no cadastro'}</p>
              <p className="text-slate-500">Situação: {cleanText(company.situacao) || 'não informada'}</p>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-600">E-mail de destino</label>
              <input value={toEmail} onChange={(e) => setToEmail(e.target.value)} placeholder="contato@empresa.com.br" className={field} type="email" />
              <p className="mt-1 text-xs text-slate-400">Veio do cadastro público do CNPJ. Se estiver errado ou vazio, corrija aqui.</p>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-600">Anexo (sempre enviado)</label>
              <select value={kitJobId} onChange={(e) => setKitJobId(e.target.value)} className={field}>
                <option value="base">Currículo base em PDF</option>
                {jobs.map((j) => <option key={j.id} value={j.id}>Kit da vaga: {cleanText(j.title)} — {cleanText(j.company)}</option>)}
              </select>
              <p className="mt-1 text-xs text-slate-400">O kit é o currículo adaptado para a vaga (gera na hora se ainda não existir). Sem vaga, vai o currículo base.</p>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="block text-sm font-medium text-slate-600">Assunto</label>
                <button onClick={draft} disabled={draftBusy}
                  className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium hover:bg-slate-50 disabled:opacity-50">
                  {draftBusy ? 'Gerando…' : 'Gerar rascunho com a IA'}
                </button>
              </div>
              <input value={subject} onChange={(e) => setSubject(e.target.value)} className={field} />
              {aiNote && <p className="mt-1 text-xs text-slate-500">{aiNote}</p>}
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-600">Corpo do e-mail</label>
              <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} className={field} />
              <p className="mt-1 text-xs text-slate-400">O rodapé com a sua identificação, a origem do contato e o link de remoção é adicionado automaticamente.</p>
            </div>

            {duplicate && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
                <p>{duplicate.message || 'Você já enviou um e-mail a esta empresa.'}</p>
                <label className="mt-2 flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-slate-900" checked={confirmDuplicate} onChange={(e) => setConfirmDuplicate(e.target.checked)} />
                  <span>Enviar de novo mesmo assim</span>
                </label>
              </div>
            )}

            {sendMsg && <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{sendMsg}</p>}
            {sendError && <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">{sendError}</p>}
            <button onClick={send} disabled={!canSend}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
              {sendBusy ? 'Enviando…' : 'Enviar e-mail com o currículo em PDF'}
            </button>
            {!canSend && sendReason && <p className="text-xs text-slate-400">Para enviar: {sendReason}.</p>}
          </>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-semibold">E-mails enviados <span className="text-slate-400">({sends.length})</span></h2>
        {sends.length === 0 && <p className="text-sm text-slate-400">Nenhum e-mail enviado ainda.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {sends.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{cleanText(s.company_name)}</span>
                <span className="ml-2 text-slate-400">{cleanText(s.to_email)}</span>
                <span className="block text-slate-500">{cleanText(s.subject)}</span>
              </span>
              <span className="text-xs text-slate-400">{fmtDate(s.sent_at)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
