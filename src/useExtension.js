import { useCallback, useEffect, useRef, useState } from 'react'

// Conversa com a extensão "Me Recruta Copiloto" pela ponte (content/bridge.js).
export default function useExtension() {
  const [installed, setInstalled] = useState(false)
  const [version, setVersion] = useState('')
  const [status, setStatus] = useState({})
  const [jobs, setJobs] = useState([])
  const [snapshots, setSnapshots] = useState({})
  const [skillsJob, setSkillsJob] = useState(null)
  const [cathoJob, setCathoJob] = useState(null)
  const [applyJob, setApplyJob] = useState(null)
  const pending = useRef(new Map())
  const askHandler = useRef(null)
  const seq = useRef(0)

  const request = useCallback((type, payload) => new Promise((resolve) => {
    const reqId = `r${++seq.current}`
    pending.current.set(reqId, resolve)
    window.postMessage({ source: 'er-app', type, payload, reqId }, window.location.origin)
    setTimeout(() => { if (pending.current.delete(reqId)) resolve(null) }, 120000)
  }), [])

  const refresh = useCallback(async () => {
    const [s, j, sn, sj, cj, aj] = await Promise.all([request('status:get'), request('jobs:get'), request('snapshot:get'), request('skillsjob:get'), request('cathojob:get'), request('applyjob:get')])
    setApplyJob(aj || null)
    setSkillsJob(sj || null)
    setCathoJob(cj || null)
    if (s) setStatus(s)
    if (Array.isArray(j)) setJobs(j)
    if (sn && typeof sn === 'object') setSnapshots(sn)
  }, [request])

  useEffect(() => {
    const onMsg = (e) => {
      if (e.source !== window || e.origin !== window.location.origin) return
      const m = e.data
      if (!m || m.source !== 'er-ext') return
      if (m.type === 'pong') {
        setInstalled((was) => { if (!was) setTimeout(() => { request('conn:check').finally(refresh) }, 0); return true })
        setVersion(String(m.version || ''))
      } else if (m.type === 'reply') {
        const r = pending.current.get(m.reqId)
        if (r) { pending.current.delete(m.reqId); r(m.data) }
      } else if (m.type === 'ask') {
        const h = askHandler.current
        Promise.resolve(h ? h(m.kind, m.payload) : { error: 'o app ainda não está pronto (faça login no Me Recruta)' })
          .catch((err) => ({ error: String(err?.message || err) }))
          .then((data) => window.postMessage({ source: 'er-app', type: 'ask-reply', reqId: m.reqId, data }, window.location.origin))
      } else if (m.type === 'changed') {
        refresh()
      }
    }
    window.addEventListener('message', onMsg)
    window.postMessage({ source: 'er-app', type: 'ping' }, window.location.origin)
    return () => window.removeEventListener('message', onMsg)
  }, [refresh])

  return {
    installed, version, status, jobs, snapshots, refresh,
    setAskHandler: (fn) => { askHandler.current = fn },
    applyPause: () => request('apply:pause'),
    applyResume: () => request('apply:resume'),
    applyStop: () => request('apply:stop'),
    fetchProfile: (platform) => request('profile:fetch', { platform }),
    skillsJob,
    readSkills: () => request('skills:read'),
    applySkills: (plan) => request('skills:apply', { plan }),
    marketFetch: (terms, modes) => request('market:fetch', { terms, modes }),
    cathoJob,
    applyJob,
    applyJobs: (items) => request('apply:run', { items }),
    setJobCv: (url, file) => request('cv:set', { url, file }),
    jobText: (url) => request('job:text', { url }),
    dailyStatus: () => request('daily:status'),
    checkConnections: async () => { const st = await request('conn:check'); if (st) setStatus(st); return st },
    dailyRun: () => request('daily:run'),
    clearAutoFound: () => request('autofound:clear'),
    applyJobGet: async () => { const j = await request('applyjob:get'); setApplyJob(j || null); return j },
    profileFull: (platform) => request('profile:full', { platform }),
    profileText: (platform) => request('profile:text', { platform }),
    indeedProfileApply: (steps) => request('indeedprofile:apply', { steps }),
    solidesApply: (steps) => request('solides:apply', { steps }),
    cathoRead: () => request('catho:read'),
    cathoApply: (steps) => request('catho:apply', { steps }),
    cathoJobGet: async () => { const j = await request('cathojob:get'); setCathoJob(j || null); return j },
    checkAll: () => request('check:all'),
    pushProfile: (profile) => request('profile:set', { profile }),
    removeJob: async (url) => { const j = await request('jobs:remove', { url }); if (Array.isArray(j)) setJobs(j) },
  }
}
