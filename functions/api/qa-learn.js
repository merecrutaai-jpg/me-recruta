// POST /api/qa/learn — "Aprender resposta" (Fase 2, plano §5; persistência
// real na Fase 1). Valida e normaliza uma resposta editada/colada e a
// grava em qa_bank (chave única por usuário + pergunta normalizada).
// Sem a tabela (migration não aplicada), devolve stored:false e o navegador
// mantém a gravação local — sem erro para a pessoa. Documentos e dados
// pessoais nunca são aceitos.
import { json, norm, clip, authUser, sbRest, tableMissing } from '../../lib/ai.js'

const ID_DOC_Q = /\b(cpf|rg|cnh|passaporte|pis|ctps|documento de identidade|data de nascimento)\b/i

export async function onRequestPost({ request }) {
  const user = await authUser(request)
  if (!user) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const question = clip(body.question, 300)
  const answer = clip(body.answer, 500)
  if (!question?.trim() || !answer?.trim()) return json({ error: 'resposta_vazia' }, 400)
  if (ID_DOC_Q.test(question)) return json({ error: 'dado_pessoal', message: 'Dado pessoal: não é guardado no banco de respostas.' }, 400)
  const key = norm(question).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!key) return json({ error: 'resposta_vazia' }, 400)
  const saved = await sbRest(request, 'qa_bank?on_conflict=user_id,key&return=representation', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: { user_id: user.id, key, question: question.trim(), answer: answer.trim() },
  })
  if (tableMissing(saved)) {
    return json({ ok: true, stored: false, key, question: question.trim(), answer: answer.trim(), note: 'Tabela qa_bank ainda não aplicada — resposta validada, gravação só local.' })
  }
  if (!saved.ok) return json({ error: 'nao_salvei_a_resposta' }, 502)
  return json({ ok: true, stored: true, key, question: question.trim(), answer: answer.trim() })
}
