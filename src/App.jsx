import { Play, Pause } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { PLATFORMS, STATUS } from './platforms'
import Generate from './Generate'
import Onboarding from './Onboarding'
import Search from './Search'
import Market from './Market'
import ReconcileWatcher from './ReconcilePanel'
import ApplyQueue from './ApplyQueue'
import EmailSend from './EmailSend'
import ProfileAudit from './ProfileAudit'
import PlatformDetail from './PlatformDetail'
import { prefillFromResume } from './resumeParse'
import useExtension from './useExtension'
import InstallExtension from './InstallExtension'
import { isMobileApp } from './isMobileApp'
import { FIELDS } from './Generate'
import { supabase, useStored, getLocal, setLocal, deleteMyData } from './supabase'
import { adaptationFor } from './adaptation'
import { cleanText, formatSavedAt } from './text'
import { facts as answerFacts, qkey } from './AnswerPanel'
import { exclusionList, excludedBy } from './exclusions'
import { MODES, acceptedModes } from './workModes'
import { CNAE_AREAS } from './cnaeAreas'
import { AUTO_PLATFORMS, autoCfg } from './autoApply'
import { getServerQueue, confirmServer, getServerUsage, getKit } from './kitApi'
import { sentKitLabel, pickSentKitSource } from './sentKit'
import { loginConfirmedAt, confirmLogin } from './loginConfirm'

const TABS = ['Painel', 'Mercado', 'Configurações', 'Plano por plataforma', 'Gerar perfis', 'Habilidades', 'Candidaturas', 'Currículo base', 'Enviar por e-mail']

