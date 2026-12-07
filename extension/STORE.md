# Publicar a extensão na Chrome Web Store

Guia de envio da versão 1.6.0 (Fase 3 — automático opcional). **Nada aqui
publica sozinho**: o envio é feito por uma pessoa, na conta de
desenvolvedor do Google. O que este PR deixa pronto é o pacote, os textos
da loja e os assets — a publicação em si é uma decisão da Karolaine.

## 1. Gerar o pacote

```bash
npm run ext:store -- --domain me-recruta.pages.dev --version 1.6.0
```

Gera `store/me-recruta-extension-1.6.0.zip` (a ponte aponta para
`https://me-recruta.pages.dev/*`, sem localhost). Antes de enviar, confira:

- `manifest.json` tem `version: 1.6.0` — a loja exige versão maior que a
  anterior a cada envio.
- O zip inclui `server-queue.js` (fila do servidor, Fase 3) e não inclui
  `README.md` nem nenhum arquivo fora de `extension/`.
- Instale o zip descompactado em `chrome://extensions` (Modo do
  desenvolvedor → Carregar sem compactação) e teste: login no painel,
  fila com ao menos uma vaga importada, "Enviar com a extensão" — o item
  tem que virar "Enviada (automática)" no app e no servidor.

## 2. Conta de desenvolvedor

- Criar em https://chromewebstore.google.com/devconsole — taxa única de
  US$ 5 (cartão internacional), conta Google da responsável.
- Nenhum dado da responsável (CNPJ/CPF, endereço) vai no pacote: a loja
  pede os dados da conta no painel do Google, não no código.

## 3. Preencher a ficha (textos prontos)

Todos os textos estão em `store/listing-pt-BR.md`, com:

- Nome, descrição curta (≤ 132 caracteres) e descrição completa.
- Categoria: Produtividade. Idioma: português (Brasil).
- Propósito único (exigido pela loja) e justificativa de cada permissão.
- Política de privacidade: https://me-recruta.pages.dev/privacidade.html
  (já publicada; diz que a extensão não executa código baixado e que a
  distribuição hoje é manual, com a loja prevista em breve).

## 4. Imagens (já existem em `store/images/`)

- Capturas de tela (1280×800): `captura-1-1280x800.png` até
  `captura-5-1280x800.png` — ao menos 1 é obrigatória; confira se ainda
  mostram a tela atual antes de enviar (refaça se o layout mudou).
- Ícone 128×128: `icone-128x128.png`.
- Promocionais (opcionais): `promo-grande-1400x560.png`,
  `promo-pequeno-440x280.png`.

## 5. Revisão e publicação

- Enviar para revisão: a análise do Google costuma levar alguns dias e
  pode pedir ajustes (é normal na primeira publicação).
- Depois da aprovação, o item ganha um ID e uma URL do tipo
  `https://chromewebstore.google.com/detail/me-recruta/<id>`.

## 6. Depois de publicado — ligar o botão do site

1. No deploy (Cloudflare Pages), configurar:
   `VITE_CHROME_STORE_URL=https://chromewebstore.google.com/detail/me-recruta/<id>`
   (e `VITE_EDGE_STORE_URL=…` se publicar também no Edge Add-ons).
2. O botão de `src/InstallExtension.jsx` passa a levar direto à loja.
3. Atualizar o texto da política de privacidade
   (`public/privacidade.html` e `store/privacy-policy.html`, que são
   cópias idênticas): trocar "a publicação na Chrome Web Store está
   prevista em breve" pela publicação feita, com o link da loja.
4. Manter o `.zip` manual como alternativa (o build já gera
   `public/downloads/me-recruta-extensao.zip`).

## Edge Add-ons (opcional, depois)

O mesmo zip serve: o painel é https://partner.microsoft.com/dashboard —
o processo é parecido, com a sua própria revisão. Não é pré-requisito
para a Chrome Web Store.
