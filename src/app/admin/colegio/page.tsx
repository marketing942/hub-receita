import ConfiguracoesSubnav from "@/components/ConfiguracoesSubnav";
import { ANO_LETIVO } from "@/lib/colegioMatriculas";
import ColegioConfigAbas from "./config-abas";

export const dynamic = "force-dynamic";

export default function ColegioPage() {
  return (
    <div className="space-y-4">
      <ConfiguracoesSubnav />
      <div>
        <h1 className="text-2xl font-bold">Colegio — {ANO_LETIVO}</h1>
        <p className="text-sm text-white/50">
          Matriculas por serie (sempre o total ate o momento), parametros das turmas e funil. Tudo aparece no painel do Colegio
          (abas Metas do mes · Turmas · Funil).
        </p>
      </div>
      <ColegioConfigAbas />
    </div>
  );
}
