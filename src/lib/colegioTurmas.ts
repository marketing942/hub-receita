/**
 * Lotacao das turmas do Colegio no proximo ano letivo — CALCULO PURO (cliente e
 * servidor). Reproduz as abas "Projecao 2027" e "Painel 2027" da planilha
 * "Controle | Turmas e Vagas", lendo o que o time digita em Configuracoes -> Colegio
 * (tabela colegio_matriculas) + os parametros (colegio_parametros).
 *
 * Como a grade e lida (mesma regra da planilha):
 *  - alunos hoje / rematriculas / desistencias estao na serie de HOJE (2026);
 *  - novas matriculas estao na serie de DESTINO (2027);
 *  - a turma de 2027 da serie N recebe quem esta hoje na serie N-1 (1o EF = turma nova);
 *  - o 3o EM de hoje sao os concluintes (saem).
 *
 * Por turma de 2027:
 *  confirmados = rematriculas confirmadas (da serie anterior) + novas
 *  previstas   = min(vem − desistencias, max(round(vem × permanencia), rematriculas))
 *  previstos   = previstas + novas
 *  vagas       = teto − ocupados   (negativo = passou do teto)
 *  situacao    = ACIMA se ocupados > teto; RISCO se ocupacao ≥ alerta;
 *                ATENCAO se ≥ atencao; senao OK.
 */
import { SERIES, normalizarLinha, semRespostaDaLinha, type GradeColegio } from "./colegioMatriculas";

export type ParametrosTurmas = {
  /** Alunos por turma. */
  teto: number;
  /** Fracao (0–1) de quem esta hoje na serie que deve continuar (previsao). */
  permanencia: number;
  /** "Atencao" a partir desta ocupacao (fracao do teto). */
  atencao: number;
  /** "Risco" a partir desta ocupacao (fracao do teto). */
  alerta: number;
};

/** Os valores em uso na planilha em 30/11/2026. */
export const PARAMETROS_PADRAO: ParametrosTurmas = { teto: 35, permanencia: 0.8, atencao: 0.7, alerta: 0.8 };

const num = (v: unknown, padrao: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : padrao;
};

export function normalizarParametros(p: Partial<ParametrosTurmas> | null | undefined): ParametrosTurmas {
  const d = PARAMETROS_PADRAO;
  return {
    teto: Math.max(1, Math.round(num(p?.teto, d.teto))),
    permanencia: Math.min(1, Math.max(0, num(p?.permanencia, d.permanencia))),
    atencao: Math.min(1.5, Math.max(0, num(p?.atencao, d.atencao))),
    alerta: Math.min(1.5, Math.max(0, num(p?.alerta, d.alerta))),
  };
}

/** `null` = ok. */
export function erroDosParametros(p: ParametrosTurmas): string | null {
  if (p.atencao > p.alerta) return "O nivel de Atencao precisa ser menor ou igual ao de Risco.";
  return null;
}

export type Situacao = "ok" | "atencao" | "risco" | "acima";

export const SITUACAO_ROTULO: Record<Situacao, string> = {
  ok: "OK",
  atencao: "Atencao",
  risco: "Risco",
  acima: "Acima do teto",
};

export function situacaoDa(ocupados: number, p: ParametrosTurmas): Situacao {
  if (ocupados > p.teto) return "acima";
  const oc = ocupados / p.teto;
  if (oc >= p.alerta) return "risco";
  if (oc >= p.atencao) return "atencao";
  return "ok";
}

/** Nome curto da serie (como na planilha): "7º EF", "1º EM". */
export const NOME_CURTO: Record<string, string> = {
  ef1: "1º EF", ef2: "2º EF", ef3: "3º EF", ef4: "4º EF", ef5: "5º EF", ef6: "6º EF",
  ef7: "7º EF", ef8: "8º EF", ef9: "9º EF", em1: "1º EM", em2: "2º EM", em3: "3º EM",
};

