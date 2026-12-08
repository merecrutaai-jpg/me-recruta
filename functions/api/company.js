// GET /api/company?cnpj= — envio de e-mail, Fase 1 (07/12/2026).
// Busca a empresa por CNPJ na BrasilAPI (gratuita, sem chave), no servidor.
// Não há busca por nome nas APIs gratuitas: todo lookup gratuito é por
// número de CNPJ. Não armazena a base inteira — só devolve a empresa
// consultada; o que fica guardado é só o envio (email_sends), se a pessoa
// decidir enviar. Telefone NÃO é persistido (só exibido na tela).
import { json, withTimeout } from '../../lib/ai.js'
import { validCnpj, digitsOnly } from '../../lib/email.js'

const BRASILAPI_HOST = 'https://brasilapi.com.br'
const FETCH_TIMEOUT_MS = 10000

export function mapBrasilApi(d) {
  const addr = [d?.logradouro, d?.numero, d?.complemento, d?.bairro, d?.municipio, d?.uf, d?.cep]
    .filter((x) => String(x || '').trim()).join(', ')
  return {
    cnpj: digitsOnly(d?.cnpj),
    razao_social: String(d?.razao_social || ''),
    nome_fantasia: String(d?.nome_fantasia || ''),
    situacao: String(d?.descricao_situacao_cadastral || d?.situacao_cadastral || ''),
    mei: d?.opcao_pelo_mei === true,
    cnae: String(d?.cnae_fiscal || ''),
    cnae_descricao: String(d?.cnae_fiscal_descricao || ''),
    // Porte/tamanho da Receita (MEI/ME/EPP/demais) — preparo da Fase 2, que
    // filtra o diretório por tamanho. Só exibido na tela, não persistido.
    porte: String(d?.descricao_porte || ''),
    porte_codigo: String(d?.porte || ''),
    endereco: addr,
    municipio: String(d?.municipio || ''),
    uf: String(d?.uf || ''),
    email: String(d?.email || '').trim().toLowerCase(),
    // Só para exibir na tela: telefone de MEI não é persistido em lugar nenhum.
    telefone: String(d?.ddd_telefone_1 || d?.telefone1 || '').trim(),
  }
}

export async function onRequestGet({ request }) {
  const url = new URL(request.url)
  const cnpj = digitsOnly(url.searchParams.get('cnpj'))
  if (!validCnpj(cnpj)) return json({ error: 'cnpj_invalido', message: 'Informe um CNPJ válido com 14 dígitos.' }, 400)
  let res
  try {
    res = await withTimeout(fetch(`${BRASILAPI_HOST}/api/cnpj/v1/${cnpj}`, { headers: { accept: 'application/json' } }), FETCH_TIMEOUT_MS)
  } catch (e) {
    return json({ error: 'sem_resposta', message: `A consulta de CNPJ não respondeu (${String(e?.message || e).slice(0, 80)}). Tente de novo em instantes.` }, 502)
  }
  if (res.status === 404) return json({ error: 'cnpj_nao_encontrado', message: 'Nenhuma empresa com esse CNPJ na base pública.' }, 404)
  if (!res.ok) return json({ error: 'consulta_falhou', message: `A consulta de CNPJ falhou (HTTP ${res.status}). Tente de novo em instantes.` }, 502)
  const data = await res.json().catch(() => null)
  if (!data?.cnpj) return json({ error: 'consulta_falhou', message: 'A consulta de CNPJ devolveu uma resposta vazia.' }, 502)
  return json({ ok: true, company: mapBrasilApi(data) })
}
