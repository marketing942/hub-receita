"use client";
/**
 * Sub-abas do slide do Colegio no Dashboard: Metas (o painel do mes, que ja existia)
 * · Turmas (lotacao do proximo ano letivo) · Funil (leads -> matriculas).
 * Fora de "Metas" o carrossel segura a rotacao (evento `carrossel:segurar`, o mesmo
 * do detalhe do Direto no GAV): quem abriu uma sub-aba esta lendo, nao assistindo.
 */
import { useEffect, useState } from "react";
import { EVENTO_SEGURAR } from "@/components/gav/DetalheOrigem";

type Aba = "metas" | "turmas" | "funil";

export default function ColegioAbas({
  metas,
  turmas,
  funil,
  rotuloTurmas,
}: {
  metas: React.ReactNode;
  turmas: React.ReactNode;
  funil: React.ReactNode;
  rotuloTurmas: string;
}) {
  const [aba, setAba] = useState<Aba>("metas");

  useEffect(() => {
    window.dispatchEvent(new CustomEvent(EVENTO_SEGURAR, { detail: aba !== "metas" }));
  }, [aba]);
  // Ao sair do slide (ou da pagina), solta a rotacao.
  useEffect(() => () => void window.dispatchEvent(new CustomEvent(EVENTO_SEGURAR, { detail: false })), []);

  const abas: { k: Aba; rotulo: string }[] = [
    { k: "metas", rotulo: "Metas do mes" },
    { k: "turmas", rotulo: rotuloTurmas },
    { k: "funil", rotulo: "Funil" },
  ];

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="Paineis do Colegio" className="inline-flex rounded-xl border border-border bg-panel p-1">
          {abas.map((a) => (
            <button
              key={a.k}
              role="tab"
              aria-selected={aba === a.k}
              onClick={() => setAba(a.k)}
              className={`rounded-lg px-3 py-1 font-ui text-[11px] font-bold uppercase tracking-[0.12em] whitespace-nowrap transition ${
                aba === a.k ? "bg-accent text-black" : "text-white/60 hover:text-white"
              }`}
            >
              {a.rotulo}
            </button>
          ))}
        </div>
        {aba !== "metas" && <span className="hidden sm:inline text-[11px] text-white/40">Rotacao pausada nesta aba</span>}
      </div>
      {aba === "metas" ? metas : aba === "turmas" ? turmas : funil}
    </div>
  );
}
