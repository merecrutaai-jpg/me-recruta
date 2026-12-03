# Extensão Me Recruta — Copiloto (v0.1)

## Instalar (Chrome ou Edge)
1. Abra `chrome://extensions` (ou `edge://extensions`).
2. Ative **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha esta pasta `extension`.
4. Rode o painel (`npm run dev`) e recarregue a página: aparece "Extensão conectada".

## O que faz
- Detecta se você está logado no LinkedIn, Catho, Gupy, Indeed e Sólides e qual conta (lê só a página; nunca senhas).
- "Verificar agora" (popup ou painel) abre cada site em segundo plano, confere e fecha.
- Botão **E** em cada site: inserir textos do perfil no campo selecionado, anexar o currículo no campo de upload, salvar a vaga da página.
- Sincroniza com o painel em `http://localhost` (status, textos gerados, currículo, vagas salvas).

## Calibração
Seletores ficam em `sites.js`. Sólides calibrado em 01/12/2026 com conta real; os demais
precisam de calibração após login (sites mudam de layout com frequência).
