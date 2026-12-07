// Configuração do envio automático: liga geral, horário e, por plataforma, ligar/pausar e limite diário.
// Contas novas começam com ele ligado; as 3 primeiras candidaturas sempre pedem confirmação.
export const AUTO_PLATFORMS = [
  { id: 'catho', name: 'Catho', ready: true, limit: 10 },
  { id: 'linkedin', name: 'LinkedIn', ready: true, limit: 5, note: 'Candidatura simplificada' },
  { id: 'indeed', name: 'Indeed', ready: true, limit: 5, note: 'Candidatura simplificada do Indeed' },
  { id: 'gupy', name: 'Gupy', ready: false, limit: 5 },
  { id: 'solides', name: 'Sólides', ready: false, limit: 5 },
]
export const DEFAULT_AUTO = { enabled: true, hour: 9, platforms: Object.fromEntries(AUTO_PLATFORMS.map((p) => [p.id, { on: p.ready, limit: p.limit }])) }

// Aceita o formato antigo ({ enabled, catho: 10, hour }).
export function autoCfg(prefs) {
  const a = prefs?.autoApply
  if (!a) return DEFAULT_AUTO
  const platforms = { ...DEFAULT_AUTO.platforms, ...(a.platforms || {}) }
  if (a.platforms == null && a.catho != null) platforms.catho = { on: true, limit: Number(a.catho) || 0 }
  return { enabled: a.enabled !== false, hour: a.hour ?? 9, platforms }
}
