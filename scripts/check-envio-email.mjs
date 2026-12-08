// Verificação do envio de e-mail com currículo (Fase 1, 07/12/2026).
// Roda com `node scripts/check-envio-email.mjs`. Não precisa de navegador
// nem de rede real: testa as funções puras de lib/email.js, os endpoints
// (functions/api/company.js, functions/api/email/draft.js, send.js e
// optout.js) com fetch falsificado e o conteúdo dos arquivos alterados.
// O que é verificado: CNPJ válido/inválido, lookup da BrasilAPI (ok e
// falha), rascunho com IA (sem inventar dados) e fallback sem IA, envio
// com PDF em anexo, dedupe por empresa, limite diário de 50, lista de
// supressão, provedor Brevo sem chave (erro claro), rodapé LGPD e opt-out.
import { readFileSync } from 'node:fs'
import {
  validCnpj, digitsOnly, isValidEmail, bytesToBase64, emailFooter,
  draftFallback, sendBrevo, EMAIL_DAILY_LIMIT,
} from '../lib/email.js'
import { CNAE_AREAS, areaForCnae, areaLabelForCnae } from '../src/cnaeAreas.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

// 1. Funções puras: CNPJ, e-mail, base64, rodapé e rascunho fixo.
check('CNPJ válido aceito (com e sem formatação)', validCnpj('61012683000191') && validCnpj('61.012.683/0001-91') && validCnpj('11222333000181'))
check('CNPJ com dígito errado rejeitado', !validCnpj('61012683000192') && !validCnpj('11222333000182'))
check('CNPJ curto, vazio ou repetido rejeitado', !validCnpj('123') && !validCnpj('') && !validCnpj('11111111111111') && !validCnpj('abcdefghijklmn'))
check('digitsOnly tira a formatação', digitsOnly('61.012.683/0001-91') === '61012683000191')
check('e-mail válido aceito, inválido rejeitado', isValidEmail('contato@empresa.com.br') && !isValidEmail('contato@') && !isValidEmail('sem-arroba') && !isValidEmail(''))
check('limite diário do app é 50', EMAIL_DAILY_LIMIT === 50)
const roundtrip = new TextEncoder().encode('PDF de teste — currículo')
check('base64 de bytes volta igual', new TextDecoder().decode(Uint8Array.from(atob(bytesToBase64(roundtrip)), (c) => c.charCodeAt(0))) === 'PDF de teste — currículo')
const foot = emailFooter({ senderName: 'Karolaine', origin: 'https://me-recruta.pages.dev', email: 'contato@empresa.com.br', userId: '11111111-2222-3333-4444-555555555555' })
check('rodapé identifica a remetente', foot.text.includes('Karolaine') && foot.html.includes('Karolaine'))
check('rodapé diz a origem (cadastro público do CNPJ)', /cadastro público do CNPJ/.test(foot.text))
check('rodapé tem o link de opt-out com e-mail e usuário', foot.link.includes('/api/email/optout?email=contato%40empresa.com.br&u=11111111-2222-3333-4444-555555555555'))
const fb = draftFallback({ name: 'Karolaine', roles: 'Desenvolvedora Fullstack, Arquiteta de Software', city: 'Praia Grande - SP', company: { nome_fantasia: 'Acme Tech', razao_social: 'Acme Tecnologia Ltda', cnae_descricao: 'Desenvolvimento de programas de computador sob encomenda' } })
check('rascunho fixo usa nome e cargo do perfil', fb.subject.includes('Karolaine') && fb.subject.includes('Desenvolvedora Fullstack') && fb.body.includes('Karolaine'))
check('rascunho fixo usa dados da empresa', fb.body.includes('Acme Tech') && /desenvolvimento de programas/i.test(fb.body))
check('rascunho fixo não inventa dados', !/anos de experiência|certifica|pós-gradua|mestrado|R\$|salário|pretensão/i.test(fb.body) && !/anos de experiência/i.test(fb.subject))

