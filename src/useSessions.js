import { useEffect, useState } from 'react'

// Status de login verificado pelo agente no navegador e gravado no db do artifact.
// Cada doc em "sessions/<plataforma>": { logged, account, checkedAt, note }.
const norm = (snap) => {
  const list = Array.isArray(snap) ? snap : snap?.docs || []
  const out = {}
  for (const d of list) {
    const data = typeof d?.data === 'function' ? d.data() : d?.data ?? d
    const id = d?.id ?? data?.id
    if (id && data) out[String(id).split('/').pop()] = data
  }
  return out
}

export default function useSessions() {
  const [sessions, setSessions] = useState({})
  const [available, setAvailable] = useState(null)
  useEffect(() => {
    let unsub, alive = true
    if (!window.claude?.use) { setAvailable(false); return }
    window.claude.use('db').then((db) => {
      if (!alive) return
      if (!db) { setAvailable(false); return }
      setAvailable(true)
      try {
        unsub = db.collection('sessions').onSnapshot((snap) => alive && setSessions(norm(snap)), () => {})
      } catch { setAvailable(false) }
    }).catch(() => alive && setAvailable(false))
    return () => { alive = false; try { typeof unsub === 'function' && unsub() } catch { /* */ } }
  }, [])
  return { sessions, available }
}