export type TurmaProjetada = {
  /** Serie de 2027. */
  id: string;
  nome: string;
  /** Serie de hoje que alimenta esta turma (null = turma nova, so entram alunos novos). */
  origemId: string | null;
  origemNome: string | null;
  /** Alunos hoje na serie de origem. */
  vemDeHoje: number;
  rematriculas: number;
  desistencias: number;
  semResposta: number;
  /** % da origem que ja confirmou (null sem alunos na origem). */
  pctConfirmou: number | null;
  /** Rematriculas previstas (permanencia), nunca menos que as confirmadas. */
  previstas: number;
  novas: number;
  confirmados: number;
  previstos: number;
  vagasAtual: number;
  vagasPrev: number;
  ocupAtual: number;
  ocupPrev: number;
  sitAtual: Situacao;
  sitPrev: Situacao;
};

export type ProjecaoTurmas = {
  parametros: ParametrosTurmas;
  turmas: TurmaProjetada[];
  totais: {
    capacidade: number;
    alunosHoje: number;
    concluintes: number;
    /** Quem pode rematricular = alunos hoje − concluintes. */
    elegiveis: number;
    rematriculas: number;
    desistencias: number;
    semResposta: number;
    novas: number;
    confirmados: number;
    previstas: number;
    previstos: number;
    vagasAtual: number;
    vagasPrev: number;
    ocupAtual: number;
    ocupPrev: number;
    /** Quantas turmas em cada situacao, pela PREVISAO (como a planilha conta "em risco"). */
    porSituacao: Record<Situacao, number>;
  };
};

export function projetarTurmas(grade: GradeColegio, params?: Partial<ParametrosTurmas> | null): ProjecaoTurmas {
  const p = normalizarParametros(params);
  const linhas = Object.fromEntries(SERIES.map((s) => [s.id, normalizarLinha(s.id, grade[s.id])]));

  const turmas: TurmaProjetada[] = SERIES.map((s, i) => {
    const origemId = i === 0 ? null : SERIES[i - 1].id;
    const o = origemId ? linhas[origemId] : null;
    const vem = o?.alunos_hoje ?? 0;
    const rem = o?.rematriculas ?? 0;
    const des = o?.desistencias ?? 0;
    const novas = linhas[s.id].novas;
    const previstas = o ? Math.min(Math.max(0, vem - des), Math.max(Math.round(vem * p.permanencia), rem)) : 0;
    const confirmados = rem + novas;
    const previstos = previstas + novas;
    return {
      id: s.id,
      nome: NOME_CURTO[s.id],
      origemId,
      origemNome: origemId ? NOME_CURTO[origemId] : null,
      vemDeHoje: vem,
      rematriculas: rem,
      desistencias: des,
      semResposta: origemId && o ? semRespostaDaLinha(origemId, o) : 0,
      pctConfirmou: vem > 0 ? rem / vem : null,
      previstas,
      novas,
      confirmados,
      previstos,
      vagasAtual: p.teto - confirmados,
      vagasPrev: p.teto - previstos,
      ocupAtual: confirmados / p.teto,
      ocupPrev: previstos / p.teto,
      sitAtual: situacaoDa(confirmados, p),
      sitPrev: situacaoDa(previstos, p),
    };
  });

  const soma = (k: keyof TurmaProjetada) => turmas.reduce((a, t) => a + (t[k] as number), 0);
  const alunosHoje = SERIES.reduce((a, s) => a + linhas[s.id].alunos_hoje, 0);
  const concluintes = linhas.em3.alunos_hoje;
  const capacidade = p.teto * turmas.length;
  const confirmados = soma("confirmados");
  const previstos = soma("previstos");
  const porSituacao: Record<Situacao, number> = { ok: 0, atencao: 0, risco: 0, acima: 0 };
  for (const t of turmas) porSituacao[t.sitPrev]++;

  return {
    parametros: p,
    turmas,
    totais: {
      capacidade,
      alunosHoje,
      concluintes,
      elegiveis: alunosHoje - concluintes,
      rematriculas: soma("rematriculas"),
      desistencias: soma("desistencias"),
      semResposta: soma("semResposta"),
      novas: soma("novas"),
      confirmados,
      previstas: soma("previstas"),
      previstos,
      vagasAtual: soma("vagasAtual"),
      vagasPrev: soma("vagasPrev"),
      ocupAtual: capacidade > 0 ? confirmados / capacidade : 0,
      ocupPrev: capacidade > 0 ? previstos / capacidade : 0,
      porSituacao,
    },
  };
}
