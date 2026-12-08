// Verificação da análise de perfil no Modo Muse (celular sem extensão, 08/12/2026).
// Roda com `node scripts/check-perfil-muse.mjs`. Não precisa de navegador nem
// de rede: testa as funções puras da análise em src/queue.js e o conteúdo
// dos arquivos alterados.
//
// O que a feature promete: sem extensão, a seção "Análise de perfil" dentro
// da área do Modo Muse mostra um cartão por plataforma (as 6), com o
// checklist de análise, o status de cada item (OK / Melhorar / Faltando),
// a nota do que melhorar e o resumo — tudo registrado em `er.museProfile`
// (localStorage + user_state, como a rodada e a busca do modo). A análise em
// si é feita pelo Muse navegando; o app só exibe e registra. O fluxo de
// envio não muda: nada aqui toca em museSendable, startMuseRound ou
// confirmMuseSent.
//
// Negativos incluídos: plataforma desconhecida não tem checklist; status
// inválido não toca no estado; item desconhecido não entra; limpar análise
// de plataforma sem análise não faz nada; sem perfil registrado não há
// contagem; a seção de perfil não referencia o fluxo de envio.
import { readFileSync, existsSync } from 'node:fs'
import {
  MUSE_PROFILE_KEY, MUSE_PROFILE_STATUSES, MUSE_PROFILE_ITEMS, museProfileItems,
  MUSE_PROFILE_PLATFORMS, setMuseProfileItem, setMuseProfileSummary,
  clearMuseProfile, museProfileCounts,
  museSendable, startMuseRound, confirmMuseSent,
} from '../src/queue.js'

let failures = 0
const check = (name, cond, extra = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failures++; console.log(`FALHOU ${name} ${extra}`) }
}
const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8')

const aq = file('src/ApplyQueue.jsx')
const mp = file('src/MuseProfile.jsx')
const auditJs = file('src/ProfileAudit.jsx')
const platformsJs = file('src/platforms.js')

// 1. Persistência: mesmo padrão da rodada e da busca do modo.
check('estado: chave MUSE_PROFILE_KEY exportada em queue.js', MUSE_PROFILE_KEY === 'er.museProfile')
check('estado: ApplyQueue usa useStored com a chave da análise', /useStored\(MUSE_PROFILE_KEY, \{\}\)/.test(aq))
check('estado: ApplyQueue renderiza MuseProfile com o estado e o setter', /<MuseProfile museProfile=\{museProfile\} setMuseProfile=\{setMuseProfile\} prefs=\{prefs\} \/>/.test(aq))
check('estado: seção dentro da área do Modo Muse (sem extensão)', (() => { const a = aq.indexOf('{!ext.installed && ('); const m = aq.indexOf('<MuseProfile museProfile={museProfile}'); const d = aq.indexOf('Envio diário:'); return a !== -1 && m > a && m < d && d !== -1 })())

