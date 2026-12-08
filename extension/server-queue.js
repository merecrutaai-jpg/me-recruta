// Fila do servidor, consumida pela extensão — Fase 3, plano §7.
// Script clássico (carregado com importScripts no service worker), sem
// nenhuma dependência do chrome.*: só lógica pura, testada em Node por
// scripts/check-fase3.mjs. O token do Supabase NUNCA vem para cá: a
// extensão pede a fila e a confirmação ao app (aba logada) pelo canal
// app:ask — quem chama a API é o app, com a sessão da pessoa.
;(() => {
  const SENDABLE = ['catho', 'linkedin', 'indeed', 'gupy'] // Sólides/Glassdoor: "em breve"

  // Mesma normalização de src/queue.js normalizeUrl: host em minúsculas, sem
  // barra final; o Indeed identifica a vaga pelo ?jk=, que é preservado.
  const normKey = (u) => {
    const s = String(u || '').split('#')[0].trim()
    if (!s) return ''
    try {
      const url = new URL(s)
      const host = url.hostname.toLowerCase()
      const path = url.pathname.replace(/\/+$/, '') || '/'
      if (/indeed\.com/.test(host)) {
        const jk = url.searchParams.get('jk')
        return jk ? `https://${host}/viewjob?jk=${jk.toLowerCase()}` : `https://${host}${path}`
      }
      return `https://${host}${path}`
    } catch {
      return s.toLowerCase().replace(/\/+$/, '')
    }
  }

  // Linha de GET /api/queue → item da fila da extensão. `id` é a URL
  // normalizada (a mesma chave que o app usa na fila local), `queueId` é
  // o job_id (uuid) que POST /api/queue/:id/confirm espera.
  function mapServerItem(row) {
    const url = String(row?.url || '').trim()
    if (!url) return null
    const platform = SENDABLE.includes(row?.platform) ? row.platform : 'outra'
    return {
      id: normKey(url), queueId: row?.id || null, serverQueueId: row?.queue_id || null,
      url, title: String(row?.title || '').trim() || url, company: String(row?.company || '').trim(),
      platform, status: row?.status || 'fila', match_score: row?.match_score ?? null, answers: {},
    }
  }

  // Itens prontos para enviar, na ordem do servidor: só fila/kit, só
  // plataforma com candidatura automática, respeitando o restante do dia
  // por plataforma (remaining) e um teto total (limit).
  function pickRunList(items, { remainingByPlatform = {}, limit = Infinity } = {}) {
    const used = {}
    const out = []
    for (const it of Array.isArray(items) ? items : []) {
      if (out.length >= limit) break
      if (it?.status !== 'fila' && it?.status !== 'kit') continue
      if (!SENDABLE.includes(it?.platform)) continue
      const left = remainingByPlatform[it.platform]
      if (typeof left === 'number' && (used[it.platform] || 0) >= left) continue
      used[it.platform] = (used[it.platform] || 0) + 1
      out.push(it)
    }
    return out
  }

  // Restante do dia por plataforma a partir da contagem do servidor
  // (GET /api/usage: { used: { catho: n, ... } }) e dos limites que a
  // pessoa configurou (autoCfg). Plataforma desligada → 0. Sem contagem
  // do servidor (used null) → null: quem decide é o log local.
  function remainingByPlatform(usage, cfg) {
    if (!usage || typeof usage.used !== 'object') return null
    const out = {}
    for (const p of SENDABLE) {
      const c = cfg?.platforms?.[p]
      out[p] = !c?.on ? 0 : Math.max(0, (Number(c.limit) || 0) - (usage.used[p] || 0))
    }
    return out
  }

  // Confirmação nas 3 primeiras candidaturas (plano §1 e §6): enquanto a
  // pessoa não tiver 3 candidaturas registradas, o automático só enfileira
  // para confirmação — nunca envia sozinho.
  function needsFirstConfirm({ confirmFirst = true, sentCount = 0 } = {}) {
    return confirmFirst !== false && (Number(sentCount) || 0) < 3
  }

  // Motivo de falha específico para registrar no servidor — os mesmos
  // códigos de src/queue.js failureReason, sem o genérico "a página não
  // respondeu". O servidor guarda em failure_code/failure_message.
  function failureCodeFor(r = {}) {
    if (r.needs === 'login') return { code: 'login', message: 'A plataforma pediu login/cadastro. Entre no site e tente de novo.' }
    if (r.needs === 'teste') return { code: 'teste', message: r.error || 'A vaga inclui um teste que só você pode fazer. Abra a vaga e faça o teste.' }
    if (r.needs === 'verificacao') return { code: 'verificacao', message: r.error || 'A plataforma pediu uma verificação (captcha ou confirmação). Resolva na página da vaga e tente de novo.' }
    if (r.needs === 'questionario') {
      return r.unknownFormat
        ? { code: 'questionario-formato', message: 'A vaga tem um questionário num formato que o sistema ainda não preenche: responda na página da vaga.' }
        : { code: 'questionario', message: 'A vaga tem questionário sem resposta verdadeira no currículo.' }
    }
    const e = String(r.error || '')
    if (/tempo esgotado|timeout/i.test(e)) return { code: 'tempo-esgotado', message: 'A página demorou demais para responder. Tente de novo mais tarde.' }
    if (/não respondeu|nao respondeu/i.test(e)) return { code: 'pagina-sem-resposta', message: 'A página da vaga não respondeu ao pedido da extensão. Recarregue a página da vaga e tente de novo.' }
    if (/login/i.test(e)) return { code: 'login', message: 'A plataforma pediu login/cadastro. Entre no site e tente de novo.' }
    if (e) return { code: 'falha', message: e }
    return { code: 'falha', message: 'O envio falhou sem motivo informado pela plataforma.' }
  }

  // Resultado da tentativa de envio → corpo de POST /api/queue/:id/confirm.
  // 'enviada' e 'pulada' já existiam; 'nao-enviada' (com o motivo) e 'voce'
  // registram a falha/ajuda no servidor, sem criar registro duplicado.
  function confirmFor(r = {}) {
    if (r.ok) return { outcome: 'enviada' }
    if (r.skipped) return { outcome: 'pulada', note: r.error || 'Pulada pela regra da fila.' }
    if (r.needs) return { outcome: 'voce', note: failureCodeFor(r).message }
    const f = failureCodeFor(r)
    return { outcome: 'nao-enviada', failure_code: f.code, failure_message: f.message }
  }

  self.ServerQueue = {
    SENDABLE, normKey, mapServerItem, pickRunList, remainingByPlatform,
    needsFirstConfirm, failureCodeFor, confirmFor,
  }
})()