export default function App({ user, onSignOut }) {
  const [tab, setTab] = useState('Painel')
  const [checks, setChecks] = useStored('er.checks', {})
  const [skills, setSkills] = useStored('er.skills', { confirmed: [], pending: [] })
  const [apps, setApps] = useStored('er.apps', [])
  const [resume, setResume] = useStored('er.resume', '')
  const [filters, setFilters] = useStored('er.filters', { role: '', city: '', mode: 'qualquer', salMin: '', easyApply: true })
  const [roles, setRoles] = useStored('er.roles', [])
  const [gen, setGen] = useStored('er.gen', null)
  const [audit] = useStored('er.audit', {})
  // Edição direta de uma resposta do banco, vinda da fila ("Precisa de você"):
  // abre Configurações já no item certo, sem reabrir outra tela.
  const [bankEdit, setBankEdit] = useState(null)
  const [prefs, setPrefs] = useStored('er.prefs', {
    name: '', roles: '', city: '', remote: 'sim', salMin: '', salMax: '', blocked: '', source: 'Currículo em anexo', lusofonoSearch: false,
  })

  const ext = useExtension()

  // A extensão pede respostas para questionários durante a fila: o app responde com a IA
  // (usando a sessão do usuário). Regras fixas + IA, sempre a partir do currículo e das Configurações.
  // Fase 3: a extensão também pede a fila do servidor e confirma por ela
  // (serverQueue/serverConfirm/serverUsage) — o token do Supabase nunca vai
  // para a extensão; quem chama a API é o app, com a sessão da pessoa.
  useEffect(() => {
    ext.setAskHandler(async (kind, payload) => {
      if (kind === 'serverQueue') return getServerQueue(payload?.status)
      if (kind === 'serverConfirm') return confirmServer(payload?.jobId, payload?.outcome, payload?.note, payload?.extra)
      if (kind === 'serverUsage') return getServerUsage()
      if (kind !== 'answers') return { error: 'pedido desconhecido' }
      const { data } = await supabase.auth.getSession()
      if (!data.session) return { error: 'login' }
      if (!resume?.trim()) return { error: 'sem currículo base' }
      const res = await fetch('/api/answers', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session.access_token}` },
        body: JSON.stringify({ auto: true, resume, job: payload?.job || '', questions: payload?.questions || [], prefs: { ...answerFacts(prefs), salMin: prefs.salMin, salaryText: prefs.salaryText } }),
      })
      const out = await res.json().catch(() => ({}))
      return res.ok ? { respostas: out.respostas || [] } : { error: out.error || `erro ${res.status}` }
    })
  }) // a cada render: sempre com o currículo e as Configurações atuais

  // Envia textos gerados + currículo + preferências para a extensão sempre que mudarem.
  useEffect(() => {
    if (!ext.installed) return
    let cancelled = false
    const platforms = {}
    if (gen) {
      for (const [id, cfg] of Object.entries(FIELDS)) {
        platforms[id] = []
        for (const [k, label] of Object.entries(cfg.keys)) {
          const v = gen?.[id]?.[k]
          const text = Array.isArray(v) ? v.map(String).join(', ') : String(v ?? '')
          if (text) platforms[id].push({ key: k, label, text })
        }
      }
    }
    // O anexo padrão é o PDF gerado do currículo base atual (não o arquivo antigo do cadastro).
    const push = (resumeFile) => !cancelled && ext.pushProfile({ platforms, resumeFile, prefs, skills: skills.confirmed, excluded: exclusionList(prefs, resume).all, workModes: acceptedModes(prefs), jobRegion: prefs.jobRegion || 'brasil', answerBank: prefs.answerBank || {},
      autoApply: autoCfg(prefs), confirmFirst: prefs.confirmFirst !== false, sentCount: apps.filter((a) => a.status && a.status !== 'Aguardando sua confirmação').length })
    const t = setTimeout(() => {
      if (!resume.trim()) { push(getLocal('resumeFile')); return }
      import('./cvPdf').then(({ basePdf }) => { const f = basePdf(resume); push({ name: f.name, type: f.type, dataUrl: f.dataUrl }) }).catch(() => push(getLocal('resumeFile')))
    }, 1500)
    return () => { cancelled = true; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ext.installed, gen, prefs, skills.confirmed, resume, apps.length])

  // Pré-preenche as Configurações com o currículo (uma vez; só campos vazios).
  useEffect(() => {
    if (!resume.trim() || (prefs.prefilledAt && prefs.prefillVersion >= 2)) return
    const r = prefillFromResume(resume, prefs, skills)
    setPrefs({ ...r.prefs, prefilledFields: r.filled })
    setSkills(r.skills)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume, prefs.prefilledAt, prefs.prefillVersion])

  const ready = resume.trim() || (prefs.linkedinUrl && prefs.linkedinHasHistory)
  if (!ready) return <Onboarding setResume={setResume} prefs={prefs} setPrefs={setPrefs} />

  // Adaptação por plataforma: fonte única (ver src/adaptation.js). Com análise,
  // o % é a nota da análise; sem ela, é o avanço do checklist — o mesmo número
  // no Painel, no Plano por plataforma e na análise.
  const adaptation = (p) => adaptationFor(p, checks, audit)

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <ReconcileWatcher ext={ext} prefs={prefs} setPrefs={setPrefs} resume={resume} setResume={setResume} />
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <h1 className="text-xl font-bold">Me Recruta</h1>
            <p className="text-sm text-slate-500">
              LinkedIn · Catho · Gupy · Indeed · Sólides — perfis adaptados, sem inventar habilidades
            </p>
          </div>
          {user && (
            <div className="flex items-center gap-3 text-sm text-slate-500">
              <span>{user.email}</span>
              <button onClick={onSignOut} className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Sair</button>
            </div>
          )}
          <nav className="flex w-full flex-wrap gap-1">
            {TABS.map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  tab === t ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {tab === 'Painel' && (
          <>
            <Dashboard adaptation={adaptation} apps={apps} skills={skills} setSkills={setSkills} ext={ext} prefs={prefs} setPrefs={setPrefs} resume={resume} goTo={setTab} />
            <div className="mt-10"><Search resume={resume} filters={filters} setFilters={setFilters} roles={roles} setRoles={setRoles} prefs={prefs} /></div>
          </>
        )}
        {tab === 'Mercado' && <Market ext={ext} prefs={prefs} setPrefs={setPrefs} skills={skills} resume={resume} goTo={setTab} />}
        {tab === 'Configurações' && <Prefs prefs={prefs} setPrefs={setPrefs} user={user} onSignOut={onSignOut} resume={resume} skills={skills} setSkills={setSkills} bankEdit={bankEdit} setBankEdit={setBankEdit} onBankEditDone={() => setBankEdit(null)} />}
        {tab === 'Plano por plataforma' && <>
          <ProfileAudit ext={ext} prefs={prefs} resume={resume} />
          <details className="mt-8"><summary className="cursor-pointer text-sm text-slate-600">Checklist geral por plataforma</summary><div className="mt-4"><Plan checks={checks} setChecks={setChecks} adaptation={adaptation} /></div></details>
        </>}
        {tab === 'Gerar perfis' && <Generate resume={resume} prefs={prefs} skills={skills} setSkills={setSkills} result={gen} setResult={setGen} goTo={setTab} />}
        {tab === 'Habilidades' && <Skills skills={skills} setSkills={setSkills} />}
        {tab === 'Candidaturas' && <><ApplyQueue ext={ext} prefs={prefs} setPrefs={setPrefs} apps={apps} setApps={setApps} resume={resume} onEditBankAnswer={(label) => { setBankEdit(label); setTab('Configurações') }} /><div className="h-6" /><Applications apps={apps} setApps={setApps} excluded={exclusionList(prefs, resume).all} ext={ext} resume={resume} /></>}
        {tab === 'Currículo base' && <Resume resume={resume} setResume={setResume} reset={() => { setResume(''); setRoles([]); setPrefs((p) => ({ ...p, linkedinHasHistory: false })) }} />}
        {tab === 'Enviar por e-mail' && <EmailSend resume={resume} prefs={prefs} />}
      </main>
    </div>
  )
}

function Dashboard({ adaptation, apps, skills, setSkills, ext, prefs, setPrefs, resume, goTo }) {
  const [openId, setOpenId] = useState(null)
  const fmt = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) } catch { return '' } }
  // Status de login: só a extensão informa (ela lê a página de cada site no seu navegador).
  // Exceção: a confirmação manual ("Já estou logada") preenche a lacuna quando a extensão
  // NÃO sabe o status — é o caso do Glassdoor, que a extensão nem vigia. Se a extensão
  // sabe positivamente que não há login, o "Não logado" dela continua valendo.
  const statusOf = (id) => {
    const manualAt = loginConfirmedAt(prefs, id)
    const e = ext.installed ? ext.status[id] : null
    if (manualAt && (!e || e.logged == null)) return { known: true, logged: true, manual: true, when: fmt(manualAt) }
    if (!e || e.logged == null) return { known: false, logged: false }
    const days = e.cookieExpiresAt ? Math.round((Date.parse(e.cookieExpiresAt) - Date.now()) / 864e5) : null
    return { known: true, logged: !!e.logged, account: e.account ? String(e.account) : '', when: e.checkedAt ? fmt(e.checkedAt) : '', expiresDays: days, watched: e.via === 'cookie' }
  }
  const logged = PLATFORMS.filter((p) => statusOf(p.id).logged).length
  const open = PLATFORMS.find((p) => p.id === openId)
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Plataformas logadas" value={ext.installed ? `${logged}/${PLATFORMS.length}` : '–'} />
        <Stat label="Candidaturas registradas" value={apps.length} />
        <Stat label="Habilidades pendentes de confirmação" value={skills.pending.length} warn={skills.pending.length > 0} />
      </div>

      {ext.installed ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <span>Extensão conectada (v{ext.version}). Clique em “Abrir login”, entre no site e o status atualiza sozinho aqui.</span>
          <button onClick={() => ext.checkAll()} className="rounded-lg bg-emerald-700 px-3 py-1.5 font-medium text-white">Verificar todas agora</button>
        </div>
      ) : isMobileApp() ? (
        <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900 shadow-sm">
          <p><strong>Use o Me Recruta no modo Muse</strong> — no celular não precisa instalar a extensão: o Muse abre as vagas no navegador, preenche com o kit e envia por você, todos os dias.</p>
          <p className="text-xs text-emerald-900/80">Toque no botão para abrir o painel do Modo Muse, com o prompt diário pronto para copiar e colar no chat com o Muse.</p>
          <button type="button" onClick={() => goTo('Candidaturas')} className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700">
            Utilize no modo Muse
          </button>
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm">
          <p><strong className="text-slate-800">Instale a extensão Me Recruta</strong> para o painel detectar sozinho em quais plataformas você está logado e analisar seus perfis.</p>
          <p className="text-xs text-slate-500">A extensão é opcional: sem ela você continua usando o painel, a fila, os currículos adaptados e o banco de respostas — só o envio automático precisa dela.</p>
          <InstallExtension />
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {PLATFORMS.map((p) => {
          const st = statusOf(p.id)
          return (
            <div key={p.id} className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-slate-400">
              <button type="button" onClick={() => setOpenId(p.id)} className="flex flex-1 flex-col p-5 text-left" aria-label={`Ver análise do ${p.name}`}>
                <div className="flex items-center gap-3">
                  <span className={`grid h-10 w-10 place-items-center rounded-lg font-bold text-white ${p.color}`}>{p.name[0]}</span>
                  <div className="flex-1">
                    <h2 className="font-semibold">{p.name}</h2>
                    <div className="text-xs">
                      {!ext.installed && !st.manual ? <span className="text-slate-400">{isMobileApp() ? 'Login conferido ao enviar com o Muse' : 'Instale a extensão para detectar o login'}</span>
                        : !st.known ? <span className="text-amber-700">Ainda não verificado — abra o site</span>
                        : st.logged ? <span className="font-medium text-emerald-600">● Logado{st.manual ? ' (confirmado por você)' : st.account ? ` como ${st.account}` : ''}</span>
                        : <span className="text-slate-400">○ Não logado</span>}
                      {st.known && <div className="text-slate-400">{st.manual ? 'Confirmado por você' : st.watched ? 'Conexão vigiada pela extensão' : 'Detectado ao visitar o site'} · {st.when}</div>}
                      {st.logged && st.expiresDays != null && st.expiresDays <= 7 && <div className="font-medium text-amber-700">Login expira em {Math.max(0, st.expiresDays)} dia(s): entre de novo</div>}
                      {ext.installed && st.known && !st.logged && st.watched && <div className="font-medium text-amber-700">Conexão perdida: clique em “Abrir login”</div>}
                    </div>
                  </div>
                </div>
                <p className="mt-3 flex-1 text-sm text-slate-500">{p.focus}</p>
                <div className="mt-4">
                  <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Perfil adaptado{adaptation(p).analyzed ? '' : ' (checklist)'}</span><span>{adaptation(p).percent}%</span></div>
                  <div className="h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${p.color}`} style={{ width: `${adaptation(p).percent}%` }} /></div>
                  <p className="mt-1 text-xs text-slate-400">{adaptation(p).detail}</p>
                </div>
                <span className="mt-4 text-sm font-medium text-sky-700">Ver o que melhorar →</span>
              </button>
              <div className="border-t border-slate-100 p-3">
                <a href={st.logged ? p.jobsUrl : p.loginUrl} target="_blank" rel="noreferrer"
                  className="block rounded-lg bg-slate-900 px-3 py-2 text-center text-sm font-medium text-white hover:bg-slate-700">
                  {st.logged ? `Abrir ${p.name}` : 'Abrir login'}
                </a>
                {!st.known && (
                  <button type="button" onClick={() => setPrefs((prev) => confirmLogin(prev, p.id))}
                    title="O Painel não detecta o login nesta plataforma: confirme você mesma que já entrou no site"
                    className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2 text-center text-sm font-medium text-slate-700 hover:bg-slate-50">
                    Já estou logada
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {open && (
        <PlatformDetail setPrefs={setPrefs} platform={open} status={statusOf(open.id)} ext={ext} prefs={prefs} skills={skills} setSkills={setSkills} resume={resume}
          onClose={() => setOpenId(null)} goTo={(t) => { setOpenId(null); goTo(t) }} />
      )}
    </div>
  )
}

function Stat({ label, value, warn }) {
  return (
    <div className={`rounded-xl border bg-white p-5 shadow-sm ${warn ? 'border-amber-300' : 'border-slate-200'}`}>
      <div className="text-sm text-slate-500">{label}</div>
      <div className={`mt-1 text-3xl font-bold ${warn ? 'text-amber-600' : ''}`}>{value}</div>
    </div>
  )
}

function Plan({ checks, setChecks, adaptation }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {PLATFORMS.map((p) => (
        <section key={p.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">{p.name}</h2>
            <span className="text-sm text-slate-500" title={adaptation(p).detail}>{adaptation(p).percent}%{adaptation(p).analyzed ? '' : ' (checklist)'}</span>
          </div>
          <ul className="space-y-2">
            {p.steps.map((s, i) => {
              const k = `${p.id}.${i}`
              return (
                <li key={k}>
                  <label className="flex cursor-pointer items-start gap-3 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-slate-900"
                      checked={!!checks[k]}
                      onChange={() => setChecks((c) => ({ ...c, [k]: !c[k] }))}
                    />
                    <span className={checks[k] ? 'text-slate-400 line-through' : ''}>{s}</span>
                  </label>
                </li>
              )
            })}
          </ul>
          <a href={p.jobsUrl} target="_blank" rel="noreferrer" className="mt-4 inline-block text-sm text-sky-700 hover:underline">
            Ver vagas no {p.name} →
          </a>
        </section>
      ))}
    </div>
  )
}

function Skills({ skills, setSkills }) {
  const [input, setInput] = useState('')
  const add = (where) => {
    const v = input.trim()
    if (!v || [...skills.confirmed, ...skills.pending].some((s) => s.toLowerCase() === v.toLowerCase())) return
    setSkills((s) => ({ ...s, [where]: [...s[where], v] }))
    setInput('')
  }
  const move = (name, from, to) =>
    setSkills((s) => ({ ...s, [from]: s[from].filter((x) => x !== name), [to]: to ? [...s[to], name] : undefined }))
  const remove = (name, from) => setSkills((s) => ({ ...s, [from]: s[from].filter((x) => x !== name) }))

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="mb-3 text-sm text-slate-600">
          <strong>Confirmadas</strong> = constam no seu currículo ou você confirmou. Só elas vão para os perfis.{' '}
          <strong>Pendentes</strong> = sugestões que precisam do seu “sim” antes de entrar.
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add('confirmed')}
            placeholder="Ex.: Excel avançado"
            className="min-w-60 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
          />
          <button onClick={() => add('confirmed')} className="rounded-lg bg-slate-900 px-4 py-2 text-sm text-white">
            Adicionar confirmada
          </button>
          <button onClick={() => add('pending')} className="rounded-lg border border-amber-400 px-4 py-2 text-sm text-amber-700">
            Adicionar como pendente
          </button>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <SkillList title="Confirmadas" items={skills.confirmed} tone="emerald"
          actions={(n) => <button onClick={() => remove(n, 'confirmed')} className="text-slate-400 hover:text-red-600">✕</button>} />
        <SkillList title="Pendentes de confirmação" items={skills.pending} tone="amber"
          actions={(n) => (
            <>
              <button onClick={() => move(n, 'pending', 'confirmed')} className="text-emerald-600 hover:underline">Confirmar</button>
              <button onClick={() => remove(n, 'pending')} className="text-slate-400 hover:text-red-600">Descartar</button>
            </>
          )} />
      </div>
    </div>
  )
}

function SkillList({ title, items, tone, actions }) {
  const tones = { emerald: 'bg-emerald-50 border-emerald-200', amber: 'bg-amber-50 border-amber-200' }
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-3 font-semibold">{title} <span className="text-slate-400">({items.length})</span></h2>
      {items.length === 0 && <p className="text-sm text-slate-400">Nenhuma ainda.</p>}
      <ul className="space-y-2">
        {items.map((n) => (
          <li key={n} className={`flex items-center justify-between rounded-lg border px-3 py-2 text-sm ${tones[tone]}`}>
            <span>{n}</span>
            <span className="flex gap-3 text-xs">{actions(n)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Applications({ apps, setApps, excluded, ext, resume }) {
  const empty = { platform: PLATFORMS[0].id, company: '', role: '', link: '', fit: '', status: STATUS[0] }
  const [copied, setCopied] = useState(false)
  const isBlocked = (c) => !!excludedBy(c, excluded)
  // Currículo enviado anexado (12/2026): abre o PDF exato que foi enviado
  // (mesma decisão do viewSentKit da fila: PDF guardado no servidor, PDF
  // regenerado do kit, ou PDF do navegador). Só leitura; falha mostra
  // mensagem na linha, sem crash.
  const [sentKitMsg, setSentKitMsg] = useState({ id: '', text: '' })
  const downloadDataUrl = (f) => {
    const a = document.createElement('a')
    a.href = f.dataUrl; a.download = f.name
    document.body.appendChild(a); a.click(); a.remove()
  }
  const viewSentKit = async (a) => {
    setSentKitMsg({ id: '', text: '' })
    const ref = a?.sentKit
    if (!ref) return
    try {
      if (ref.source === 'server') {
        const r = await getKit(ref.jobId)
        const source = pickSentKitSource({ ref, kitData: r?.ok ? r : null, extInstalled: !!ext?.installed })
        if (source === 'server-pdf') { window.open(r.pdf_url, '_blank', 'noopener,noreferrer'); return }
        if (source === 'server-regen') {
          const { jobPdf } = await import('./cvPdf')
          downloadDataUrl(jobPdf(resume, r.job.description || '', r.job.title || a.role))
          return
        }
        // Sem kit no servidor: cai no fluxo local abaixo.
      }
      const { jobPdf, basePdf } = await import('./cvPdf')
      if (ext?.installed) {
        const jt = await ext.jobText(a.link).catch(() => null)
        if (jt?.text) { downloadDataUrl(jobPdf(resume, jt.text, a.role)); return }
      }
      downloadDataUrl(basePdf(resume))
    } catch {
      setSentKitMsg({ id: a.id, text: 'Não consegui abrir o currículo enviado agora. Tente abrir o kit da vaga.' })
    }
  }
  const report = () => apps.map((a) => `${a.date} | ${cleanText(a.company) || 'empresa não informada na vaga'} | ${cleanText(a.role)} | ${PLATFORMS.find((p) => p.id === a.platform)?.name} | aderência ${a.fit ? `${a.fit}%` : 'não analisada'} | ${a.status}${a.externo ? ' · por fora' : ''}`).join('\n')
  const copy = async () => { try { await navigator.clipboard.writeText(report()); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* sem clipboard */ } }
  const [form, setForm] = useState(empty)
  const [filter, setFilter] = useState('todas')
  const [statusFilter, setStatusFilter] = useState('todos')
  const [page, setPage] = useState(1)
  const PAGE_SIZE = 10
  const filtered = useMemo(() => apps.filter((a) => (filter === 'todas' || a.platform === filter) && (statusFilter === 'todos' || a.status === statusFilter)), [apps, filter, statusFilter])
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const cur = Math.min(page, pages)
  const list = filtered.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE)

  const save = (e) => {
    e.preventDefault()
    if (!form.company || !form.role) return
    if (isBlocked(form.company)) return
    setApps((a) => [{ ...form, id: crypto.randomUUID?.() ?? String(Date.now()), date: new Date().toLocaleDateString('pt-BR') }, ...a])
    setForm(empty)
  }
  const field = 'rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900'

  return (
    <div className="space-y-6">
      <form onSubmit={save} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-7">
        <select className={field} value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
          {PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <input className={field} placeholder="Empresa" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
        <input className={`${field} md:col-span-2`} placeholder="Cargo" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} />
        <input className={field} placeholder="Link da vaga" value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} />
        <input className={field} type="number" min="0" max="100" placeholder="Aderência %" value={form.fit} onChange={(e) => setForm({ ...form, fit: e.target.value })} />
        {form.company && isBlocked(form.company) && <p className="text-sm text-red-600 md:col-span-6">Empresa na sua lista de exclusão (ou onde você já trabalhou) — não registrar/candidatar.</p>}
        <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white">Registrar</button>
      </form>

      {ext?.installed && ext.jobs.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-semibold">Vagas salvas pela extensão <span className="text-slate-400">({ext.jobs.length})</span></h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {ext.jobs.slice(0, 50).map((j) => (
              <li key={j.url} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 flex-1">
                  {/^https:\/\//.test(j.url) ? <a href={j.url} target="_blank" rel="noreferrer" className="font-medium text-sky-700 hover:underline">{cleanText(j.title)}</a> : cleanText(j.title)}
                  <span className="ml-2 text-slate-400">{PLATFORMS.find((p) => p.id === j.platform)?.name}</span>
                </span>
                <span className="flex gap-2">
                  <button onClick={() => setForm({ ...empty, platform: j.platform, role: String(j.title).slice(0, 120), link: j.url })} className="rounded border border-slate-300 px-2 py-1 text-xs">Registrar</button>
                  <button onClick={() => ext.removeJob(j.url)} className="text-xs text-slate-400 hover:text-red-600">Remover</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button onClick={copy} className="ml-auto order-last rounded-lg border border-slate-300 bg-white px-3 py-1">{copied ? 'Copiado!' : 'Copiar relatório'}</button>
        {['todas', ...PLATFORMS.map((p) => p.id)].map((f) => (
          <button key={f} onClick={() => { setFilter(f); setPage(1) }}
            className={`rounded-full px-3 py-1 ${filter === f ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200'}`}>
            {f === 'todas' ? 'Todas' : PLATFORMS.find((p) => p.id === f).name}
          </button>
        ))}
        <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1) }} className="rounded-full border border-slate-200 bg-white px-3 py-1" aria-label="Filtrar candidaturas por status">
          <option value="todos">Todos os status</option>
          {STATUS.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500">
            <tr>{['Data', 'Plataforma', 'Empresa', 'Cargo', 'Aderência', 'Status', 'Currículo', ''].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody>
            {filtered.length === 0 && <tr><td colSpan="8" className="px-4 py-6 text-center text-slate-400">Nenhuma candidatura neste filtro.</td></tr>}
            {list.map((a) => (
              <tr key={a.id} className="border-t border-slate-100">
                <td className="px-4 py-3">{a.date}</td>
                <td className="px-4 py-3">{PLATFORMS.find((p) => p.id === a.platform)?.name}</td>
                <td className="px-4 py-3">{cleanText(a.company) || <span className="text-slate-400" title="A vaga não informava a empresa">não informada na vaga</span>}</td>
                <td className="px-4 py-3">
                  {a.link ? <a href={a.link} target="_blank" rel="noreferrer" className="text-sky-700 hover:underline">{cleanText(a.role)}</a> : cleanText(a.role)}
                </td>
                <td className="px-4 py-3">{a.fit ? `${a.fit}%` : <span className="text-slate-400" title="Esta candidatura ainda não teve a aderência calculada">não analisada</span>}</td>
                <td className="px-4 py-3">
                  <select value={a.status} className="rounded border border-slate-200 px-2 py-1"
                    onChange={(e) => setApps((all) => all.map((x) => (x.id === a.id ? { ...x, status: e.target.value } : x)))}>
                    {STATUS.map((s) => <option key={s}>{s}</option>)}
                  </select>
                  {a.externo && <span className="ml-2 rounded bg-violet-100 px-1.5 py-0.5 text-xs font-medium text-violet-800" title="Enviada por fora da plataforma — só para o mapeamento">por fora</span>}
                </td>
                <td className="px-4 py-3">
                  {a.sentKit
                    ? <button onClick={() => viewSentKit(a)} title={sentKitLabel(a.sentKit)} className="text-xs text-sky-700 underline">Ver o currículo enviado</button>
                    : <span className="text-slate-300">—</span>}
                  {sentKitMsg.id === a.id && sentKitMsg.text && <span className="block text-xs text-rose-600">{sentKitMsg.text}</span>}
                </td>
                <td className="px-4 py-3 text-right">
                  <button onClick={() => setApps((all) => all.filter((x) => x.id !== a.id))} className="text-slate-400 hover:text-red-600">✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length > PAGE_SIZE && (
        <div className="flex items-center justify-between text-sm text-slate-500">
          <span>Mostrando {list.length} de {filtered.length} candidatura(s) · página {cur} de {pages}</span>
          <span className="flex gap-2">
            <button disabled={cur <= 1} onClick={() => setPage(cur - 1)} className="rounded border border-slate-300 bg-white px-3 py-1 disabled:opacity-50">← Anterior</button>
            <button disabled={cur >= pages} onClick={() => setPage(cur + 1)} className="rounded border border-slate-300 bg-white px-3 py-1 disabled:opacity-50">Próxima →</button>
          </span>
        </div>
      )}
    </div>
  )
}

function Resume({ resume, setResume, reset }) {
  // O texto é salvo neste navegador a cada tecla (useStored) e sincronizado com
  // a conta em até ~1s. O carimbo abaixo acaba com a dúvida "será que salvou?".
  const [savedAt, setSavedAt] = useState(null)
  const [savedNow, setSavedNow] = useState(false)
  useEffect(() => {
    if (!resume) return
    const t = setTimeout(() => { setSavedAt(new Date()); setSavedNow(false) }, 900)
    return () => clearTimeout(t)
  }, [resume])
  const saveNow = () => {
    setLocal('er.resume', resume)
    setSavedAt(new Date())
    setSavedNow(true)
  }
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Currículo base (fonte da verdade)</h2>
        <span className="flex items-center gap-2">
          {savedAt && <span className="text-xs text-emerald-700">{formatSavedAt(savedAt)}{savedNow ? ' — salvo agora' : ' — salvo automaticamente'}</span>}
          <button onClick={saveNow} disabled={!resume?.trim()} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50">Salvar agora</button>
          <button onClick={reset} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">Anexar outro currículo</button>
        </span>
      </div>
      <p className="mb-3 text-sm text-slate-500">
        Cole aqui o texto do seu currículo. Toda adaptação de perfil parte dele — nada entra nos perfis que não esteja aqui
        ou na lista de habilidades confirmadas.
      </p>
      <textarea value={resume} onChange={(e) => setResume(e.target.value)} rows={22}
        className="w-full rounded-lg border border-slate-300 p-3 font-mono text-sm outline-none focus:border-slate-900"
        placeholder="Nome, contato, resumo, experiências, formação, idiomas, competências..." />
    </div>
  )
}

// Edição de uma resposta do banco: o valor inicial vem da prop e o componente
// remonta por chave, sem setState dentro de effect.
function BankAnswerEdit({ value, onSave, onCancel }) {
  const [v, setV] = useState(value)
  return (
    <span className="block">
      <textarea value={v} onChange={(e) => setV(e.target.value)} rows={2} autoFocus
        className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-xs outline-none focus:border-slate-900" />
      <span className="mt-1 flex gap-2">
        <button type="button" onClick={() => onSave(v)} className="rounded bg-slate-900 px-2 py-1 text-white">Salvar</button>
        <button type="button" onClick={onCancel} className="text-slate-500">Cancelar</button>
      </span>
    </span>
  )
}

function Prefs({ prefs, setPrefs, user, onSignOut, resume, skills, setSkills, bankEdit, setBankEdit, onBankEditDone }) {  const [fillMsg, setFillMsg] = useState('')
  const refill = () => {
    const r = prefillFromResume(resume, prefs, skills)
    setPrefs({ ...r.prefs, prefilledFields: r.filled }); setSkills(r.skills)
    setFillMsg(r.filled.length ? `Preenchido a partir do currículo: ${r.filled.join(', ')}.` : 'Nada novo para preencher: os campos já têm valor ou o currículo não traz essa informação.')
  }
  const [confirmDel, setConfirmDel] = useState(false)
  const [delBusy, setDelBusy] = useState(false)
  const f = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900'
  const set = (k) => (e) => setPrefs({ ...prefs, [k]: e.target.value })
  const L = ({ label, children, wide }) => (
    <label className={`block text-sm ${wide ? 'md:col-span-2' : ''}`}><span className="mb-1 block font-medium text-slate-600">{label}</span>{children}</label>
  )
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
        <span>
          {fillMsg || (prefs.prefilledFields?.length
            ? `Pré-preenchido com o seu currículo: ${prefs.prefilledFields.join(', ')}. Confira e ajuste.`
            : 'Os campos são pré-preenchidos com o seu currículo. Confira e ajuste.')}
        </span>
        <button type="button" disabled={!resume?.trim()} onClick={refill}
          className="rounded-lg border border-sky-300 bg-white px-3 py-1.5 font-medium disabled:opacity-50">Preencher com base no currículo</button>
      </div>
      <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-2">
        {L({ label: 'Nome completo', children: <input className={f} value={prefs.name} onChange={set('name')} /> })}
        {L({ label: 'Fonte da verdade', children: (
          <select className={f} value={prefs.source} onChange={set('source')}>
            {['Currículo em anexo', 'LinkedIn', 'Site pessoal'].map((o) => <option key={o}>{o}</option>)}
          </select>) })}
        <RoleChips prefs={prefs} setPrefs={setPrefs} />
        <div className="text-sm md:col-span-2">
          <span className="mb-1 block font-medium text-slate-600">Áreas de interesse (para o envio por e-mail e o futuro diretório de empresas)</span>
          <div className="flex flex-wrap gap-2">
            {CNAE_AREAS.map((a) => {
              const sel = Array.isArray(prefs.cnaeAreas) ? prefs.cnaeAreas : []
              const on = sel.includes(a.id)
              return (
                <button key={a.id} type="button" aria-pressed={on} title={`CNAEs: ${a.cnaes.join(', ')}`}
                  onClick={() => setPrefs((p) => ({ ...p, cnaeAreas: on ? sel.filter((x) => x !== a.id) : [...sel, a.id] }))}
                  className={`rounded-full border px-3 py-1 ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-600'}`}>
                  {a.label}
                </button>
              )
            })}
          </div>
          <span className="mt-1 block text-xs text-slate-400">O rascunho do e-mail usa a área da empresa (pelo CNAE dela). Na próxima fase, o diretório de empresas filtra por essas áreas, pelo porte e pelo selo Great Place to Work.</span>
        </div>
        {L({ label: 'Perfil do LinkedIn', wide: true, children: <input className={f} placeholder="https://www.linkedin.com/in/seu-nome" value={prefs.linkedinUrl || ''} onChange={set('linkedinUrl')} /> })}
        {L({ label: 'Onde ficam as vagas', children: (
          <select className={f} value={prefs.jobRegion || 'brasil'} onChange={set('jobRegion')}>
            <option value="brasil">Só vagas no Brasil</option>
            <option value="ambos">Brasil e exterior</option>
            <option value="exterior">Só vagas no exterior</option>
          </select>) })}
        <div className="text-sm md:col-span-2">
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-slate-900" checked={!!prefs.lusofonoSearch} onChange={(e) => setPrefs((p) => ({ ...p, lusofonoSearch: e.target.checked }))} />
            <span><span className="font-medium text-slate-700">Buscar vagas fora do Brasil (países de língua portuguesa)</span>
              <span className="block text-xs text-slate-500">Quando ligado, as buscas do LinkedIn, Indeed e Glassdoor passam a mirar Portugal, Angola, Moçambique, Cabo Verde, Guiné-Bissau, São Tomé e Príncipe e Timor-Leste (Portugal primeiro), só remoto, nos mesmos cargos de foco. Gupy, Catho e Sólides continuam só no Brasil. A fila, o kit e o envio não mudam. A pretensão para vagas de fora segue a regra do prompt diário, não o valor em reais do banco.</span></span>
          </label>
        </div>
        {L({ label: 'Cidade para vaga presencial', children: <input className={f} placeholder="Cidade/UF" value={prefs.city} onChange={set('city')} /> })}
        <div className="text-sm">
          <span className="mb-1 block font-medium text-slate-600">Modalidades que aceito</span>
          <div className="flex flex-wrap gap-2">
            {MODES.map((m) => {
              const cur = acceptedModes(prefs), on = cur.includes(m.id)
              return (
                <label key={m.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300'}`}>
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => {
                    const next = on ? cur.filter((x) => x !== m.id) : [...cur, m.id]
                    if (next.length) setPrefs((p) => ({ ...p, workModes: MODES.map((x) => x.id).filter((x) => next.includes(x)), remote: next.includes('remoto') ? 'sim' : 'não' }))
                  }} />{m.label}
                </label>
              )
            })}
          </div>
          <span className="mt-1 block text-xs text-slate-400">Vagas de outras modalidades ficam de fora da análise e das candidaturas.</span>
        </div>
        {L({ label: 'Salário mínimo que aceito (R$)', children: <input type="number" className={f} value={prefs.salMin} onChange={set('salMin')} /> })}
        {L({ label: 'Pretensão ideal (R$)', children: <input type="number" className={f} value={prefs.salMax} onChange={set('salMax')} /> })}
        {L({ label: 'Empresas excluídas (separe por vírgula)', wide: true, children: <textarea rows={2} className={f} placeholder="ou deixe vazio" value={prefs.blocked} onChange={set('blocked')} /> })}
        <div className="text-sm md:col-span-2">
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-slate-900" checked={prefs.skipPastEmployers !== false} onChange={(e) => setPrefs((p) => ({ ...p, skipPastEmployers: e.target.checked }))} />
            <span><span className="font-medium text-slate-700">Não me candidatar a empresas onde já trabalhei</span>
              <span className="block text-xs text-slate-500">{exclusionList({ skipPastEmployers: true }, resume).past.join(', ') || 'Nenhuma empresa encontrada na experiência do currículo base.'}</span></span>
          </label>
        </div>
        <div className="text-sm md:col-span-2 rounded-lg border border-slate-200 p-3">
          {(() => {
            const a = autoCfg(prefs)
            const save = (next) => setPrefs((p) => ({ ...p, autoApply: { ...autoCfg(p), ...next } }))
            const plat = (id, patch) => save({ platforms: { ...a.platforms, [id]: { ...a.platforms[id], ...patch } } })
            return (<>
            <label className="flex items-center gap-2 font-medium text-slate-700"><input type="checkbox" className="h-4 w-4 accent-slate-900" checked={a.enabled} onChange={(e) => save({ enabled: e.target.checked })} />Candidatura automática diária</label>
            <p className="mb-2 text-xs text-slate-500">Uma vez por dia, a partir do horário escolhido e com o Chrome aberto, a extensão busca vagas novas das suas vagas de foco e modalidades, pula ex-empregadores e vagas já enviadas, e se candidata até o limite de cada plataforma. Questionários usam só o seu banco de respostas; o resto fica para você responder. Só envia nas plataformas em que você está conectada.</p>
            <label className="mb-2 flex items-center gap-2">a partir das <select value={a.hour} onChange={(e) => save({ hour: Number(e.target.value) })} className="rounded border border-slate-300 px-2 py-1">{Array.from({ length: 15 }, (_, h) => h + 7).map((h) => <option key={h} value={h}>{h}h</option>)}</select></label>
            <ul className="divide-y divide-slate-100 rounded border border-slate-200">
              {AUTO_PLATFORMS.map((p) => { const c = a.platforms[p.id] || { on: false, limit: p.limit }; return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="font-medium">{p.name}{p.note && <span className="ml-1 text-xs font-normal text-slate-400">({p.note})</span>}</span>
                  <span className="flex items-center gap-3">
                    <label className="flex items-center gap-1 text-xs">até <input type="number" min="0" max="50" value={c.limit} onChange={(e) => plat(p.id, { limit: Math.max(0, Math.min(50, Number(e.target.value) || 0)) })} className="w-14 rounded border border-slate-300 px-1.5 py-0.5" /> por dia</label>
                    {p.ready ? (
                      <button type="button" onClick={() => plat(p.id, { on: !c.on })} className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${c.on && a.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{c.on ? (a.enabled ? <><Pause className="h-3 w-3" aria-hidden="true" />Ligado · pausar</> : 'Ligado (geral desligado)') : <><Play className="h-3 w-3" aria-hidden="true" />Pausado · retomar</>}</button>
                    ) : (
                      <span className="text-xs text-slate-400">só manual — sem envio automático</span>
                    )}
                  </span>
                </li>) })}
            </ul>
            <label className="mt-2 flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" className="h-3.5 w-3.5 accent-slate-900" checked={prefs.confirmFirst !== false} onChange={(e) => setPrefs((p) => ({ ...p, confirmFirst: e.target.checked }))} />Pedir minha confirmação nas 3 primeiras candidaturas</label>
          </>) })()}
        </div>
        <div className="text-sm md:col-span-2">
          <span className="mb-1 block font-medium text-slate-600">Banco de respostas de questionários</span>
          {bankEdit && <p className="mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">Editando a resposta para: “{bankEdit}” (veio da fila — “Precisa de você”).</p>}
          {Object.keys(prefs.answerBank || {}).length === 0
            ? <span className="text-xs text-slate-400">Vazio. Quando você responder um questionário de vaga, pode guardar as respostas para perguntas iguais.</span>
            : <ul className="space-y-1">{Object.entries(prefs.answerBank).map(([k, v]) => {
              const editing = bankEdit && qkey(bankEdit) === k
              return (
                <li key={k} className={`flex items-start justify-between gap-2 rounded border p-2 text-xs ${editing ? 'border-amber-400 bg-amber-50' : 'border-slate-200'}`}>
                  {editing ? (
                    <span className="flex-1">
                      <span className="block text-slate-500">{k}</span>
                      <BankAnswerEdit key={k} value={v}
                        onSave={(val) => { setPrefs((p) => ({ ...p, answerBank: { ...(p.answerBank || {}), [k]: val.trim() } })); onBankEditDone?.() }}
                        onCancel={() => onBankEditDone?.()} />
                    </span>
                  ) : (
                    <>
                      <span><span className="block text-slate-500">{k}</span><span className="text-slate-800">{v}</span></span>
                      <span className="flex gap-2">
                        <button type="button" onClick={() => { setBankEdit?.(k); }} className="text-sky-700 hover:underline">Editar</button>
                        <button type="button" onClick={() => setPrefs((p) => { const b = { ...(p.answerBank || {}) }; delete b[k]; return { ...p, answerBank: b } })} className="text-slate-400 hover:text-red-600">Apagar</button>
                      </span>
                    </>
                  )}
                </li>
              )
            })}</ul>}
        </div>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm">
        <h2 className="mb-2 font-semibold text-slate-800">Regras fixas do agente</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Não marcar “aberto a oportunidades” nem usar linguagem de urgência/disponibilidade imediata.</li>
          <li>Não inventar habilidades, experiências ou certificações; novidades vão para “Pendentes”.</li>
          <li>Aderência avaliada pelo conjunto dos requisitos; pular só quando atende a poucos.</li>
          <li>As 3 primeiras candidaturas ficam “Aguardando sua confirmação” antes do envio.</li>
          <li>Ordem: candidatura simplificada do LinkedIn primeiro, depois as mais trabalhosas, uma por vez.</li>
          <li>Cadastro novo ou login: o agente para e pede para você fazer.</li>
        </ul>
      </div>
      {user && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm">
          <h2 className="mb-2 font-semibold text-slate-800">Conta e dados</h2>
          <p>Conectado como <strong>{user.email}</strong>. Seus dados ficam na sua conta Me Recruta (servidor em São Paulo) e neste navegador.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {!confirmDel ? (
              <button onClick={() => setConfirmDel(true)} className="rounded-lg border border-red-300 px-3 py-1.5 font-medium text-red-700 hover:bg-red-50">Apagar meus dados</button>
            ) : (
              <>
                <span className="self-center text-red-700">Apaga currículos, perfis gerados, candidaturas e preferências. Não dá para desfazer.</span>
                <button disabled={delBusy} onClick={async () => { setDelBusy(true); await deleteMyData(); onSignOut() }}
                  className="rounded-lg bg-red-700 px-3 py-1.5 font-medium text-white disabled:opacity-50">{delBusy ? 'Apagando…' : 'Confirmar exclusão'}</button>
                <button onClick={() => setConfirmDel(false)} className="rounded-lg border border-slate-300 px-3 py-1.5">Cancelar</button>
              </>
            )}
          </div>
          <p className="mt-2 text-xs text-slate-400">Para encerrar também a conta de login, escreva para merecrutaai@gmail.com.</p>
        </div>
      )}
    </div>
  )
}

function RoleChips({ prefs, setPrefs }) {
  const [txt, setTxt] = useState('')
  const sel = String(prefs.roles || '').split(',').map((s) => s.trim()).filter(Boolean)
  const opts = [...new Set([...(prefs.marketRoles || []), ...sel])]
  const save = (list) => setPrefs((p) => ({ ...p, roles: list.join(', ') }))
  const toggle = (r) => save(sel.includes(r) ? sel.filter((x) => x !== r) : [...sel, r])
  const main = (r) => save([r, ...sel.filter((x) => x !== r)])
  const add = () => { const r = txt.trim(); if (r && !sel.includes(r)) save([...sel, r]); setTxt('') }
  return (
    <div className="text-sm md:col-span-2">
      <span className="mb-1 block font-medium text-slate-600">Vagas de foco (marque quantas quiser; ★ = principal)</span>
      <div className="flex flex-wrap items-center gap-2">
        {opts.map((r) => {
          const on = sel.includes(r); const isMain = sel[0] === r
          return (
            <span key={r} className={`flex items-center gap-1 rounded-full border py-1 pl-1 pr-3 ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-600'}`}>
              <button type="button" title={isMain ? 'Vaga principal' : 'Tornar principal'} disabled={!on} onClick={() => main(r)}
                className={`grid h-6 w-6 place-items-center rounded-full ${isMain ? 'text-amber-300' : on ? 'text-slate-400 hover:text-amber-200' : 'text-slate-300'}`}>★</button>
              <button type="button" aria-pressed={on} onClick={() => toggle(r)}>{r}</button>
            </span>
          )
        })}
        <input value={txt} onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
          placeholder="Adicionar cargo" className="w-44 rounded-full border border-slate-300 px-3 py-1 outline-none focus:border-slate-900" />
      </div>
      {!prefs.marketRoles?.length && <p className="mt-1 text-xs text-slate-400">Dica: a aba Mercado sugere cargos pelo seu currículo e traz as opções para cá.</p>}
    </div>
  )
}
