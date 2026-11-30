"use client";
/** Configuracoes -> Colegio: "Matriculas e turmas" (grade por serie + parametros) e "Funil". */
import { useState } from "react";
import ColegioClient from "./colegio-client";
import FunilClient from "./funil-client";

export default function ColegioConfigAbas() {
  const [aba, setAba] = useState<"matriculas" | "funil">("matriculas");
  const abas = [
    { k: "matriculas" as const, rotulo: "Matriculas e turmas" },
    { k: "funil" as const, rotulo: "Funil" },
  ];
  return (
    <div className="space-y-3">
      <div role="tablist" className="inline-flex rounded-xl border border-border bg-panel p-1">
        {abas.map((a) => (
          <button
            key={a.k}
            role="tab"
            aria-selected={aba === a.k}
            onClick={() => setAba(a.k)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${aba === a.k ? "bg-accent text-black" : "text-white/60 hover:text-white"}`}
          >
            {a.rotulo}
          </button>
        ))}
      </div>
      {aba === "matriculas" ? <ColegioClient /> : <FunilClient />}
    </div>
  );
}
