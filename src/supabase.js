import { createClient } from '@supabase/supabase-js'
import { useEffect, useRef, useState } from 'react'

// Chave publicável: feita para ficar no navegador. A segurança vem das regras (RLS) do banco.
const URL = import.meta.env.VITE_SUPABASE_URL
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
// Sessão persistente e renovada sozinha; cada aparelho tem a sua (sair aqui não derruba os outros).
export const supabase = URL && KEY ? createClient(URL, KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'mr-auth' },
}) : null
const LEGACY_KEY = URL ? `sb-${new globalThis.URL(URL).hostname.split('.')[0]}-auth-token` : ''
// Migra a sessão salva com o nome antigo (para ninguém precisar entrar de novo).
try { if (LEGACY_KEY && !localStorage.getItem('mr-auth') && localStorage.getItem(LEGACY_KEY)) localStorage.setItem('mr-auth', localStorage.getItem(LEGACY_KEY)) } catch { /* sem storage */ }

// ---- Estado do usuário: localStorage (rápido, offline) + tabela user_state (conta) ----
let uid = 'local'
const lk = (key) => `mr:${uid}:${key}`

export function getLocal(key, fallback = null) {
  try { const raw = localStorage.getItem(lk(key)); return raw ? JSON.parse(raw) : fallback } catch { return fallback }
}
export function setLocal(key, value) {
  try { localStorage.setItem(lk(key), JSON.stringify(value)) } catch { /* sem espaço */ }
}

// Carrega o que está na conta para o navegador antes de abrir o painel.
export async function initStore(userId) {
  uid = userId || 'local'
  if (!supabase || !userId) return
  const { data, error } = await supabase.from('user_state').select('key,value')
  if (error) throw error
  for (const row of data) setLocal(row.key, row.value)
}

const timers = new Map()
// Envia o estado para a conta (debounce de 800ms); exportado para a aba
// de busca gravar a marca de busca (Search.jsx) sem passar pelo useStored.
export function pushRemote(key, value) {
  if (!supabase || uid === 'local') return
  clearTimeout(timers.get(key))
  timers.set(key, setTimeout(async () => {
    timers.delete(key)
    await supabase.from('user_state').upsert({ user_id: uid, key, value }, { onConflict: 'user_id,key' })
  }, 800))
}

export function useStored(key, initial) {
  const [value, setValue] = useState(() => getLocal(key, initial))
  const first = useRef(true)
  useEffect(() => {
    setLocal(key, value)
    if (first.current) { first.current = false; return } // não reenvia o que acabou de vir da conta
    pushRemote(key, value)
  }, [key, value])
  return [value, setValue]
}

// Guarda o arquivo original do currículo na pasta privada do usuário.
export async function uploadResume(file) {
  if (!supabase || uid === 'local') return null
  const ext = (file.name.split('.').pop() || 'pdf').toLowerCase()
  const path = `${uid}/curriculo-${Date.now()}.${ext}`
  const { error } = await supabase.storage.from('resumes').upload(path, file, { contentType: file.type || undefined, upsert: false })
  if (error) throw error
  return path
}

// LGPD: apaga dados do painel e currículos guardados. (A conta de login em si é removida pelo suporte.)
export async function deleteMyData() {
  if (!supabase || uid === 'local') return
  const { data: files } = await supabase.storage.from('resumes').list(uid, { limit: 1000 })
  if (files?.length) await supabase.storage.from('resumes').remove(files.map((f) => `${uid}/${f.name}`))
  await supabase.from('user_state').delete().eq('user_id', uid)
  try { Object.keys(localStorage).filter((k) => k.startsWith(`mr:${uid}:`)).forEach((k) => localStorage.removeItem(k)) } catch { /* */ }
}
