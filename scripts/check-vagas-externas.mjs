// Verificação das vagas externas (08/12/2026). Roda com
// `node scripts/check-vagas-externas.mjs`. Não precisa de navegador nem de
// rede: testa as funções puras e o conteúdo dos arquivos alterados.
//
// O problema: não havia um caminho único e direto para colar um link e dizer
// "já enviei por fora" (só para mapear quantos currículos já foram enviados)
// ou "coloca na fila para a plataforma enviar". O registro manual em
// Applications exigia empresa+cargo, criava sempre como "Aguardando sua
// confirmação" e não distinguia o que foi enviado por fora.
//
// A correção: formulário "Adicionar vaga externa" na aba Candidaturas
// (ApplyQueue.jsx), com link obrigatório e destino "Já enviada (por fora)"
// ou "Na fila (a plataforma envia)". "Já enviada" cria um registro em apps
// com status 'Enviada' e `externo: true` — conta no total de Enviada, mas
// NÃO entra na fila, não gera kit e NÃO reduz o restante do dia (usageToday
// ignora registros externos: os limites diários governam só o que a
// plataforma ainda vai enviar). "Na fila" reusa o `add` existente
// (importJob + fallback local). Dedupe por link normalizado, link inválido
// rejeitado, empresa excluída bloqueada e a vaga fictícia de teste nunca
// entra na fila por nenhum caminho.
import { readFileSync } from 'node:fs'
import {
  usageToday, platformFromUrl, isTestJob,
  validExternalUrl, externalAppRecord, externalDuplicate,
} from '../src/queue.js'
import { excludedBy } from '../src/exclusions.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')
const today = new Date()
const todayBr = today.toLocaleDateString('pt-BR')

// 1. Link válido: http(s) com host, normalizado; o resto é rejeitado.
check('link: https válido é aceito e normalizado', validExternalUrl('https://www.linkedin.com/jobs/view/123/') === 'https://www.linkedin.com/jobs/view/123')
check('link: http é aceito (normaliza para https)', validExternalUrl('http://www.catho.com.br/vagas/abc/1/') === 'https://www.catho.com.br/vagas/abc/1')
check('link: espaços nas bordas são ignorados', validExternalUrl('  https://portal.gupy.io/job/abc  ') === 'https://portal.gupy.io/job/abc')
check('link: vazio é rejeitado', validExternalUrl('') === '' && validExternalUrl('   ') === '')
check('link: texto sem URL é rejeitado', validExternalUrl('não é um link') === '')
check('link: ftp é rejeitado', validExternalUrl('ftp://exemplo.com/vaga') === '')
check('link: javascript: é rejeitado', validExternalUrl('javascript:alert(1)') === '')
check('link: Indeed preserva o ?jk= (identidade da vaga)', validExternalUrl('https://br.indeed.com/viewjob?jk=ABC123&utm_source=x') === 'https://br.indeed.com/viewjob?jk=abc123')

// 2. Plataforma deduzida da URL (mesma regra do queueItem).
check('plataforma: detecta as 6 + outra', platformFromUrl('https://www.catho.com.br/vagas/x/1') === 'catho'
  && platformFromUrl('https://acme.gupy.io/job/1') === 'gupy'
  && platformFromUrl('https://www.linkedin.com/jobs/view/1') === 'linkedin'
  && platformFromUrl('https://br.indeed.com/viewjob?jk=a') === 'indeed'
  && platformFromUrl('https://vagas.solides.com.br/vagas/todos/x') === 'solides'
  && platformFromUrl('https://www.glassdoor.com.br/Job/x-jobs-SRCH_KO0,1.htm') === 'glassdoor'
  && platformFromUrl('https://empresa-exemplo.com/vagas/1') === 'outra')

// 3. Vaga fictícia de teste: título + empresa, com ou sem acento/maiúscula.
check('teste: identifica a vaga fictícia', isTestJob({ title: 'Analista de Suporte Júnior', company: 'Empresa Fictícia Teste' }))
check('teste: sem acento e em minúsculas também identifica', isTestJob({ title: 'analista de suporte junior', company: 'empresa ficticia teste' }))
check('teste: mesmo cargo em outra empresa não é a fictícia', !isTestJob({ title: 'Analista de Suporte Júnior', company: 'Empresa Real SA' }))
check('teste: outra vaga na mesma empresa fictícia não é a de teste', !isTestJob({ title: 'Engenheira de Software', company: 'Empresa Fictícia Teste' }))
check('teste: vazio não é a fictícia', !isTestJob({}) && !isTestJob({ title: '', company: '' }))

// 4. Registro externo: status Enviada, marcado, sem nada de fila/kit.
const rec = externalAppRecord({ url: 'https://www.linkedin.com/jobs/view/123/', title: 'Engenheira de Software', company: 'Acme', date: today })
check('externo: status Enviada e marcado como externo', rec.status === 'Enviada' && rec.externo === true)
check('externo: link normalizado e plataforma detectada', rec.link === 'https://www.linkedin.com/jobs/view/123' && rec.platform === 'linkedin')
check('externo: cargo e empresa guardados, sem aderência', rec.role === 'Engenheira de Software' && rec.company === 'Acme' && rec.fit === '')
check('externo: data de hoje e id presente', rec.date === todayBr && typeof rec.id === 'string' && rec.id.length > 0)
check('externo: não tem nada de fila (sem queueId, sem status de fila)', !('queueId' in rec) && rec.status !== 'fila')
check('externo: sem título/empresa funciona (só o link é obrigatório)', externalAppRecord({ url: 'https://empresa-exemplo.com/vagas/1' }).role === '' && externalAppRecord({ url: 'https://empresa-exemplo.com/vagas/1' }).company === '')
check('externo: link inválido não gera registro com link', externalAppRecord({ url: 'não é link' }).link === '')

