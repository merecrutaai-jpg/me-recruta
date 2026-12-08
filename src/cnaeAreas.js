// Mapa estático área do candidato → CNAEs principais (preparo da Fase 2,
// 07/12/2026). Vocabulário, não busca: a busca por CNAE (diretório de
// empresas) é a Fase 2 e precisa de um recorte filtrado da base aberta do
// CNPJ — este mapa só diz, para um CNAE, de qual área ele é, e guarda as
// áreas de interesse da pessoa nas preferências (prefs.cnaeAreas).
// Usado no rascunho do e-mail (para mencionar a área da empresa) e, na
// Fase 2, para filtrar o diretório. Os CNAEs listados são os principais de
// cada área; a lista pode crescer sem mudar o formato.
export const CNAE_AREAS = [
  { id: 'software', label: 'Desenvolvimento de software', cnaes: ['6201-5/00', '6202-3/00', '6203-1/00', '6204-0/00', '6209-1/00'] },
  { id: 'atendimento', label: 'Teleatendimento e suporte ao cliente', cnaes: ['8220-2/00'] },
  { id: 'marketing', label: 'Publicidade e marketing', cnaes: ['7311-4/00', '7319-0/03', '7319-0/04'] },
  { id: 'administrativo', label: 'Serviços de escritório e apoio administrativo', cnaes: ['8211-3/00'] },
  { id: 'contabilidade', label: 'Contabilidade e financeiro', cnaes: ['6920-6/01'] },
  { id: 'consultoria-gestao', label: 'Consultoria em gestão empresarial', cnaes: ['7020-4/00'] },
]

const digits = (s) => String(s || '').replace(/\D/g, '')

// Área de um CNAE (o CNAE vem da BrasilAPI como "6202300" ou "6202-3/00").
// Devolve a área ou null quando o CNAE não está no mapa.
export function areaForCnae(cnae) {
  const d = digits(cnae)
  if (d.length !== 7) return null
  return CNAE_AREAS.find((a) => a.cnaes.some((c) => digits(c) === d)) || null
}

export function areaLabelForCnae(cnae) {
  return areaForCnae(cnae)?.label || null
}
