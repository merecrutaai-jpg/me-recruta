# Ficha da Chrome Web Store — Me Recruta (pt-BR)

Textos prontos para colar no painel da loja. Nada aqui inventa dados da
responsável: CNPJ/CPF e endereço são preenchidos pela Karolaine na conta
de desenvolvedor do Google, não no pacote.

## Nome
Me Recruta — Copiloto

## Descrição curta (máx. 132 caracteres)
Veja onde você está logado e candidate-se com o currículo e as respostas prontas. Envio automático opcional.

## Descrição completa
O Me Recruta é um copiloto de busca de emprego para LinkedIn, Catho, Gupy,
Indeed e Sólides. A extensão mostra em quais plataformas você está logado,
ajuda a preencher perfis e candidaturas com os seus próprios dados e, se
você ligar o modo automático, envia as vagas da sua fila — sempre com o
currículo que você cadastrou, sem inventar nada.

O que a extensão faz:
- Mostra o status de login de cada plataforma e qual conta está conectada.
- Preenche campos do perfil e do formulário da vaga com textos gerados a
  partir do seu currículo.
- Anexa o currículo adaptado para cada vaga.
- No modo automático (opcional, desligado por padrão nas 3 primeiras
  candidaturas, que sempre pedem a sua confirmação), abre cada vaga da
  fila, confere empresa e modalidade, pula empresas da sua lista de
  exclusão e confirma o envio na mesma fila do site.

O que ela NÃO faz:
- Não lê nem guarda senhas, cookies ou tokens das plataformas de vagas.
- Não envia nada sem a sua autorização: o modo automático só funciona
  quando você liga em Configurações, e você pode pausar ou parar a fila.
- Sem a extensão, o Me Recruta continua funcionando: o kit da vaga (PDF
  adaptado + respostas prontas) é o modo padrão e gratuito.

## Categoria
Produtividade

## Idioma
Português (Brasil)

## Propósito único (campo obrigatório da loja)
Ajudar a pessoa a acompanhar e enviar candidaturas a vagas com os
próprios dados, no LinkedIn, Catho, Gupy, Indeed e Sólides.

## Política de privacidade
https://me-recruta.pages.dev/privacidade.html

## Permissões — justificativa (uma por uma)

- **storage**: guardar localmente status de login, perfil, currículo e a
  fila de candidaturas, para o painel e a extensão verem o mesmo estado.
- **tabs**: abrir as páginas das vagas em segundo plano durante o envio
  automático e a verificação de login, e fechar as abas ao terminar.
- **scripting**: ler o texto da página da vaga para conferir empresa e
  modalidade, e preencher o formulário com os dados do seu currículo.
- **alarms**: rodar o envio diário agendado e a verificação periódica de
  login, sem manter nada ligado o tempo todo.
- **cookies**: verificar se a sessão existe e quando o login expira em
  cada plataforma. Só o nome e a validade são usados — o valor do cookie
  nunca é lido nem enviado.
- **notifications**: avisar quando uma conta desconecta ou o login está
  prestes a expirar.
- **Host (linkedin.com, catho.com.br, gupy.io, indeed.com,
  vagas.solides.com.br, solides.jobs, me-recruta.pages.dev)**: as
  plataformas de vagas onde a candidatura acontece, e o site do Me
  Recruta, com quem a extensão conversa.

## Imagens (em `store/images/`)

- Capturas de tela (1280×800, ao menos 1): `captura-1-1280x800.png` a
  `captura-5-1280x800.png` — conferir se ainda mostram a tela atual
  antes de enviar.
- Ícone 128×128: `icone-128x128.png`.
- Promocionais: `promo-grande-1400x560.png` (1400×560),
  `promo-pequeno-440x280.png` (440×280).
