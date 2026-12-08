// Currículos por vaga de foco (08/12/2026): um currículo adaptado (kit)
// por cargo de foco (prefs.roles), listado em "Gerar perfis". Lógica pura:
// nada de React, DOM ou rede — testável em Node (scripts/check-perfis-foco.mjs).
// Regra de ouro: a descrição da vaga de foco é montada SÓ com o cargo e as
// preferências da pessoa — nenhum requisito inventado. O currículo
// cadastrado é a fonte da verdade; o kit (generateKit) só usa fatos dele.

// Cargos de foco (mesma regra de museSearchTerms em src/queue.js): divide
// prefs.roles, tira repetidos e limita a 12. A repetição é por cargo
// normalizado — caixa e espaços a mais não criam um segundo currículo.
export function focusRoles(prefs) {
  const seen = new Set()
  const roles = []
  for (const raw of String(prefs?.roles || '').split(/[,;/|]/)) {
    const role = raw.trim().replace(/\s+/g, ' ')
    if (!role) continue
    const key = role.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    roles.push(role)
  }
  return roles.slice(0, 12)
}

// Normalização do cargo para a chave de dedupe: minúsculas, espaços simples.
export function normalizeRole(role) {
  return String(role || '').trim().replace(/\s+/g, ' ').toLowerCase()
}

// Chave estável da vaga de foco (mesmo padrão do 'texto:<hash>' de
// parseRawJobText): 'foco:' + sha256(cargo normalizado).slice(0, 32).
export async function focusSourceUrl(role) {
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizeRole(role)))
  const hex = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `foco:${hex.slice(0, 32)}`
}

// Descrição da vaga de foco: SÓ o cargo e as preferências informadas em
// Configurações. Nada de requisitos, ferramentas ou experiências — uma vaga
// de foco não é uma vaga real e não pode inventar o que o mercado pediria.
export function focusJobDescription(role, prefs = {}) {
  const lines = [`Cargo de foco: ${role}.`]
  if (prefs?.remote === 'sim') lines.push('Modalidade: somente remoto.')
  if (String(prefs?.city || '').trim()) lines.push(`Cidade para vaga presencial: ${String(prefs.city).trim()}.`)
  if (String(prefs?.salMin || '').trim()) lines.push(`Salário mínimo que aceito: R$ ${String(prefs.salMin).trim()}.`)
  if (String(prefs?.salMax || '').trim()) lines.push(`Pretensão ideal: R$ ${String(prefs.salMax).trim()}.`)
  lines.push('Esta é uma vaga de foco criada a partir do cargo selecionado em Configurações; não há requisitos de uma vaga real aqui.')
  return lines.join('\n')
}

// Vaga de foco pronta para o upsert em jobs: sem URL, sem empresa, sem
// plataforma (platform 'outra'), sem queue_item.
export async function focusJob(role, prefs = {}) {
  const title = String(role || '').trim().replace(/\s+/g, ' ')
  return {
    title,
    company: '',
    platform: 'outra',
    description: focusJobDescription(title, prefs),
    source_url_normalized: await focusSourceUrl(title),
    url: null,
    raw_text: false,
  }
}
