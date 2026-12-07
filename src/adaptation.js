// Única fonte da verdade para a "adaptação" de cada plataforma (Fase 0).
// Antes, o Painel e o Plano mostravam o % do checklist (itens marcados) enquanto
// o Plano por plataforma / análise mostrava "Ainda não analisado" ou a nota da
// análise (0–100) — o mesmo LinkedIn aparecia como 11% num lugar e "não
// analisado" no outro. Agora as três telas usam a mesma regra:
//   - se existe análise do perfil, o % é a nota da análise;
//   - se não existe, o % é o avanço do checklist — e a tela diz isso.
export function checklistProgress(platform, checks) {
  const total = platform.steps.length
  const done = platform.steps.filter((_, i) => checks[`${platform.id}.${i}`]).length
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 }
}

export function adaptationFor(platform, checks, audit) {
  const auditEntry = audit?.[platform.id]
  const score = auditEntry?.score
  if (score != null && Number.isFinite(Number(score))) {
    return {
      percent: Math.round(Number(score)),
      analyzed: true,
      source: 'análise do perfil',
      detail: auditEntry.at
        ? `Analisado em ${new Date(auditEntry.at).toLocaleString('pt-BR')}`
        : 'Perfil analisado',
    }
  }
  const c = checklistProgress(platform, checks)
  return {
    percent: c.percent,
    analyzed: false,
    source: 'checklist',
    detail: `Ainda não analisado — ${c.done} de ${c.total} itens do checklist`,
  }
}
