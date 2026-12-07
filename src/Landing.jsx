// Página inicial pública do Me Recruta (antes do login) — 07/12/2026.
// O Pipo (pipo-viva, comemorando com o check verde) é o mascote principal e
// vai em destaque no hero; o pipo-hero (voando com o currículo) ilustra o
// "como funciona". Imagens embutidas em ./mascote (data URI webp).
import { PIPO } from './mascote'

const PLATFORMS = ['LinkedIn', 'Catho', 'Gupy', 'Indeed', 'Sólides']

export default function Landing({ onEnter, onCreate }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
        <span className="flex items-center gap-2 text-lg font-bold">
          <img src={PIPO.viva} alt="Pipo, o aviãozinho de currículos" className="h-9 w-9 rounded-full object-cover" />
          Me Recruta
        </span>
        <span className="flex gap-2">
          <button type="button" onClick={onEnter} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium">Entrar</button>
          <button type="button" onClick={onCreate} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white">Criar conta</button>
        </span>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-16">
        {/* Hero — Pipo-viva em destaque: o mascote principal. */}
        <section className="grid items-center gap-8 py-10 md:grid-cols-2">
          <div>
            <h1 className="text-3xl font-bold leading-tight md:text-4xl">Seu currículo voando para as vagas certas</h1>
            <p className="mt-3 text-lg text-slate-600">
              O Me Recruta é um copiloto gratuito de busca de emprego: ele adapta o seu currículo a cada vaga
              e organiza suas candidaturas no LinkedIn, Catho, Gupy, Indeed e Sólides — sem inventar habilidades.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" onClick={onCreate} className="rounded-lg bg-emerald-700 px-5 py-3 font-medium text-white">Criar conta grátis</button>
              <button type="button" onClick={onEnter} className="rounded-lg border border-slate-300 bg-white px-5 py-3 font-medium">Já tenho conta</button>
            </div>
            <p className="mt-3 text-sm text-slate-500">Grátis, sem instalar nada para começar. A extensão do navegador é opcional.</p>
          </div>
          <figure className="text-center">
            <img src={PIPO.viva} alt="Pipo, o aviãozinho de currículos, comemorando com um check verde" className="mx-auto w-full max-w-sm rounded-3xl" />
            <figcaption className="mt-2 text-sm text-slate-500">Oi! Eu sou o <strong className="text-slate-700">Pipo</strong>, o aviãozinho de currículos. Eu levo o seu currículo até a vaga certa. ✈️</figcaption>
          </figure>
        </section>

        {/* O que o Me Recruta faz */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <h2 className="text-xl font-semibold">O que o Me Recruta faz por você</h2>
          <ul className="mt-4 grid gap-4 text-sm text-slate-600 md:grid-cols-2">
            <li><strong className="text-slate-800">Kit da vaga:</strong> currículo adaptado em PDF + respostas prontas para copiar e colar, com a aderência da vaga ao seu perfil.</li>
            <li><strong className="text-slate-800">Fila única:</strong> todas as suas candidaturas organizadas, com ou sem extensão, e confirmação em 1 clique.</li>
            <li><strong className="text-slate-800">Sem depender da extensão:</strong> o modo padrão funciona no navegador — você abre a vaga, anexa o PDF e envia. A extensão é opcional e só acelera o envio automático.</li>
            <li><strong className="text-slate-800">Nas plataformas que você já usa:</strong> {PLATFORMS.join(', ')}.</li>
          </ul>
        </section>

        {/* Como funciona em 3 passos — Pipo-hero voando como ilustração. */}
        <section className="mt-10 grid items-center gap-8 md:grid-cols-2">
          <img src={PIPO.hero} alt="Pipo voando com um mini currículo" className="mx-auto w-full max-w-sm rounded-3xl" />
          <div>
            <h2 className="text-xl font-semibold">Como funciona</h2>
            <ol className="mt-4 list-decimal space-y-3 pl-5 text-slate-600">
              <li><strong className="text-slate-800">Cadastre seu currículo</strong> — ele é a fonte da verdade de tudo: nada é inventado nas candidaturas.</li>
              <li><strong className="text-slate-800">Monte a fila de vagas</strong> — cole o link ou o texto da vaga e deixe o Pipo preparar o kit de cada uma.</li>
              <li><strong className="text-slate-800">Candidate-se com o kit</strong> — baixe o PDF adaptado, copie as respostas e envie na plataforma. O Pipo voa, você contrata.</li>
            </ol>
          </div>
        </section>

        {/* Gratuito + LGPD */}
        <section className="mt-10 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-sm text-emerald-900">
          <h2 className="font-semibold">Grátis — e os seus dados são seus</h2>
          <p className="mt-1">O Me Recruta é gratuito. Seus dados ficam na sua conta e você pode pedir a exclusão deles quando quiser. Nunca pedimos as senhas do LinkedIn, Catho, Gupy, Indeed ou Sólides, e nunca inventamos habilidades no seu currículo.</p>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 py-6 text-center text-xs text-slate-500">
        <p>Me Recruta, CNPJ 61.012.683/0001-91 · Contato para privacidade e para exercer seus direitos: <a href="mailto:merecrutaai@gmail.com" className="underline">merecrutaai@gmail.com</a></p>
        <p className="mt-1">Endereço: Jardim Melvi, Praia Grande — SP · <a href="./privacidade.html" className="underline">Política de privacidade</a></p>
      </footer>
    </div>
  )
}
