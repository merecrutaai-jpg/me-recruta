// Configuração do envio automático: liga geral, horário e, por plataforma, ligar/pausar e limite diário.
// Contas novas começam com ele ligado; as 3 primeiras candidaturas sempre pedem confirmação.
export const AUTO_PLATFORMS = [
  { id: 'catho', name: 'Catho', ready: true, limit: 10 },
  { id: 'linkedin', name: 'LinkedIn', ready: true, limit: 5, note: 'Candidatura simplificada' },
  { id: 'indeed', name: 'Indeed', ready: true, limit: 5, note: 'Candidatura simplificada do Indeed' },
  { id: 'gupy', name: 'Gupy', ready: true, limit: 5 },
  { id: 'solides', name: 'Sólides', ready: false, limit: 5 },
  // Glassdoor: só envio manual (kit + abrir a vaga). Sem automação da
  // extensão e sem busca de mercado/salários no servidor: o probe de
  // 07/12/2026 (PR #17) provou que o Glassdoor bloqueia o servidor
  // (HTTP 403 + página de segurança anti-bot).
  { id: 'glassdoor', name: 'Glassdoor', ready: false, limit: 5 },
  // Jobbol: só envio manual (kit + abrir a vaga), como Sólides/Glassdoor.
  // Sem automação da extensão e sem busca no servidor: o probe de
  // 09/12/2026 provou que o Jobbol bloqueia o datacenter (HTTP 403 +
  // desafio Cloudflare "Just a moment..."), mas a busca funciona no
  // navegador — canal /home-office aceita ?cargo= e já filtra remoto.
  { id: 'jobbol', name: 'Jobbol', ready: false, limit: 5 },
]
// Limites do dia para "Preparar fila": os configurados em Configurações
// (auto.platforms), não os padrões de AUTO_PLATFORMS — a tela mostra os
// configurados e o servidor precisa receber os mesmos, senão a fila prepara
// menos do que a pessoa configurou (ex.: Catho 35/dia virava 10) e um limite
// zerado para pausar a plataforma não chegava ao servidor. Só o número vai
// (não o "ligado/pausado"): o kit prepara também nas plataformas manuais
// (Sólides/Glassdoor), que têm limite padrão 5.
export function prepareLimits(auto) {
  return Object.fromEntries(AUTO_PLATFORMS.map((p) => [p.id, auto?.platforms?.[p.id]?.limit ?? p.limit]))
}
export const DEFAULT_AUTO = { enabled: true, hour: 9, platforms: Object.fromEntries(AUTO_PLATFORMS.map((p) => [p.id, { on: p.ready, limit: p.limit }])) }

// Aceita o formato antigo ({ enabled, catho: 10, hour }).
export function autoCfg(prefs) {
  const a = prefs?.autoApply
  if (!a) return DEFAULT_AUTO
  const platforms = { ...DEFAULT_AUTO.platforms, ...(a.platforms || {}) }
  if (a.platforms == null && a.catho != null) platforms.catho = { on: true, limit: Number(a.catho) || 0 }
  return { enabled: a.enabled !== false, hour: a.hour ?? 9, platforms }
}
