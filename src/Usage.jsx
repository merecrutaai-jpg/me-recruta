// Tela de uso/cotas (Fase 2): uso do dia x limites por plataforma.
// O uso é calculado no navegador a partir da fila e das candidaturas
// registradas — o servidor ainda não tem tabelas de fila (Fase 1), então
// GET /api/usage só devolve os limites padrão; os limites efetivos são os
// configurados em Configurações. Nenhum número de cota da Cloudflare é
// prometido aqui: só os limites diários por plataforma que a própria pessoa
// configurou.
import { usageToday } from './queue'

export default function UsagePanel({ queue, apps, prefs }) {
  const { today, rows } = usageToday({ queue, apps, prefs })
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Uso de hoje <span className="font-normal text-slate-400">({today})</span></h2>
        <span className="text-xs text-slate-500">Limites configurados em Configurações · sem extensão, o envio é manual e o uso conta as confirmações</span>
      </div>
      <ul className="mt-3 space-y-3">
        {rows.map((r) => (
          <li key={r.id}>
            <div className="mb-1 flex justify-between text-sm">
              <span className="font-medium">{r.name}{!r.ready && <span className="ml-2 text-xs font-normal text-slate-400">em breve</span>}</span>
              <span className="text-slate-500">
                {!r.ready ? 'envio automático ainda não disponível nesta plataforma'
                  : !r.on ? `${r.used} enviada(s) hoje · limite pausado`
                  : `${r.used}/${r.limit} hoje${r.used >= r.limit ? ' · limite do dia atingido' : ''}`}
              </span>
            </div>
            {r.ready && (
              <div className="h-2 rounded-full bg-slate-100">
                <div className={`h-2 rounded-full ${r.used >= r.limit ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${r.limit ? Math.min(100, (r.used / r.limit) * 100) : 0}%` }} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
