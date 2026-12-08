// Confirmação manual de login por plataforma (12/2026). Puro e testável em Node.
//
// O problema: o login do Glassdoor nunca é detectado — a extensão só vigia
// 5 plataformas (LOGIN_URL/ER_SITES em extension/background.js não têm
// glassdoor, e o manifest não tem content script para glassdoor.com), então
// `ext.status.glassdoor` nunca existe e o Painel mostra "Ainda não
// verificado" para sempre, mesmo depois de a pessoa entrar no Glassdoor.
//
// A correção: a própria pessoa confirma que está logada ("Já estou logada").
// A confirmação vive em `prefs.loginConfirmed` (objeto plataforma → ISO da
// data), ou seja, persiste na conta pelo `useStored('er.prefs', ...)` —
// localStorage + tabela user_state, como o resto das preferências. Nenhuma
// tabela nova, nenhuma detecção inventada: o texto deixa claro que foi a
// pessoa quem confirmou, nunca a extensão.
//
// Regra de precedência (em `statusOf`, src/App.jsx): a confirmação manual só
// preenche a lacuna — quando a extensão NÃO sabe o status (known:false). Se
// a extensão sabe positivamente que não há login (cookie expirado, por
// exemplo), o "Não logado" dela continua valendo; a pessoa confirma de novo
// depois de entrar. Sem extensão, a confirmação vale direto.
import { PLATFORMS } from './platforms.js'

const KNOWN_IDS = new Set(PLATFORMS.map((p) => p.id))

export function isKnownPlatform(platformId) {
  return KNOWN_IDS.has(platformId)
}

function readConfirmed(prefs) {
  const c = prefs && typeof prefs === 'object' ? prefs.loginConfirmed : null
  return c && typeof c === 'object' && !Array.isArray(c) ? c : {}
}

// Data (ISO) em que a pessoa confirmou o login na plataforma, ou ''.
export function loginConfirmedAt(prefs, platformId) {
  const v = readConfirmed(prefs)[platformId]
  return typeof v === 'string' && v.trim() ? v : ''
}

export function isLoginConfirmed(prefs, platformId) {
  return !!loginConfirmedAt(prefs, platformId)
}

// Registra a confirmação manual (novo objeto prefs; nada mais muda).
// Plataforma desconhecida ou prefs inválido: devolve prefs sem tocar.
export function confirmLogin(prefs, platformId, now = new Date()) {
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return prefs
  if (!isKnownPlatform(platformId)) return prefs
  const at = now instanceof Date && !Number.isNaN(now.getTime()) ? now.toISOString() : new Date().toISOString()
  return { ...prefs, loginConfirmed: { ...readConfirmed(prefs), [platformId]: at } }
}

// Remove a confirmação manual de uma plataforma (novo objeto prefs).
// Sem confirmação naquela plataforma: devolve prefs sem tocar.
export function clearLoginConfirm(prefs, platformId) {
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return prefs
  const confirmed = readConfirmed(prefs)
  if (!(platformId in confirmed)) return prefs
  const next = { ...confirmed }
  delete next[platformId]
  return { ...prefs, loginConfirmed: next }
}
