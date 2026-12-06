// Me Recruta — lê o texto completo de uma página de detalhes do LinkedIn
// (/in/<slug>/details/experience|education|certifications|courses|languages/). Só leitura.
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const FOOTER = /\n(Sobre|About)\n\n(Acessibilidade|Accessibility)\n/

  async function readDetails() {
    const t0 = Date.now()
    let text = ''
    while (Date.now() - t0 < 15000) {
      const sc = document.querySelector('main#workspace') || document.scrollingElement
      sc.scrollTo(0, 0)
      text = (document.querySelector('main') || document.body).innerText
      const body = text.split(FOOTER)[0].trim()
      // Carregou quando há conteúdo antes do rodapé (ou a seção está vazia de verdade, após 8s).
      if (body.length > 30 || Date.now() - t0 > 8000) break
      await sleep(700)
    }
    // Rola até o fim para carregar itens tardios.
    const sc = document.querySelector('main#workspace') || document.scrollingElement
    for (let i = 0; i < 8; i++) { sc.scrollBy(0, 1500); await sleep(350) }
    sc.scrollTo(0, 0)
    text = (document.querySelector('main') || document.body).innerText
    const body = text.split(FOOTER)[0].replace(/\n{3,}/g, '\n\n').trim()
    return { ok: true, text: body.slice(0, 12000) }
  }

  chrome.runtime?.onMessage?.addListener((msg, _s, reply) => {
    if (msg?.type !== 'lidetails:read') return
    if (!/\/details\//.test(location.pathname)) { reply({ ok: false, error: 'não é página de detalhes' }); return }
    readDetails().then(reply, (e) => reply({ ok: false, error: String(e) }))
    return true
  })
})()
