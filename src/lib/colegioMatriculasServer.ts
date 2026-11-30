// Leitura das matriculas do Colegio (SERVIDOR). Calculo em lib/colegioMatriculas.ts.
import { supabaseAdmin } from "./supabase";
import { ANO_LETIVO, gradeVazia, normalizarLinha, type GradeColegio } from "./colegioMatriculas";
import { PARAMETROS_PADRAO, normalizarParametros, type ParametrosTurmas } from "./colegioTurmas";
import { normalizarDia, normalizarPlano, type DiaFunil, type PlanoFunil } from "./colegioFunil";

export type CargaColegio = { grade: GradeColegio; atualizadoEm: string | null; semTabela: boolean };

/** Nunca lanca: sem a tabela (SQL ainda nao rodado) devolve vazio + `semTabela`. */
export async function carregarMatriculas(ano: number = ANO_LETIVO): Promise<CargaColegio> {
  const grade = gradeVazia();
  const { data, error } = await supabaseAdmin
    .from("colegio_matriculas")
    .select("serie, alunos_hoje, rematriculas, desistencias, novas, updated_at")
    .eq("ano", ano);
  if (error) {
    console.warn("carregarMatriculas falhou (tabela colegio_matriculas existe?):", error.message);
    return { grade, atualizadoEm: null, semTabela: true };
  }
  let atualizadoEm: string | null = null;
  for (const r of (data as any[]) || []) {
    if (!grade[r.serie]) continue;
    grade[r.serie] = normalizarLinha(r.serie, r);
    if (r.updated_at && (!atualizadoEm || r.updated_at > atualizadoEm)) atualizadoEm = r.updated_at;
  }
  return { grade, atualizadoEm, semTabela: false };
}

// ---- Parametros das turmas e funil (supabase/colegio-turmas-funil.sql) ----

export type CargaParametros = { parametros: ParametrosTurmas; semTabela: boolean };

/** Nunca lanca: sem tabela/registro usa os valores da planilha (PARAMETROS_PADRAO). */
export async function carregarParametros(ano: number = ANO_LETIVO): Promise<CargaParametros> {
  const { data, error } = await supabaseAdmin
    .from("colegio_parametros")
    .select("teto, permanencia, atencao, alerta")
    .eq("ano", ano)
    .maybeSingle();
  if (error) {
    console.warn("carregarParametros falhou (tabela colegio_parametros existe?):", error.message);
    return { parametros: { ...PARAMETROS_PADRAO }, semTabela: true };
  }
  return { parametros: normalizarParametros(data as any), semTabela: false };
}

export type CargaFunil = { dias: DiaFunil[]; plano: PlanoFunil; semTabela: boolean };

/** Nunca lanca: sem as tabelas devolve vazio + `semTabela`. */
export async function carregarFunil(ano: number = ANO_LETIVO): Promise<CargaFunil> {
  const [d, p] = await Promise.all([
    supabaseAdmin
      .from("colegio_funil")
      .select("data, leads, agendadas, comparecidas, matriculas")
      .eq("ano", ano)
      .order("data")
      .limit(1000), // um registro por dia: uma campanha nunca chega perto disso
    supabaseAdmin
      .from("colegio_funil_plano")
      .select("budget, cpl, tx_visita, tx_comparecimento, tx_matricula, investimento")
      .eq("ano", ano)
      .maybeSingle(),
  ]);
  if (d.error || p.error) {
    console.warn("carregarFunil falhou (tabelas colegio_funil* existem?):", (d.error || p.error)!.message);
    return { dias: [], plano: normalizarPlano(null), semTabela: true };
  }
  return {
    dias: ((d.data as any[]) || []).map((r) => normalizarDia(r)),
    plano: normalizarPlano(p.data as any),
    semTabela: false,
  };
}
