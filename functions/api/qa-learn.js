// POST /api/qa/learn — "Aprender resposta" (Fase 2, plano §5).
// Valida e normaliza uma resposta editada/colada para o banco de respostas.
// O banco em si vive nas preferências da pessoa (answerBank, sincronizado
// com a conta via user_state) — não há ainda tabela qa_bank no Supabase
// (Fase 1) — então este endpoint autentica, valida e devolve a entrada
// normalizada; quem grava é o navegador. Documentos e dados pessoais
// nunca são aceitos.
import { json, norm, clip, requireUser } from '../../lib/ai.js'

const ID_DOC_Q = /\b(cpf|rg|cnh|passaporte|pis|ctps|documento de identidade|data de nascimento)\b/i

export async function onRequestPost({ request }) {
  if (!(await requireUser(request))) return json({ error: 'login_necessario' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'json_invalido' }, 400) }
  const question = clip(body.question, 300)
  const answer = clip(body.answer, 500)
  if (!question?.trim() || !answer?.trim()) return json({ error: 'resposta_vazia' }, 400)
  if (ID_DOC_Q.test(question)) return json({ error: 'dado_pessoal', message: 'Dado pessoal: não é guardado no banco de respostas.' }, 400)
  const key = norm(question).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!key) return json({ error: 'resposta_vazia' }, 400)
  return json({ ok: true, key, question: question.trim(), answer: answer.trim() })
}