// 5. Dedupe por link normalizado: fila, registrados, ou novo.
const queue = [{ url: 'https://www.linkedin.com/jobs/view/123', title: 'X', company: 'Acme', status: 'fila' }]
const apps = [{ link: 'https://br.indeed.com/viewjob?jk=zzz', status: 'Enviada' }]
check('dedupe: mesmo link na fila é detectado', externalDuplicate({ queue, apps }, 'https://www.linkedin.com/jobs/view/123/') === 'fila')
check('dedupe: link com rastreador/query diferente ainda é a mesma vaga', externalDuplicate({ queue, apps }, 'https://www.linkedin.com/jobs/view/123?utm_source=x') === 'fila')
check('dedupe: link já registrado em Candidaturas é detectado', externalDuplicate({ queue, apps }, 'https://br.indeed.com/viewjob?jk=ZZZ') === 'registrada')
check('dedupe: link novo não duplica', externalDuplicate({ queue, apps }, 'https://www.catho.com.br/vagas/nova/9') === null)
check('dedupe: link inválido não é duplicata', externalDuplicate({ queue, apps }, 'não é link') === null)

// 6. Uso do dia: externo conta no total de Enviada, mas NÃO reduz o restante.
const extToday = externalAppRecord({ url: 'https://www.linkedin.com/jobs/view/999', title: 'Dev', company: 'Acme', date: today })
const extToday2 = externalAppRecord({ url: 'https://www.catho.com.br/vagas/x/2', title: 'Dev', company: 'Acme', date: today })
const rowsExt = usageToday({ queue: [], apps: [extToday, extToday2], prefs: {} }).rows
check('uso: externos NÃO aumentam o usado do dia (LinkedIn e Catho seguem 0)', rowsExt.find((r) => r.id === 'linkedin').used === 0 && rowsExt.find((r) => r.id === 'catho').used === 0)
check('uso: externos continuam no total de Enviada', [extToday, extToday2].filter((a) => a.status === 'Enviada').length === 2)
const sentQueue = [{ url: 'https://www.linkedin.com/jobs/view/999', platform: 'linkedin', status: 'enviada', confirmedAt: today.toISOString() }]
const rowsMix = usageToday({ queue: sentQueue, apps: [extToday], prefs: {} }).rows
check('uso: envio pela plataforma no mesmo link CONTA (usado 1)', rowsMix.find((r) => r.id === 'linkedin').used === 1)
const rowsQueue = usageToday({ queue: sentQueue, apps: [], prefs: {} }).rows
check('uso: sem externo, o envio pela plataforma conta igual', rowsQueue.find((r) => r.id === 'linkedin').used === 1)

// 7. Exclusão: mesma regra do formulário manual (empresa excluída não registra).
check('exclusão: empresa na lista é bloqueada', excludedBy('Empresa Bloqueada SA', ['Empresa Bloqueada SA', 'Outra']) !== '')
check('exclusão: empresa fora da lista passa', excludedBy('Acme', ['Empresa Bloqueada SA']) === '')

// 8. Fiação na interface (conteúdo dos arquivos alterados).
const aq = file('src/ApplyQueue.jsx')
const app = file('src/App.jsx')
const qjs = file('src/queue.js')
check('ui: formulário "Adicionar vaga externa" existe na aba Candidaturas', /Adicionar vaga externa/.test(aq))
check('ui: destino "Já enviada (por fora)" existe', /Já enviada \(por fora\)/.test(aq))
check('ui: destino "Na fila (a plataforma envia)" existe', /Na fila \(a plataforma envia\)/.test(aq))
check('ui: "Já enviada" cria o registro externo em apps', /setApps\(\(a\) => \[externalAppRecord\(/.test(aq))
check('ui: "Na fila" reusa o add existente (sem duplicar o import)', /await add\(\{ url, mode: 'link', title: extTitle, company: extCompany \}\)/.test(aq))
check('ui: formulário valida link, dedupe, exclusão e vaga fictícia', /validExternalUrl\(extLink\)/.test(aq) && /externalDuplicate\(\{ queue, apps \}, url\)/.test(aq) && /excludedBy\(extCompany, excluded\)/.test(aq) && /isTestJob\(\{ title: extTitle, company: extCompany \}\)/.test(aq))
check('ui: add protege a vaga fictícia no import por link e por texto', /isTestJob\(\{ title: r\.job\?\.title, company: r\.job\?\.company \}\)/.test(aq))
check('ui: lista mostra o selo "por fora" no registro externo', /a\.externo && <span[^>]*>por fora<\/span>/.test(app))
check('ui: relatório copiável marca o externo', /a\.externo \? ' · por fora' : ''/.test(app))
check('ui: usageToday ignora registros externos no uso do dia', /!a\.externo/.test(qjs))
check('ui: queueItem usa a mesma detecção de plataforma do registro externo (12/2026: queueItem mudou para queue.js)', /platformFromUrl\(u\)/.test(qjs) && /platformFromUrl\(link\)/.test(qjs))

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-vagas-externas: tudo certo')
process.exit(failures ? 1 : 0)
