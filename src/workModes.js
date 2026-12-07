// Modalidades de trabalho aceitas: seleção múltipla em Configurações.
export const MODES = [
  { id: 'remoto', label: 'Remoto', gupy: 'remote' },
  { id: 'hibrido', label: 'Híbrido', gupy: 'hybrid' },
  { id: 'presencial', label: 'Presencial', gupy: 'on-site' },
]

// Compatível com o campo antigo "Aceita remoto? sim/não".
export function acceptedModes(prefs) {
  if (Array.isArray(prefs?.workModes) && prefs.workModes.length) return prefs.workModes
  return prefs?.remote === 'não' ? ['hibrido', 'presencial'] : ['remoto', 'hibrido', 'presencial']
}
export const allModes = (modes) => MODES.every((m) => modes.includes(m.id))

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
// Detecta a modalidade em um texto de vaga (título, cabeçalho, descrição). Retorna lista (pode ter mais de uma) ou [].
export function detectModes(text) {
  const t = norm(text)
  const out = []
  if (/\b(100% remoto|remoto|remota|home ?office|trabalho remoto|remote|anywhere|teletrabalho)\b/.test(t)) out.push('remoto')
  if (/\b(hibrido|hibrida|hybrid|\d ?x por semana|dias presenciais|dias no escritorio)\b/.test(t)) out.push('hibrido')
  if (/\b(presencial|on-?site|no local|100% presencial)\b/.test(t) && !/dias presenciais/.test(t)) out.push('presencial')
  // "Híbrido" costuma vir com "presencial" (ex.: "3 dias presenciais"); remoto + presencial = provável híbrido.
  if (out.includes('hibrido')) return ['hibrido']
  return out
}

// A vaga serve? unknown = não deu para saber pela informação disponível.
export function modeFit(jobModes, accepted) {
  if (!jobModes?.length) return 'unknown'
  return jobModes.some((m) => accepted.includes(m)) ? 'ok' : 'no'
}
export const gupyMode = (w) => MODES.find((m) => m.gupy === w)?.id || ''
export const modeLabel = (ids) => ids.map((id) => MODES.find((m) => m.id === id)?.label || id).join(', ')
