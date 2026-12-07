# Extensão Me Recruta — Copiloto (v1.6.0)

## Instalar (Chrome ou Edge)
1. Abra `chrome://extensions` (ou `edge://extensions`).
2. Ative **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha esta pasta `extension`.
4. Rode o painel (`npm run dev`) e recarregue a página: aparece "Extensão conectada".

Para a versão da loja, veja `STORE.md` — o pacote é gerado por
`npm run ext:store -- --domain me-recruta.pages.dev --version 1.6.0`.

## O que faz
- Detecta se você está logado no LinkedIn, Catho, Gupy, Indeed e Sólides e qual conta (lê só a página; nunca senhas).
- "Verificar agora" (popup ou painel) abre cada site em segundo plano, confere e fecha.
- Botão **E** em cada site: inserir textos do perfil no campo selecionado, anexar o currículo no campo de upload, salvar a vaga da página.
- Sincroniza com o painel em `http://localhost` (status, textos gerados, currículo, vagas salvas).

## Modo automático — Fase 3 (a extensão é opcional)

O modo sem extensão é o padrão: o kit da vaga (PDF + respostas) funciona
sozinho. A extensão só automatiza o envio de quem ligou o modo automático
em Configurações — e consome a **mesma fila do servidor** que o app mostra:

- `GET /api/queue`: a extensão lê os itens da fila (Na fila / Kit pronto)
  e envia nessa ordem, sem inventar vagas. Itens de Gupy/Sólides não têm
  candidatura automática e ficam para o modo manual.
- `POST /api/queue/:id/confirm`: cada tentativa é confirmada pela API com
  `mode: 'extension'` — enviada, pulada (com motivo), precisa de você ou
  não enviada (com o motivo específico da falha). O servidor só muda o
  status do item que já existe: não há registro duplicado.
- A extensão **não guarda o token do Supabase**: quem chama a API é o app
  (aba logada), pelo canal `app:ask` — a extensão só pede e recebe o
  resultado. Sem servidor (tabelas não aplicadas, app fechado sem login),
  o envio diário cai no fluxo local de antes.
- Limites diários: o restante do dia vem de `GET /api/usage` (contagem do
  servidor) e, sem servidor, do log local. Quando a cota acaba, a extensão
  para — não tenta de novo no mesmo dia.
- 3 primeiras candidaturas: enquanto a pessoa não tiver 3 candidaturas
  registradas, o automático só enfileira para confirmação — nunca envia
  sozinho. A confirmação aparece no app ("Pode enviar estas candidaturas?").

## Calibração
Seletores ficam em `sites.js`. Sólides calibrado em 01/12/2026 com conta real; os demais
precisam de calibração após login (sites mudam de layout com frequência).
