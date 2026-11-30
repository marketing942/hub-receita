/**
 * Funil de matriculas do Colegio — CALCULO PURO (cliente e servidor). Substitui as
 * abas "Preechimento funil" (um registro por dia) e o bloco FUNIL MARKETING da aba
 * "Budget Mkt" da planilha "Controle | Turmas e Vagas". Digitado em
 * Configuracoes -> Colegio -> Funil (tabelas colegio_funil e colegio_funil_plano).
 *
 * Etapas: leads -> visitas agendadas -> visitas comparecidas -> matriculas.
 * Plano: leads meta = budget / CPL; cada etapa seguinte = anterior × taxa meta.
 *
 * Diferenca proposital da planilha: la a conversao realizada "matricula/visita"
 * dividia pelas AGENDADAS, enquanto a meta (60%) era sobre as COMPARECIDAS. Aqui
 * as duas usam comparecidas, para comparar a mesma coisa.
 */

export type DiaFunil = { data: string; leads: number; agendadas: number; comparecidas: number; matriculas: number };

export type PlanoFunil = {
  /** R$ de midia planejado para a campanha. */
  budget: number;
  /** Custo por lead planejado (R$). */
  cpl: number;
  /** Meta lead -> visita agendada (fracao). */
  tx_visita: number;
  /** Meta agendada -> comparecida (fracao). */
  tx_comparecimento: number;
  /** Meta comparecida -> matricula (fracao). */
  tx_matricula: number;
  /** R$ ja investido (realizado). */
  investimento: number;
};

export const ETAPAS = [
  { k: "leads", rotulo: "Leads" },
  { k: "agendadas", rotulo: "Visitas agendadas" },
  { k: "comparecidas", rotulo: "Visitas comparecidas" },
  { k: "matriculas", rotulo: "Matriculas" },
] as const;
export type EtapaK = (typeof ETAPAS)[number]["k"];

export const planoVazio = (): PlanoFunil => ({ budget: 0, cpl: 0, tx_visita: 0, tx_comparecimento: 0, tx_matricula: 0, investimento: 0 });

const inteiro = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
const decimal = (v: unknown) => Math.max(0, Number(v) || 0);
const fracao = (v: unknown) => Math.min(1, decimal(v));

export function normalizarDia(d: Partial<DiaFunil>): DiaFunil {
  return {
    data: String(d.data ?? "").slice(0, 10),
    leads: inteiro(d.leads),
    agendadas: inteiro(d.agendadas),
    comparecidas: inteiro(d.comparecidas),
    matriculas: inteiro(d.matriculas),
  };
}

export function normalizarPlano(p: Partial<PlanoFunil> | null | undefined): PlanoFunil {
  return {
    budget: decimal(p?.budget),
    cpl: decimal(p?.cpl),
    tx_visita: fracao(p?.tx_visita),
    tx_comparecimento: fracao(p?.tx_comparecimento),
    tx_matricula: fracao(p?.tx_matricula),
    investimento: decimal(p?.investimento),
  };
}

export const dataValida = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));

export type MetasFunil = Record<EtapaK, number> & { cac: number };

/** Metas da campanha derivadas do plano (0 quando falta budget/CPL). */
export function metasDoPlano(p: PlanoFunil): MetasFunil {
  const leads = p.cpl > 0 ? p.budget / p.cpl : 0;
  const agendadas = leads * p.tx_visita;
  const comparecidas = agendadas * p.tx_comparecimento;
  const matriculas = comparecidas * p.tx_matricula;
  return { leads, agendadas, comparecidas, matriculas, cac: matriculas > 0 ? p.budget / matriculas : 0 };
}

const div = (a: number, b: number) => (b > 0 ? a / b : null);

export type ResumoMes = Record<EtapaK, number> & { mes: string; dias: number; conversao: number | null };

export type ResumoFunil = {
  totais: Record<EtapaK, number>;
  /** Conversao etapa a etapa (fracao; null sem base). */
  taxas: { visita: number | null; comparecimento: number | null; matricula: number | null; total: number | null };
  metas: MetasFunil;
  plano: PlanoFunil;
  cplReal: number | null;
  cacReal: number | null;
  porMes: ResumoMes[];
  /** Dias com mais comparecidas do que agendadas (visita sem agendar ou lancamento acumulado). */
  diasEstranhos: DiaFunil[];
  primeiroDia: string | null;
  ultimoDia: string | null;
  diasLancados: number;
};

export function resumirFunil(dias: DiaFunil[], planoBruto: Partial<PlanoFunil> | null | undefined): ResumoFunil {
  const plano = normalizarPlano(planoBruto);
  const ordenados = [...dias].map(normalizarDia).sort((a, b) => a.data.localeCompare(b.data));
  const totais = { leads: 0, agendadas: 0, comparecidas: 0, matriculas: 0 };
  const meses = new Map<string, ResumoMes>();
  for (const d of ordenados) {
    const mes = d.data.slice(0, 7);
    const m = meses.get(mes) ?? { mes, dias: 0, leads: 0, agendadas: 0, comparecidas: 0, matriculas: 0, conversao: null };
    m.dias++;
    for (const e of ETAPAS) {
      totais[e.k] += d[e.k];
      m[e.k] += d[e.k];
    }
    meses.set(mes, m);
  }
  const porMes = Array.from(meses.values()).map((m) => ({ ...m, conversao: div(m.matriculas, m.leads) }));
  return {
    totais,
    taxas: {
      visita: div(totais.agendadas, totais.leads),
      comparecimento: div(totais.comparecidas, totais.agendadas),
      matricula: div(totais.matriculas, totais.comparecidas),
      total: div(totais.matriculas, totais.leads),
    },
    metas: metasDoPlano(plano),
    plano,
    cplReal: plano.investimento > 0 ? div(plano.investimento, totais.leads) : null,
    cacReal: plano.investimento > 0 ? div(plano.investimento, totais.matriculas) : null,
    porMes,
    diasEstranhos: ordenados.filter((d) => d.comparecidas > d.agendadas && d.comparecidas - d.agendadas >= 5),
    primeiroDia: ordenados[0]?.data ?? null,
    ultimoDia: ordenados[ordenados.length - 1]?.data ?? null,
    diasLancados: ordenados.length,
  };
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2026-10" -> "out/26". */
export const rotuloMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1] ?? mes}/${mes.slice(2, 4)}`;
/** "2026-10-14" -> "14/10". */
export const rotuloDia = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;