// 2. Renderização da seção: título, explicação, cartões e formulário.
check('renderização: título "Análise de perfil com a ajuda do Muse"', /Análise de perfil com a ajuda do Muse/.test(mp))
check('renderização: explica que a análise é feita navegando e o app só registra', /A análise é feita navegando; o app só exibe e guarda o registro/.test(mp))
check('renderização: um cartão por plataforma via MUSE_PROFILE_PLATFORMS', /MUSE_PROFILE_PLATFORMS\.map\(\(p\) => \{/.test(mp))
check('renderização: "Abrir perfil" por plataforma', /Abrir perfil<\/a>/.test(mp))
check('renderização: "Ainda não analisado" / "Analisado em"', /Ainda não analisado/.test(mp) && /Analisado em \$\{new Date\(entry\.updatedAt\)/.test(mp))
check('renderização: resumo da seção com analisados / melhorar / faltando', /de 6 perfis analisados/.test(mp) && /para melhorar/.test(mp) && /faltando/.test(mp))
check('formulário: seletor com Não analisado / OK / Melhorar / Faltando', /<option value="">Não analisado<\/option>/.test(mp) && /<option value="ok">OK<\/option>/.test(mp) && /<option value="melhorar">Melhorar<\/option>/.test(mp) && /<option value="falta">Faltando<\/option>/.test(mp))
check('formulário: campo de nota por item', /placeholder="Nota — o que melhorar"/.test(mp))
check('formulário: resumo da análise por plataforma', /placeholder="Resumo do que melhorar neste perfil"/.test(mp))
check('formulário: "Limpar análise" por plataforma', /Limpar análise<\/button>/.test(mp))
check('formulário: status guardado via setMuseProfileItem, resumo via setMuseProfileSummary', /setMuseProfileItem\(pr, p\.id, itemId, status, note\)/.test(mp) && /setMuseProfileSummary\(pr, p\.id, e\.target\.value\)/.test(mp))

// 3. As 6 plataformas e as URLs de perfil (nada inventado).
check('plataformas: as 6, na ordem da análise da aba Plano por plataforma + Glassdoor', MUSE_PROFILE_PLATFORMS.map((p) => p.id).join(',') === 'linkedin,catho,indeed,gupy,solides,glassdoor', JSON.stringify(MUSE_PROFILE_PLATFORMS.map((p) => p.id)))
check('plataformas: toda home é URL https', MUSE_PROFILE_PLATFORMS.every((p) => /^https:\/\//.test(p.home)), JSON.stringify(MUSE_PROFILE_PLATFORMS.map((p) => p.home)))
const auditHome = (id) => (auditJs.match(new RegExp(`id: '${id}'[^}]*home: '([^']+)'`)) || [])[1]
check('urls: homes iguais às da análise da aba Plano por plataforma', ['linkedin', 'catho', 'indeed', 'gupy', 'solides'].every((id) => MUSE_PROFILE_PLATFORMS.find((p) => p.id === id)?.home === auditHome(id)), JSON.stringify(MUSE_PROFILE_PLATFORMS.map((p) => [p.id, p.home])))
check('urls: Glassdoor sem URL de perfil no código usa a home da plataforma', MUSE_PROFILE_PLATFORMS.find((p) => p.id === 'glassdoor')?.home === 'https://www.glassdoor.com.br/' && /id: 'glassdoor',[\s\S]*?jobsUrl: 'https:\/\/www\.glassdoor\.com\.br\/'/.test(platformsJs))
check('urls: LinkedIn usa a URL cadastrada em Configurações quando existir', /p\.id === 'linkedin' && prefs\?\.linkedinUrl/.test(mp))

// 4. Checklist: itens do desenho + específicos que o código já conhece.
check('checklist: os 12 itens do desenho + URL do LinkedIn + teste da Sólides', MUSE_PROFILE_ITEMS.map((i) => i.id).join(',') === 'foto,titulo,resumo,experiencia,habilidades,formacao,localizacao,contato,curriculo,pretensao,disponibilidade,links,url,teste', MUSE_PROFILE_ITEMS.map((i) => i.id).join(','))
check('checklist: ids únicos e todo item vale para ao menos 1 plataforma', new Set(MUSE_PROFILE_ITEMS.map((i) => i.id)).size === MUSE_PROFILE_ITEMS.length && MUSE_PROFILE_ITEMS.every((i) => i.label && i.platforms.length > 0))
check('checklist: LinkedIn tem foto, título, resumo, URL e links (sem currículo nem pretensão)', museProfileItems('linkedin').map((i) => i.id).join(',') === 'foto,titulo,resumo,experiencia,habilidades,formacao,localizacao,contato,links,url', museProfileItems('linkedin').map((i) => i.id).join(','))
check('checklist: Catho tem pretensão e título (sem resumo nem currículo)', museProfileItems('catho').map((i) => i.id).join(',') === 'foto,titulo,experiencia,habilidades,formacao,localizacao,contato,pretensao', museProfileItems('catho').map((i) => i.id).join(','))
check('checklist: Indeed tem currículo, pretensão e disponibilidade', museProfileItems('indeed').map((i) => i.id).join(',') === 'foto,titulo,experiencia,habilidades,formacao,localizacao,contato,curriculo,pretensao,disponibilidade', museProfileItems('indeed').map((i) => i.id).join(','))
check('checklist: Gupy tem resumo e links (sem título nem pretensão)', museProfileItems('gupy').map((i) => i.id).join(',') === 'foto,resumo,experiencia,habilidades,formacao,localizacao,contato,links', museProfileItems('gupy').map((i) => i.id).join(','))
check('checklist: Sólides tem o teste Profiler (sem currículo nem pretensão)', museProfileItems('solides').map((i) => i.id).join(',') === 'foto,experiencia,habilidades,formacao,localizacao,contato,links,teste', museProfileItems('solides').map((i) => i.id).join(','))
check('checklist: Glassdoor tem currículo e links (sem pretensão nem teste)', museProfileItems('glassdoor').map((i) => i.id).join(',') === 'foto,titulo,resumo,experiencia,habilidades,formacao,localizacao,contato,curriculo,links', museProfileItems('glassdoor').map((i) => i.id).join(','))
check('checklist: plataforma desconhecida não tem checklist (negativo)', museProfileItems('outra').length === 0 && museProfileItems().length === 0)

// 5. Funcional: registro de item por plataforma.
const now = new Date('2026-12-08T10:00:00-03:00')
const p1 = setMuseProfileItem(null, 'linkedin', 'foto', 'ok', 'Foto profissional', now)
check('registro: cria a plataforma com item, rótulo, status, nota e data', p1.linkedin?.updatedAt === now.toISOString() && p1.linkedin?.items.length === 1 && p1.linkedin.items[0].id === 'foto' && p1.linkedin.items[0].label === 'Foto de perfil' && p1.linkedin.items[0].status === 'ok' && p1.linkedin.items[0].note === 'Foto profissional', JSON.stringify(p1))
const p2 = setMuseProfileItem(p1, 'linkedin', 'titulo', 'melhorar', 'Trocar o fundo', now)
check('registro: segundo item preserva o primeiro', p2.linkedin?.items.length === 2 && p2.linkedin.items[0].id === 'foto' && p2.linkedin.items[1].status === 'melhorar', JSON.stringify(p2))
const p3 = setMuseProfileItem(p2, 'linkedin', 'foto', 'falta', '', now)
check('registro: atualizar o item troca o status e limpa a nota', p3.linkedin?.items.length === 2 && p3.linkedin.items.find((x) => x.id === 'foto')?.status === 'falta' && p3.linkedin.items.find((x) => x.id === 'foto')?.note === '', JSON.stringify(p3))
const p4 = setMuseProfileItem(p3, 'linkedin', 'resumo', '', 'Escrever o Sobre', now)
check('registro: só nota, sem status, guarda o item sem status', p4.linkedin?.items.length === 3 && p4.linkedin.items.find((x) => x.id === 'resumo')?.status === '' && p4.linkedin.items.find((x) => x.id === 'resumo')?.note === 'Escrever o Sobre', JSON.stringify(p4))
const p5 = setMuseProfileItem(p4, 'linkedin', 'resumo', '', '', now)
check('registro: limpar status e nota remove o item', p5.linkedin?.items.length === 2 && !p5.linkedin.items.some((x) => x.id === 'resumo'), JSON.stringify(p5))
const p6 = setMuseProfileItem(p5, 'linkedin', 'titulo', '', '', now)
check('registro: limpar um item mantém os demais', p6.linkedin?.items.length === 1 && p6.linkedin.items[0].id === 'foto', JSON.stringify(p6))
const p7 = setMuseProfileItem(p6, 'linkedin', 'foto', '', '', now)
check('registro: limpar o último item sem resumo remove a plataforma', p7.linkedin === undefined && Object.keys(p7).length === 0, JSON.stringify(p7))
check('registro: status inválido não toca no estado (negativo)', JSON.stringify(setMuseProfileItem(p2, 'linkedin', 'foto', 'pronto', 'x', now)) === JSON.stringify(p2))
check('registro: item desconhecido não entra (negativo)', JSON.stringify(setMuseProfileItem(p2, 'linkedin', 'cor', 'ok', 'x', now)) === JSON.stringify(p2))
check('registro: sem plataforma ou sem item não toca no estado (negativo)', JSON.stringify(setMuseProfileItem(p2, '', 'foto', 'ok', '', now)) === JSON.stringify(p2) && JSON.stringify(setMuseProfileItem(p2, 'linkedin', '', 'ok', '', now)) === JSON.stringify(p2))

// 6. Funcional: resumo e limpeza da plataforma.
const s1 = setMuseProfileSummary(p2, 'linkedin', 'Falta melhorar o título', now)
check('resumo: guarda o resumo da plataforma sem apagar os itens', s1.linkedin?.resumo === 'Falta melhorar o título' && s1.linkedin?.items.length === 2, JSON.stringify(s1))
const s2 = setMuseProfileSummary(s1, 'linkedin', '   ', now)
check('resumo: resumo vazio apaga o resumo sem apagar os itens', s2.linkedin?.resumo === '' && s2.linkedin?.items.length === 2, JSON.stringify(s2))
const s3 = setMuseProfileSummary(null, 'gupy', 'Perfil desatualizado', now)
const s4 = setMuseProfileSummary(s3, 'gupy', '', now)
check('resumo: resumo vazio sem itens remove a plataforma', s4.gupy === undefined, JSON.stringify(s4))
check('resumo: sem plataforma não toca no estado (negativo)', JSON.stringify(setMuseProfileSummary(p2, '', 'x', now)) === JSON.stringify(p2))
check('limpar: apaga a análise da plataforma', clearMuseProfile(p2, 'linkedin').linkedin === undefined)
check('limpar: plataforma sem análise não faz nada (negativo)', JSON.stringify(clearMuseProfile(p2, 'gupy')) === JSON.stringify(p2))

// 7. Funcional: status e contagem da seção.
check('status: ok/melhorar/falta com rótulos em português', MUSE_PROFILE_STATUSES.ok?.label === 'OK' && MUSE_PROFILE_STATUSES.melhorar?.label === 'Melhorar' && MUSE_PROFILE_STATUSES.falta?.label === 'Faltando' && Object.keys(MUSE_PROFILE_STATUSES).join(',') === 'ok,melhorar,falta')
const prof = setMuseProfileItem(setMuseProfileItem(setMuseProfileItem(null, 'linkedin', 'foto', 'ok', '', now), 'linkedin', 'titulo', 'melhorar', '', now), 'gupy', 'resumo', 'falta', '', now)
check('contagem: plataformas analisadas e itens por status', JSON.stringify(museProfileCounts(prof)) === JSON.stringify({ analyzed: 2, ok: 1, melhorar: 1, falta: 1 }), JSON.stringify(museProfileCounts(prof)))
const prof2 = setMuseProfileItem(prof, 'gupy', 'links', '', 'Adicionar GitHub', now)
check('contagem: item só com nota não conta como ok/melhorar/falta', museProfileCounts(prof2).ok === 1 && museProfileCounts(prof2).melhorar === 1 && museProfileCounts(prof2).falta === 1 && museProfileCounts(prof2).analyzed === 2, JSON.stringify(museProfileCounts(prof2)))
check('contagem: perfil vazio zera tudo (negativo)', JSON.stringify(museProfileCounts(null)) === JSON.stringify({ analyzed: 0, ok: 0, melhorar: 0, falta: 0 }) && JSON.stringify(museProfileCounts({})) === JSON.stringify({ analyzed: 0, ok: 0, melhorar: 0, falta: 0 }))

// 8. O fluxo de envio não foi alterado.
const q = [
  { id: 'a', platform: 'catho', status: 'fila' },
  { id: 'b', platform: 'indeed', status: 'kit' },
  { id: 'c', platform: 'gupy', status: 'enviada' },
]
check('envio: museSendable continua só fila/kit', museSendable(q).map((x) => x.id).join(',') === 'a,b')
check('envio: sem enviável não há rodada', startMuseRound(q.filter((x) => x.status === 'enviada')) === null)
const sent = confirmMuseSent({ id: 'a', status: 'fila' }, 'site confirmou')
check('envio: confirmMuseSent continua com origem muse', sent.status === 'enviada' && sent.confirmedMode === 'muse')
check('envio: botão do modo e confirmação do Muse continuam no ApplyQueue', /Enviar com a ajuda do Muse/.test(aq) && /onClick=\{\(\) => confirmMuse\(museCurrent\)\}/.test(aq))
check('envio: a seção de perfil não referencia o fluxo de envio (negativo)', !/confirmMuseSent|startMuseRound|museSendable|MUSE_ROUND_KEY/.test(mp))

check('arquivo do check existe', existsSync(new URL('../scripts/check-perfil-muse.mjs', import.meta.url)))

console.log(failures ? `\n${failures} checagem(ns) falharam` : '\ncheck-perfil-muse: tudo certo')
process.exit(failures ? 1 : 0)
