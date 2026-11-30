/**
 * Sub-aba "Funil" do painel do Colegio: leads -> visitas agendadas -> comparecidas
 * -> matriculas da campanha do proximo ano letivo, contra o plano (budget, CPL e
 * taxas meta). Substitui as abas "Preechimento funil" e o bloco FUNIL MARKETING da
 * "Budget Mkt" da planilha. Conta em lib/colegioFunil.ts.
 *
 * Cores: os totais sao brancos (campanha em andamento); a conversao entre etapas e
 * verde quando bate a taxa meta e vermelha quando fica abaixo; custo (CPL/CAC)
 * verde quando fica abaixo do planejado.
 */
import { ETAPAS, resumirFunil, rotuloDia, rotuloMes, type DiaFunil, type PlanoFunil } from "@/lib/colegioFunil";
import { BU_COLOR, COLOR } from "@/lib/brand";
import { BRL, fmtInt } from "@/lib/calc";

const n = (v: number) => fmtInt.format(Math.round(v));
const pct = (f: number | null) => (f === null ? "—" : `${(f * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const tomTaxa = (real: number | null, meta: number) => (real === null || meta <= 0 ? COLOR.neutral : real >= meta ? COLOR.ok : COLOR.danger);
const tomCusto = (real: number | null, meta: number) => (real === null || meta <= 0 ? COLOR.neutral : real <= meta ? COLOR.ok : COLOR.danger);

export default function FunilColegio({ dias, plano, semTabela }: { dias: DiaFunil[]; plano: PlanoFunil; semTabela: boolean }) {
  if (semTabela) {
    return (
      <section className="panel p-6 text-sm" style={{ color: COLOR.warning }}>
        O funil ainda nao foi ativado no banco: rode <b>supabase/colegio-turmas-funil.sql</b> no SQL Editor do Supabase.
      </section>
    );
  }
  const r = resumirFunil(dias, plano);
  if (r.diasLancados === 0) {
    return (
      <section className="panel p-6 text-sm text-white/60">
        Nenhum dia lancado ainda. Preencha em <b className="text-white">Configuracoes → Colegio → Funil</b>.
      </section>
    );
  }

  const AZUL = BU_COLOR.colegio_cppem;
  const maior = Math.max(1, ...ETAPAS.map((e) => r.totais[e.k]));
  // Conversao que chega em cada etapa (a partir da 2a)
  const conversoes = [
    null,
    { real: r.taxas.visita, meta: r.plano.tx_visita, texto: "dos leads agendaram" },
    { real: r.taxas.comparecimento, meta: r.plano.tx_comparecimento, texto: "das agendadas compareceram" },
    { real: r.taxas.matricula, meta: r.plano.tx_matricula, texto: "das comparecidas matricularam" },
  ];

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 xl:grid-cols-12">
        {/* Funil */}
        <section className="panel p-4 xl:col-span-7">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div className="eyebrow-label">Funil da campanha</div>
            <div className="text-[11px] text-white/40">
              {r.primeiroDia && r.ultimoDia ? `${rotuloDia(r.primeiroDia)} a ${rotuloDia(r.ultimoDia)}` : ""} · {r.diasLancados} dias lancados
            </div>
          </div>
          <div className="space-y-1">
            {ETAPAS.map((e, i) => {
              const v = r.totais[e.k];
              const meta = r.metas[e.k];
              const conv = conversoes[i];
              return (
                <div key={e.k}>
                  {conv && (
                    <div className="flex items-center gap-2 py-0.5 pl-[7.5rem] text-[11.5px] max-sm:pl-0">
                      <span className="text-white/30">↓</span>
                      <b className="tabular-nums" style={{ color: tomTaxa(conv.real, conv.meta) }}>{pct(conv.real)}</b>
                      <span className="text-white/50">{conv.texto}</span>
                      {conv.meta > 0 && <span className="text-white/35">· meta {pct(conv.meta)}</span>}
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-[6.75rem] shrink-0 font-ui text-[11px] font-bold uppercase leading-tight tracking-[0.1em] text-white/60">
                      {e.rotulo}
                    </div>
                    <div className="relative h-8 min-w-0 flex-1">
                      <div
                        className="absolute inset-y-0 left-0 rounded-md"
                        style={{
                          width: `${Math.max(3, (v / maior) * 100)}%`,
                          background: `linear-gradient(90deg, ${AZUL}cc, ${AZUL}66)`,
                        }}
                      />
                      <div
                        className="absolute inset-y-0 flex items-center pl-2 font-display text-[clamp(1.05rem,1.4vw,1.35rem)] font-bold tabular-nums text-white"
                        style={{ left: v / maior > 0.25 ? 0 : `${Math.max(3, (v / maior) * 100)}%` }}
                      >
                        {n(v)}
                      </div>
                    </div>
                    <div className="w-[7.5rem] shrink-0 text-right text-[11px] leading-tight">
                      {meta > 0 ? (
                        <>
                          <div className="text-white/45">meta <b className="tabular-nums text-white/80">{n(meta)}</b></div>
                          <div className="tabular-nums text-white/45">{pct(v / meta)} da meta</div>
                        </>
                      ) : (
                        <span className="text-white/30">sem meta</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Custo e conversao total */}
        <section className="panel overflow-hidden xl:col-span-5">
          <div className="-ml-px -mt-px grid h-full grid-cols-2">
            <Celula
              rotulo="Conversao total"
              valor={pct(r.taxas.total)}
              cor={tomTaxa(r.taxas.total, r.metas.leads > 0 ? r.metas.matriculas / r.metas.leads : 0)}
              linhas={[
                ["Meta", r.metas.leads > 0 ? pct(r.metas.matriculas / r.metas.leads) : "—"],
                ["Matric. / leads", `${n(r.totais.matriculas)} / ${n(r.totais.leads)}`],
              ]}
            />
            <Celula
              rotulo="Investido"
              valor={r.plano.investimento > 0 ? BRL.format(r.plano.investimento) : "—"}
              linhas={[
                ["Budget", r.plano.budget > 0 ? BRL.format(r.plano.budget) : "—"],
                ["Usado", r.plano.budget > 0 && r.plano.investimento > 0 ? pct(r.plano.investimento / r.plano.budget) : "nao informado"],
              ]}
            />
            <Celula
              rotulo="CPL (custo por lead)"
              valor={r.cplReal !== null ? BRL.format(r.cplReal) : "—"}
              cor={tomCusto(r.cplReal, r.plano.cpl)}
              linhas={[["Meta", r.plano.cpl > 0 ? BRL.format(r.plano.cpl) : "—"]]}
            />
            <Celula
              rotulo="CAC (custo por matricula)"
              valor={r.cacReal !== null ? BRL.format(r.cacReal) : "—"}
              cor={tomCusto(r.cacReal, r.metas.cac)}
              linhas={[["Meta", r.metas.cac > 0 ? BRL.format(r.metas.cac) : "—"]]}
            />
          </div>
        </section>
      </div>

      {/* Por mes */}
      <section className="panel overflow-hidden">
        <div className="px-4 pt-3 eyebrow-label">Por mes</div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] tabular-nums">
            <thead className="text-[10px] uppercase tracking-wider text-white/40">
              <tr className="text-right">
                <th className="px-4 py-1.5 text-left">Mes</th>
                <th className="px-3 py-1.5">Leads</th>
                <th className="px-3 py-1.5">Agendadas</th>
                <th className="px-3 py-1.5">Comparecidas</th>
                <th className="px-3 py-1.5">Matriculas</th>
                <th className="px-4 py-1.5">Lead → matricula</th>
              </tr>
            </thead>
            <tbody>
              {r.porMes.map((m) => (
                <tr key={m.mes} className="border-t border-[var(--hair)] text-right">
                  <td className="px-4 py-1.5 text-left font-semibold capitalize">{rotuloMes(m.mes)}</td>
                  <td className="px-3 py-1.5">{n(m.leads)}</td>
                  <td className="px-3 py-1.5">{n(m.agendadas)}</td>
                  <td className="px-3 py-1.5">{n(m.comparecidas)}</td>
                  <td className="px-3 py-1.5 font-semibold text-white">{n(m.matriculas)}</td>
                  <td className="px-4 py-1.5 text-white/70">{pct(m.conversao)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {r.diasEstranhos.length > 0 && (
          <p className="border-t border-[var(--hair)] px-4 py-2 text-[11px] leading-snug" style={{ color: COLOR.warning }}>
            Confira: {r.diasEstranhos.map((d) => `${rotuloDia(d.data)} (${d.agendadas} agendadas, ${d.comparecidas} comparecidas, ${d.matriculas} matriculas)`).join("; ")}.
            Mais comparecidas do que agendadas distorce as taxas: foi visita sem agendamento, evento ou lancamento acumulado?
          </p>
        )}
      </section>
    </div>
  );
}

function Celula({ rotulo, valor, cor, linhas }: { rotulo: string; valor: string; cor?: string; linhas: [string, string][] }) {
  return (
    <div className="cell flex min-w-0 flex-col justify-center px-4 py-3">
      <div className="kpi-label truncate leading-tight">{rotulo}</div>
      <div className="mt-1 truncate font-display text-[clamp(1.25rem,1.7vw,1.7rem)] font-bold leading-none tabular-nums" style={{ color: cor ?? COLOR.neutral }}>
        {valor}
      </div>
      <dl className="mt-2 space-y-0.5 border-t border-[var(--hair)] pt-1.5 text-[11.5px] leading-snug">
        {linhas.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-2">
            <dt className="shrink-0 text-white/45">{k}</dt>
            <dd className="min-w-0 truncate text-right font-semibold text-white/85">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