// 2. Estático: os endpoints e o front têm as guardas e o fluxo certo.
const companySrc = file('functions/api/company.js')
check('company: busca na BrasilAPI com host fixo (sem SSRF)', /const BRASILAPI_HOST = 'https:\/\/brasilapi\.com\.br'/.test(companySrc) && /fetch\(`\$\{BRASILAPI_HOST\}\/api\/cnpj\/v1\/\$\{cnpj\}`/.test(companySrc))
check('company: valida o CNPJ antes de buscar', /if \(!validCnpj\(cnpj\)\) return json\(\{ error: 'cnpj_invalido'/.test(companySrc))
check('company: devolve MEI, CNAE, endereço e e-mail', /mei: d\?\.opcao_pelo_mei === true/.test(companySrc) && /cnae_descricao/.test(companySrc) && /email: String\(d\?\.email/.test(companySrc))
const sendSrc = file('functions/api/email/send.js')
const hasDedupe = (s) => /email_sends\?select=id,sent_at&user_id=eq\.\$\{user\.id\}&cnpj=eq\.\$\{cnpj\}&to_email=eq\./.test(s) && /if \(prev && !body\.confirmDuplicate\)/.test(s)
const hasLimit = (s) => /sentToday >= EMAIL_DAILY_LIMIT/.test(s) && /limite_diario/.test(s)
const hasOptout = (s) => /email_optouts\?select=id&user_id=eq\.\$\{user\.id\}&email=eq\./.test(s) && /error: 'optout'/.test(s)
const hasProvider = (s) => /env\?\.BREVO_API_KEY/.test(s) && /env\?\.BREVO_FROM_EMAIL/.test(s) && /provedor_nao_configurado/.test(s)
const hasAttach = (s) => /attachment: \{ content: bytesToBase64\(attach\.bytes\), name: 'curriculo\.pdf' \}/.test(s)
check('send: dedupe por empresa com confirmação explícita', hasDedupe(sendSrc))
check('send: limite diário de 50', hasLimit(sendSrc))
check('send: recusa e-mail na lista de supressão', hasOptout(sendSrc))
check('send: sem chave da Brevo, erro claro (não quebra)', hasProvider(sendSrc))
check('send: PDF sempre em anexo', hasAttach(sendSrc))
check('send: usa o kit da vaga quando há kitJobId', /attachmentPdf\(\{ request, env, user, kitJobId/.test(sendSrc) && /generateKit\(\{ env, request, user, job, resume/.test(sendSrc))
check('send: rodapé LGPD no texto e no HTML', /emailFooter\(\{ senderName, origin, email: to, userId: user\.id \}\)/.test(sendSrc) && /textContent: `\$\{text\}\$\{footer\.text\}`/.test(sendSrc))
check('send: sem RESEND no código (provedor é a Brevo)', !/RESEND/.test(sendSrc) && !/RESEND/.test(file('lib/email.js')))
const draftSrc = file('functions/api/email/draft.js')
check('draft: usa runJson (modelo pequeno → Gemini)', /await runJson\(env, draftPrompt/.test(draftSrc))
check('draft: prompt proíbe inventar dados', /Não invente competências, experiências, anos de experiência/.test(draftSrc))
check('draft: sem IA, cai para o modelo fixo', /catch \(e\) \{\s*\/\/ Degradação graciosa/.test(draftSrc) && /ai: false/.test(draftSrc))
const front = file('src/EmailSend.jsx')
check('front: botão "Gerar rascunho com a IA"', /Gerar rascunho com a IA/.test(front))
check('front: anexo do PDF é parte do fluxo, sempre enviado', /O e-mail sempre vai com o currículo em PDF em anexo/.test(front) && /Anexo \(sempre enviado\)/.test(front))
check('front: revisão antes de enviar (assunto e corpo editáveis)', /value=\{subject\} onChange/.test(front) && /value=\{body\} onChange/.test(front))
check('front: aviso de duplicata com confirmação explícita', /Enviar de novo mesmo assim/.test(front))
check('front: contador do limite diário visível', /Hoje: <strong>\{sentToday\}\/\{dailyLimit\}<\/strong>/.test(front))
check('front: lista "E-mails enviados"', /E-mails enviados/.test(front))
const app = file('src/App.jsx')
check('App: aba "Enviar por e-mail"', /'Enviar por e-mail'/.test(app) && /<EmailSend resume=\{resume\} prefs=\{prefs\} \/>/.test(app))
const mig = file('supabase/migrations/20261207_envio_email.sql')
check('migration: tabelas email_sends e email_optouts com RLS', /create table if not exists public\.email_sends/.test(mig) && /create table if not exists public\.email_optouts/.test(mig) && /enable row level security/.test(mig) && /user_id = auth\.uid\(\)/.test(mig))
check('migration: dedupe por empresa na chave única', /constraint email_sends_user_company_unique unique \(user_id, cnpj, to_email\)/.test(mig))
check('migration: função add_email_optout (SECURITY DEFINER, só insere)', /create or replace function public\.add_email_optout/.test(mig) && /security definer/.test(mig) && /on conflict \(user_id, email\) do nothing/.test(mig))
check('migration: nenhuma coluna de telefone nem de sócios', !/^\s*(telefone|socios?)\s+\w+/m.test(mig) && /Não guardamos telefone de MEI nem dados de sócios/.test(mig))
const priv1 = file('public/privacidade.html'), priv2 = file('store/privacy-policy.html')
check('privacidade: parágrafo do envio de e-mail nas duas cópias', /Envio de e-mail com currículo/.test(priv1) && /Envio de e-mail com currículo/.test(priv2) && priv1 === priv2)
check('privacidade: cita legítimo interesse e opt-out', /legítimo interesse \(art\. 7º, IX/.test(priv1) && /lista de supressão/.test(priv1))
check('.env.example: secrets da Brevo documentados (sem valor)', /BREVO_API_KEY=\nBREVO_FROM_EMAIL=/.test(file('.env.example')))

// 2b. Preparo da Fase 2 (diretório de empresas): CNAE e porte na busca por
// CNPJ + mapa estático área → CNAEs. A busca por CNAE, o filtro GPTW e o
// filtro por tamanho ficam para a Fase 2 — aqui só o vocabulário e a exibição.
const soft = CNAE_AREAS.find((a) => a.id === 'software')
check('mapa área → CNAEs: software tem os 5 CNAEs', !!soft && JSON.stringify(soft.cnaes) === JSON.stringify(['6201-5/00', '6202-3/00', '6203-1/00', '6204-0/00', '6209-1/00']))
check('área de um CNAE (com e sem formatação)', areaForCnae('6202300')?.id === 'software' && areaForCnae('6202-3/00')?.id === 'software' && areaLabelForCnae('8220200') === 'Teleatendimento e suporte ao cliente')
check('CNAE fora do mapa não tem área', areaForCnae('9999999') === null && areaForCnae('') === null && areaLabelForCnae('123') === null)
check('company: devolve o porte da Receita', /porte: String\(d\?\.descricao_porte/.test(companySrc))
check('front: exibe a área e o porte da empresa', /Área: \{areaLabelForCnae\(company\.cnae\)\}/.test(front) && /Porte: \{cleanText\(company\.porte\)\}/.test(front))
check('draft: usa a área da empresa no prompt e no fallback', /área "\$\{clip\(String\(company\?\.area/.test(draftSrc) && /area: company\.area/.test(draftSrc))
check('App: áreas de interesse guardadas em prefs.cnaeAreas', /prefs\.cnaeAreas/.test(app) && /CNAE_AREAS\.map\(\(a\) =>/.test(app))
const fbArea = draftFallback({ name: 'Karolaine', roles: 'Desenvolvedora Fullstack', city: '', company: { nome_fantasia: 'Acme Tech', area: 'Desenvolvimento de software' } })
check('rascunho fixo prefere a área ao CNAE cru', /desenvolvimento de software/i.test(fbArea.body))

// 3. Negativo: sem o guarda de duplicata, o check detecta.
const broken = sendSrc.replace(/if \(prev && !body\.confirmDuplicate\) \{[\s\S]*?\n  \}\n/, '')
check('negativo: sem o guarda de duplicata o check detecta', hasDedupe(sendSrc) === true && hasDedupe(broken) === false, 'o guarda sumiu do texto quebrado?')
const broken2 = sendSrc.replace(/sentToday >= EMAIL_DAILY_LIMIT/, 'sentToday >= 99999')
check('negativo: sem o limite diário o check detecta', hasLimit(sendSrc) === true && hasLimit(broken2) === false)

// 4. Funcional: endpoints com fetch falsificado.
const realFetch = globalThis.fetch
const stubFetch = (routes) => {
  globalThis.fetch = async (url) => {
    for (const [match, res] of routes) {
      if (typeof match === 'string' ? String(url).includes(match) : match.test(String(url))) {
        return { ok: res.status >= 200 && res.status < 300, status: res.status, json: async () => res.body ?? {}, text: async () => JSON.stringify(res.body ?? {}), arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(res.body ?? {})).buffer }
      }
    }
    throw new Error(`fetch não mockado: ${url}`)
  }
}
const fakeReq = ({ url, body, auth = true } = {}) => ({
  url: url || 'https://me-recruta.pages.dev/api/email/send',
  headers: { get: (k) => (k.toLowerCase() === 'authorization' && auth ? 'Bearer token-teste' : null) },
  json: async () => body ?? {},
  formData: async () => new Map(Object.entries(body ?? {})),
})

const { onRequestGet: companyGet } = await import('../functions/api/company.js')
stubFetch([
  ['brasilapi.com.br/api/cnpj/v1/61012683000191', { status: 200, body: { cnpj: '61012683000191', razao_social: 'Me Recruta Ltda', nome_fantasia: 'Me Recruta', descricao_situacao_cadastral: 'Ativa', opcao_pelo_mei: true, cnae_fiscal: '6202300', cnae_fiscal_descricao: 'Desenvolvimento de programas de computador sob encomenda', porte: '01', descricao_porte: 'MICRO EMPRESA', logradouro: 'Rua Exemplo', numero: '123', bairro: 'Centro', municipio: 'Praia Grande', uf: 'SP', cep: '11700000', email: 'contato@empresa.com.br', ddd_telefone_1: '13 99999-0000' } }],
  ['brasilapi.com.br/api/cnpj/v1/00000000000191', { status: 404, body: { message: 'CNPJ não encontrado' } }],
])
let r = await companyGet({ request: fakeReq({ url: 'https://me-recruta.pages.dev/api/company?cnpj=61.012.683/0001-91' }) })
let out = await r.json()
check('funcional: lookup devolve a empresa com MEI, CNAE e e-mail', r.status === 200 && out.company?.razao_social === 'Me Recruta Ltda' && out.company?.mei === true && out.company?.email === 'contato@empresa.com.br' && out.company?.municipio === 'Praia Grande', JSON.stringify(out).slice(0, 200))
check('funcional: lookup devolve o porte da Receita', out.company?.porte === 'MICRO EMPRESA' && out.company?.cnae === '6202300')
r = await companyGet({ request: fakeReq({ url: 'https://me-recruta.pages.dev/api/company?cnpj=00000000000191' }) })
out = await r.json()
check('funcional: CNPJ inexistente devolve 404', r.status === 404 && out.error === 'cnpj_nao_encontrado')
r = await companyGet({ request: fakeReq({ url: 'https://me-recruta.pages.dev/api/company?cnpj=123' }) })
out = await r.json()
check('funcional: CNPJ inválido nem chega à BrasilAPI', r.status === 400 && out.error === 'cnpj_invalido')
globalThis.fetch = async () => { throw new Error('rede fora') }
r = await companyGet({ request: fakeReq({ url: 'https://me-recruta.pages.dev/api/company?cnpj=61012683000191' }) })
out = await r.json()
check('funcional: BrasilAPI fora devolve 502 com mensagem', r.status === 502 && out.error === 'sem_resposta')

const { onRequestPost: draftPost } = await import('../functions/api/email/draft.js')
stubFetch([['/auth/v1/user', { status: 200, body: { id: '11111111-2222-3333-4444-555555555555', email: 'karolaine@exemplo.com' } }]])
const company = { razao_social: 'Acme Tecnologia Ltda', nome_fantasia: 'Acme Tech', cnae_descricao: 'Desenvolvimento de programas de computador sob encomenda', municipio: 'Praia Grande', uf: 'SP' }
const resume = 'Karolaine\nDesenvolvedora Fullstack\nExperiência com Node.js e React.'
const prefs = { name: 'Karolaine', roles: 'Desenvolvedora Fullstack', city: 'Praia Grande - SP' }
r = await draftPost({ request: fakeReq({ body: { company, resume, prefs } }), env: {} })
out = await r.json()
check('funcional: sem IA, o rascunho usa o modelo fixo (ai:false)', r.status === 200 && out.ai === false && out.subject.includes('Karolaine') && out.body.includes('Acme Tech'), JSON.stringify(out).slice(0, 160))
const aiRun = async () => ({ choices: [{ message: { content: '{"assunto": "Currículo: Karolaine — Desenvolvedora Fullstack", "corpo": "Olá, sou Karolaine, desenvolvedora fullstack. A Acme Tech me chamou a atenção pela atuação em software. Segue meu currículo em anexo."}' } }] })
r = await draftPost({ request: fakeReq({ body: { company, resume, prefs } }), env: { AI: { run: aiRun } } })
out = await r.json()
check('funcional: com IA, o rascunho vem do modelo (ai:true)', r.status === 200 && out.ai === true && out.subject.includes('Karolaine') && out.body.includes('Acme Tech'), JSON.stringify(out).slice(0, 160))

// sendBrevo com fetch falsificado.
r = await sendBrevo({ apiKey: 'xkeysib-teste', from: { name: 'Karolaine', email: 'karolaine@exemplo.com' }, to: { email: 'contato@empresa.com.br' }, subject: 'Currículo', textContent: 'Olá', htmlContent: '<p>Olá</p>', attachment: { content: 'aGVsbG8=', name: 'curriculo.pdf' } }, async () => ({ ok: true, status: 201, json: async () => ({ messageId: 'msg-1' }) }))
check('funcional: Brevo 201 devolve messageId', r.ok === true && r.messageId === 'msg-1')
r = await sendBrevo({ apiKey: 'ruim', from: { name: 'K', email: 'k@exemplo.com' }, to: { email: 'c@empresa.com.br' }, subject: 'x', textContent: 'x', htmlContent: 'x' }, async () => ({ ok: false, status: 401, json: async () => ({ message: 'unauthorized' }) }))
check('funcional: Brevo 401 vira chave_invalida', r.ok === false && r.error === 'chave_invalida')
r = await sendBrevo({ apiKey: 'xkeysib-teste', from: { name: 'K', email: 'k@exemplo.com' }, to: { email: 'c@empresa.com.br' }, subject: 'x', textContent: 'x', htmlContent: 'x' }, async () => ({ ok: false, status: 400, json: async () => ({ code: 'invalid_parameter', message: 'sender not verified' }) }))
check('funcional: remetente não verificado vira erro legível', r.ok === false && r.error === 'remetente_nao_verificado')

// send.js de ponta a ponta com o banco e a Brevo falsificados.
const { onRequestPost: sendPost } = await import('../functions/api/email/send.js')
const sendScenario = ({ dup = false, optout = false, dayCount = 0 } = {}) => {
  stubFetch([
    ['/auth/v1/user', { status: 200, body: { id: '11111111-2222-3333-4444-555555555555', email: 'karolaine@exemplo.com' } }],
    ['email_optouts', { status: 200, body: optout ? [{ id: 'o1' }] : [] }],
    ['to_email=eq', { status: 200, body: dup ? [{ id: 's0', sent_at: '2026-12-07T10:00:00Z' }] : [] }],
    ['sent_at=gte', { status: 200, body: Array.from({ length: dayCount }, (_, i) => ({ id: `d${i}` })) }],
    ['email_sends?select=id&user_id', { status: 200, body: [] }],
    ['api.brevo.com', { status: 201, body: { messageId: 'msg-9' } }],
    ['rest/v1/email_sends', { status: 201, body: [{ id: 'send-1' }] }],
  ])
}
const sendBody = { cnpj: '61012683000191', companyName: 'Acme Tech', to: 'contato@empresa.com.br', subject: 'Currículo: Karolaine', body: 'Olá, segue meu currículo.', resume, prefs, confirmDuplicate: false }
sendScenario()
r = await sendPost({ request: fakeReq({ body: sendBody }), env: { BREVO_API_KEY: 'xkeysib-teste', BREVO_FROM_EMAIL: 'karolaine@exemplo.com' } })
out = await r.json()
check('funcional: envio completo devolve ok com anexo do currículo base', r.status === 200 && out.ok === true && out.id === 'send-1' && out.attachment === 'curriculo_base' && out.messageId === 'msg-9', JSON.stringify(out).slice(0, 200))
sendScenario({ dup: true })
r = await sendPost({ request: fakeReq({ body: sendBody }), env: { BREVO_API_KEY: 'xkeysib-teste', BREVO_FROM_EMAIL: 'karolaine@exemplo.com' } })
out = await r.json()
check('funcional: segunda empresa igual sem confirmação dá 409', r.status === 409 && out.error === 'ja_enviado')
sendScenario({ dup: true })
r = await sendPost({ request: fakeReq({ body: { ...sendBody, confirmDuplicate: true } }), env: { BREVO_API_KEY: 'xkeysib-teste', BREVO_FROM_EMAIL: 'karolaine@exemplo.com' } })
out = await r.json()
check('funcional: com confirmação explícita o reenvio passa', r.status === 200 && out.ok === true)
sendScenario({ optout: true })
r = await sendPost({ request: fakeReq({ body: sendBody }), env: { BREVO_API_KEY: 'xkeysib-teste', BREVO_FROM_EMAIL: 'karolaine@exemplo.com' } })
out = await r.json()
check('funcional: e-mail na lista de supressão é recusado (403)', r.status === 403 && out.error === 'optout')
sendScenario({ dayCount: 50 })
r = await sendPost({ request: fakeReq({ body: sendBody }), env: { BREVO_API_KEY: 'xkeysib-teste', BREVO_FROM_EMAIL: 'karolaine@exemplo.com' } })
out = await r.json()
check('funcional: 50 envios no dia dá 429', r.status === 429 && out.error === 'limite_diario')
sendScenario()
r = await sendPost({ request: fakeReq({ body: sendBody }), env: {} })
out = await r.json()
check('funcional: sem chave da Brevo dá 503 com o passo a passo', r.status === 503 && out.error === 'provedor_nao_configurado' && /Brevo/.test(out.message || ''))
sendScenario()
r = await sendPost({ request: fakeReq({ body: { ...sendBody, to: 'nao-e-email' } }), env: { BREVO_API_KEY: 'xkeysib-teste', BREVO_FROM_EMAIL: 'karolaine@exemplo.com' } })
out = await r.json()
check('funcional: e-mail de destino inválido dá 400', r.status === 400 && out.error === 'email_invalido')

// optout.js: página pública + registro.
const { onRequestGet: optGet, onRequestPost: optPost } = await import('../functions/api/email/optout.js')
r = await optGet({ request: fakeReq({ url: 'https://me-recruta.pages.dev/api/email/optout?email=contato@empresa.com.br&u=11111111-2222-3333-4444-555555555555' }) })
const optHtml = await r.text()
check('funcional: opt-out GET mostra a página de confirmação', r.status === 200 && /Confirmar remoção/.test(optHtml) && /contato@empresa\.com\.br/.test(optHtml))
stubFetch([['rpc/add_email_optout', { status: 200, body: null }]])
r = await optPost({ request: { headers: { get: () => 'application/x-www-form-urlencoded' }, formData: async () => new Map([['email', 'contato@empresa.com.br'], ['u', '11111111-2222-3333-4444-555555555555']]) } })
const optDone = await r.text()
check('funcional: opt-out POST registra a remoção', r.status === 200 && /foi removido/.test(optDone))
globalThis.fetch = realFetch

if (failures) { console.log(`\n${failures} verificação(ões) falharam`); process.exit(1) }
console.log('\ncheck-envio-email: tudo ok')
