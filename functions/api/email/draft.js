// POST /api/email/draft — envio de e-mail, Fase 1 (07/12/2026).
// Gera o rascunho (assunto + corpo) da abordagem inicial com a IA, a partir
// do perfil/currículo da pessoa e dos dados da empresa (razão social,
// atividade/CNAE, cidade). Mesma maquinaria do projeto (lib/ai.js runJson:
// modelo pequeno primeiro, Gemini como reserva) e a mesma degradação
// graciosa: se a IA falhar ou não estiver configurada, cai para o modelo
// fixo (lib/email.js draftFallback), com ai:false — o fluxo nunca trava.
// O rascunho é só sugestão: nada é enviado aqui; a pessoa revisa e edita
// assunto e corpo na tela antes de enviar.
import { json, authUser, runJson, cleanText, clip } from '../../../lib/ai.js'
import { draftFallback } from '../../../lib/email.js'

function draftPrompt({ company, resume, prefs }) {
  const roles = String(prefs?.roles || '').split(',').map((s) => s.trim()).filter(Boolean).join(', ')
  return `Você escreve o rascunho de um e-mail curto e profissional de apresentação para uma pessoa que busca emprego e quer enviar o currículo a uma empresa.
Use SOMENTE os fatos abaixo. Não invente competências, experiências, anos de experiência, certificações, pretensões salariais, disponibilidade ou qualquer dado que não esteja nos fatos. Se um fato não estiver nos dados, não o afirme.
Fatos da pessoa: nome "${clip(String(prefs?.name || ''), 120)}"; cargos de foco "${clip(roles, 200)}"; cidade "${clip(String(prefs?.city || ''), 80)}"; modalidade preferida "${clip(String(prefs?.remote === 'não' ? 'presencial' : 'remoto ou híbrido'), 40)}".
Currículo (só para não afirmar o que não está nele):
"""${clip(String(resume || ''), 2500)}"""
Fatos da empresa: razão social "${clip(String(company?.razao_social || ''), 160)}"; nome fantasia "${clip(String(company?.nome_fantasia || ''), 120)}"; atividade "${clip(String(company?.cnae_descricao || ''), 160)}"; área "${clip(String(company?.area || ''), 80)}"; cidade "${clip(String(company?.municipio || ''), 80)}" - "${clip(String(company?.uf || ''), 4)}".
O e-mail deve: apresentar a pessoa em 1 frase; dizer por que aquela empresa/área chama a atenção (só a partir da atividade e da área da empresa); convidar a conhecer o currículo em anexo; ter no máximo 120 palavras; tom profissional e direto, em primeira pessoa.
Responda só JSON: {"assunto": "...", "corpo": "..."}`
}

export async function onRequestPost({ request, env }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const resume = String(body.resume || '')
  if (!resume.trim()) return json({ error: 'curriculo_vazio', message: 'Cadastre o currículo base antes de gerar o rascunho.' }, 400)
  const company = body.company || {}
  if (!String(company.razao_social || '').trim()) return json({ error: 'sem_empresa', message: 'Busque a empresa por CNPJ antes de gerar o rascunho.' }, 400)
  const prefs = body.prefs || {}
  const fallback = draftFallback({
    name: prefs.name, roles: prefs.roles, city: prefs.city,
    company: { nome_fantasia: company.nome_fantasia, razao_social: company.razao_social, cnae_descricao: company.cnae_descricao, area: company.area },
  })
  try {
    const { data } = await runJson(env, draftPrompt({ company, resume, prefs }), { maxTokens: 900 })
    const subject = cleanText(data?.assunto || '').slice(0, 200)
    const draftBody = cleanText(data?.corpo || '').slice(0, 3000)
    if (!subject || !draftBody) throw new Error('rascunho vazio')
    return json({ ok: true, subject, body: draftBody, ai: true })
  } catch (e) {
    // Degradação graciosa: sem IA, o modelo fixo com os dados do perfil.
    return json({ ok: true, subject: fallback.subject, body: fallback.body, ai: false, aiWarning: `A IA não respondeu agora (${String(e?.message || e).slice(0, 120)}). Usei o modelo padrão — edite à vontade.` })
  }
}
