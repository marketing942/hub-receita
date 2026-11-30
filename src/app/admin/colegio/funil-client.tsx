"use client";
/**
 * Funil do Colegio (Configuracoes -> Colegio -> Funil): o plano da campanha (budget,
 * CPL, taxas meta, investido) e os numeros de cada dia. Substitui as abas
 * "Preechimento funil" e "Budget Mkt" da planilha. Busca o dado fresco ao montar
 * (Router Cache) e so libera a edicao depois. Contas em lib/colegioFunil.ts.
 */
import { useEffect, useMemo, useState } from "react";
import { Pencil, RotateCw, Save, Trash2 } from "lucide-react";
import NumberField from "@/components/NumberField";
import { COLOR } from "@/lib/brand";
import { BRL, fmtInt, todayISORecife } from "@/lib/calc";
import { ETAPAS, metasDoPlano, normalizarPlano, planoVazio, resumirFunil, rotuloDia, type DiaFunil, type EtapaK, type PlanoFunil } from "@/lib/colegioFunil";

const n = (v: number) => fmtInt.format(Math.round(v));
const diaVazio = (data: string): DiaFunil => ({ data, leads: 0, agendadas: 0, comparecidas: 0, matriculas: 0 });

export default function FunilClient() {
  const hoje = todayISORecife();
  const [dias, setDias] = useState<DiaFunil[]>([]);
  const [plano, setPlano] = useState<PlanoFunil>(planoVazio);
  const [estado, setEstado] = useState<"carregando" | "pronto" | "semTabela" | "falhou">("carregando");
  const [form, setForm] = useState<DiaFunil>(() => diaVazio(hoje));
  const [planoSujo, setPlanoSujo] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  useEffect(() => {
    fetch("/api/colegio/funil", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const j = await r.json();
        if (j.semTabela) return setEstado("semTabela");
        setDias(j.dias);
        setPlano(normalizarPlano(j.plano));
        const deHoje = (j.dias as DiaFunil[]).find((d) => d.data === hoje);
        if (deHoje) setForm(deHoje);
        setEstado("pronto");
      })
      .catch(() => setEstado("falhou"));
  }, [hoje]);

  const travado = estado !== "pronto";
  const resumo = useMemo(() => resumirFunil(dias, plano), [dias, plano]);
  const metas = metasDoPlano(normalizarPlano(plano));
  const jaExiste = dias.some((d) => d.data === form.data);

  function escolherData(data: string) {
    setForm(dias.find((d) => d.data === data) ?? diaVazio(data));
    setMsg(null);
  }

  async function enviar(body: object, metodo: "PUT" | "DELETE" = "PUT", url = "/api/colegio/funil") {
    const res = await fetch(url, {
      method: metodo,
      headers: { "content-type": "application/json" },
      body: metodo === "PUT" ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    const j = await res?.json().catch(() => null);
    return { ok: !!res?.ok, j };
  }

  async function salvarDia() {
    if (!form.data || form.data > hoje) return setMsg({ ok: false, t: "Escolha um dia ate hoje." });
    setOcupado("dia");
    const { ok, j } = await enviar({ dia: form });
    setOcupado(null);
    if (!ok) return setMsg({ ok: false, t: j?.error || "Erro ao salvar o dia." });
    setDias((ds) => [...ds.filter((d) => d.data !== form.data), j.dia].sort((a, b) => a.data.localeCompare(b.data)));
    setMsg({ ok: true, t: `${rotuloDia(form.data)} salvo.` });
  }

  async function excluirDia(data: string) {
    if (!confirm(`Apagar os numeros de ${rotuloDia(data)}?`)) return;
    setOcupado(data);
    const { ok, j } = await enviar({}, "DELETE", `/api/colegio/funil?data=${data}`);
    setOcupado(null);
    if (!ok) return setMsg({ ok: false, t: j?.error || "Erro ao apagar." });
    setDias((ds) => ds.filter((d) => d.data !== data));
    if (form.data === data) setForm(diaVazio(data));
    setMsg({ ok: true, t: `${rotuloDia(data)} apagado.` });
  }

  async function salvarPlano() {
    setOcupado("plano");
    const { ok, j } = await enviar({ plano });
    setOcupado(null);
    if (!ok) return setMsg({ ok: false, t: j?.error || "Erro ao salvar o plano." });
    setPlano(normalizarPlano(j.plano));
    setPlanoSujo(false);
    setMsg({ ok: true, t: "Plano salvo." });
  }

  const mudarPlano = (k: keyof PlanoFunil, v: number) => {
    setPlano((p) => ({ ...p, [k]: v }));
    setPlanoSujo(true);
  };

  if (estado === "semTabela") {
    return (
      <div className="panel p-4 text-sm" style={{ color: COLOR.warning }}>
        Falta criar as tabelas do funil: rode <b>supabase/colegio-turmas-funil.sql</b> no SQL Editor do Supabase e recarregue a pagina
        (o SQL ja traz os dias que estavam na planilha).
      </div>
    );
  }
  if (estado === "falhou") return <div className="panel p-4 text-sm" style={{ color: COLOR.danger }}>Nao foi possivel carregar. Recarregue a pagina.</div>;

  return (
    <div className="space-y-3">
      {msg && (
        <div className="text-sm" style={{ color: msg.ok ? COLOR.ok : COLOR.danger }} role="status">
          {msg.t}
        </div>
      )}

      {/* Lancar um dia */}
      <section className="panel p-4">
        <div className="eyebrow-label">Lancar dia</div>
        <p className="mt-1 text-xs text-white/45">Numeros do dia (nao acumulado). Escolher um dia ja lancado abre os numeros dele para corrigir.</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="label">Dia</span>
            <input type="date" className="input h-9 !w-40" max={hoje} value={form.data} onChange={(e) => escolherData(e.target.value)} disabled={travado} />
          </label>
          {ETAPAS.map((e) => (
            <label key={e.k} className="block">
              <span className="label">{e.rotulo}</span>
              <NumberField
                className="input h-9 !w-28"
                min={0}
                step={1}
                value={form[e.k]}
                onChange={(v) => setForm((f) => ({ ...f, [e.k as EtapaK]: Math.max(0, Math.floor(v || 0)) }))}
                disabled={travado}
                aria-label={e.rotulo}
              />
            </label>
          ))}
          <button className="btn-primary !py-2 text-sm" onClick={() => void salvarDia()} disabled={travado || ocupado === "dia"}>
            {ocupado === "dia" ? <RotateCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {jaExiste ? "Atualizar dia" : "Salvar dia"}
          </button>
        </div>
      </section>

      {/* Plano */}
      <section className="panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="eyebrow-label">Plano da campanha</div>
          <button className="btn-ghost !py-1.5 text-sm" onClick={() => void salvarPlano()} disabled={travado || !planoSujo || ocupado === "plano"}>
            {ocupado === "plano" ? <RotateCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Salvar plano
          </button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Campo rotulo="Budget de midia" prefixo="R$" valor={plano.budget} onChange={(v) => mudarPlano("budget", v)} disabled={travado} />
          <Campo rotulo="CPL meta" prefixo="R$" valor={plano.cpl} onChange={(v) => mudarPlano("cpl", v)} disabled={travado} />
          <Campo rotulo="Lead → visita" sufixo="%" valor={Math.round(plano.tx_visita * 1000) / 10} onChange={(v) => mudarPlano("tx_visita", Math.min(100, v) / 100)} disabled={travado} />
          <Campo rotulo="Comparecimento" sufixo="%" valor={Math.round(plano.tx_comparecimento * 1000) / 10} onChange={(v) => mudarPlano("tx_comparecimento", Math.min(100, v) / 100)} disabled={travado} />
          <Campo rotulo="Matricula / visita" sufixo="%" valor={Math.round(plano.tx_matricula * 1000) / 10} onChange={(v) => mudarPlano("tx_matricula", Math.min(100, v) / 100)} disabled={travado} />
          <Campo rotulo="Ja investido" prefixo="R$" valor={plano.investimento} onChange={(v) => mudarPlano("investimento", v)} disabled={travado} />
        </div>
        <p className="mt-3 text-xs text-white/50">
          Meta da campanha: <b className="text-white/85">{n(metas.leads)}</b> leads → <b className="text-white/85">{n(metas.agendadas)}</b> visitas agendadas →{" "}
          <b className="text-white/85">{n(metas.comparecidas)}</b> comparecidas → <b className="text-white/85">{n(metas.matriculas)}</b> matriculas
          {metas.cac > 0 && <> · CAC meta {BRL.format(metas.cac)}</>}. “Lead → visita” = quem responde × quem agenda (na planilha: 40% × 30% = 12%).
        </p>
      </section>

      {/* Dias lancados */}
      <section className="panel overflow-hidden">
        <table className="table-stack w-full text-sm tabular-nums">
          <thead className="text-[10px] uppercase tracking-wider text-white/40">
            <tr className="text-right">
              <th className="px-4 py-2 text-left">Dia</th>
              {ETAPAS.map((e) => (
                <th key={e.k} className="px-3 py-2">{e.rotulo}</th>
              ))}
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {[...dias].reverse().map((d) => {
              const estranho = d.comparecidas > d.agendadas && d.comparecidas - d.agendadas >= 5;
              return (
                <tr key={d.data} className={`border-t border-[var(--hair)] text-right ${d.data === form.data ? "bg-accent/5" : ""}`}>
                  <td data-label="Dia" className="px-4 py-1.5 text-left font-medium">
                    {rotuloDia(d.data)}/{d.data.slice(2, 4)}
                    {estranho && <span className="ml-2 text-[11px]" style={{ color: COLOR.warning }}>comparecidas &gt; agendadas</span>}
                  </td>
                  {ETAPAS.map((e) => (
                    <td key={e.k} data-label={e.rotulo} className="px-3 py-1.5">{d[e.k]}</td>
                  ))}
                  <td data-label="" className="px-4 py-1 whitespace-nowrap">
                    <button className="btn-ghost h-8 w-8 !p-0" title="Editar" aria-label={`Editar ${rotuloDia(d.data)}`} onClick={() => escolherData(d.data)} disabled={travado}>
                      <Pencil className="h-3.5 w-3.5" />
                    </button>{" "}
                    <button className="btn-ghost h-8 w-8 !p-0" title="Apagar" aria-label={`Apagar ${rotuloDia(d.data)}`} onClick={() => void excluirDia(d.data)} disabled={travado || ocupado === d.data}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
            <tr className="border-t border-border bg-panel2/60 text-right font-bold">
              <td data-label="Total" className="px-4 py-2 text-left">Total ({resumo.diasLancados} dias)</td>
              {ETAPAS.map((e) => (
                <td key={e.k} data-label={e.rotulo} className="px-3 py-2">{n(resumo.totais[e.k])}</td>
              ))}
              <td data-label="" />
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Campo({
  rotulo,
  prefixo,
  sufixo,
  valor,
  onChange,
  disabled,
}: {
  rotulo: string;
  prefixo?: string;
  sufixo?: string;
  valor: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <span className="label">{rotulo}</span>
      <div className="flex items-center gap-1.5">
        {prefixo && <span className="text-xs text-white/45">{prefixo}</span>}
        <NumberField className="input h-9" min={0} step="any" value={valor} onChange={(v) => onChange(Math.max(0, v || 0))} disabled={disabled} aria-label={rotulo} />
        {sufixo && <span className="text-xs text-white/45">{sufixo}</span>}
      </div>
    </label>
  );
}
