/**
 * Sub-aba "Turmas" do painel do Colegio: lotacao de cada turma do proximo ano
 * letivo, ATUAL (so o confirmado) x PREVISAO (permanencia). Substitui a aba
 * "Painel 2027" da planilha "Controle | Turmas e Vagas". Conta em lib/colegioTurmas.ts.
 *
 * Leitura de relance: cada turma e um cartao com a barra de lotacao ate o teto
 * (dourado = rematriculados, azul = novos, dourado apagado = previsao) e o selo
 * da situacao pela previsao. Numeros: verde = bom, amarelo = atencao/urgencia,
 * vermelho = risco; branco = neutro.
 */
import { ANO_LETIVO, type GradeColegio } from "@/lib/colegioMatriculas";
import {
  SITUACAO_ROTULO,
  projetarTurmas,
  type ParametrosTurmas,
  type Situacao,
  type TurmaProjetada,
} from "@/lib/colegioTurmas";
import { COLOR, BU_COLOR } from "@/lib/brand";
import { fmtInt } from "@/lib/calc";

const n = (v: number) => fmtInt.format(v);
const pct = (f: number) => `${Math.round(f * 100)}%`;

export const COR_SITUACAO: Record<Situacao, string> = {
  ok: COLOR.ok,
  atencao: COLOR.warning,
  risco: COLOR.danger,
  acima: COLOR.danger,
};

// Cores das barras (nao sao numeros): identidade/informativo.
const COR_REMAT = COLOR.gold;
const COR_NOVAS = COLOR.info;

export default function TurmasColegio({
  grade,
  parametros,
  atualizadoEm,
}: {
  grade: GradeColegio;
  parametros: ParametrosTurmas;
  atualizadoEm: string | null;
}) {
  const { turmas, totais: t, parametros: p } = projetarTurmas(grade, parametros);
  const AZUL = BU_COLOR.colegio_cppem;
  const quando = atualizadoEm
    ? new Date(atualizadoEm).toLocaleString("pt-BR", { timeZone: "America/Recife", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : null;

  if (t.alunosHoje + t.novas === 0) {
    return (
      <section className="panel p-6 text-sm text-white/60">
        Nada preenchido ainda. Informe os alunos por serie em <b className="text-white">Configuracoes → Colegio</b>.
      </section>
    );
  }

  const emRisco = t.porSituacao.risco + t.porSituacao.acima;
  const celulas: { rotulo: string; valor: string; cor?: string; linhas: [string, string][]; destaque?: boolean }[] = [
    {
      rotulo: `Alunos confirmados ${ANO_LETIVO}`,
      valor: n(t.confirmados),
      destaque: true,
      linhas: [
        ["Ocupacao", `${pct(t.ocupAtual)} de ${n(t.capacidade)}`],
        ["Vagas restantes", n(t.vagasAtual)],
      ],
    },
    {
      rotulo: `Previsao (${pct(p.permanencia)} continuam)`,
      valor: n(t.previstos),
      linhas: [
        ["Ocupacao", pct(t.ocupPrev)],
        ["Vagas restantes", n(t.vagasPrev)],
      ],
    },
    {
      rotulo: "Rematriculas",
      valor: n(t.rematriculas),
      linhas: [
        ["Dos que podem", t.elegiveis > 0 ? `${pct(t.rematriculas / t.elegiveis)} de ${n(t.elegiveis)}` : "—"],
        ["Desistiram", n(t.desistencias)],
      ],
    },
    {
      rotulo: "Ainda sem resposta",
      valor: n(t.semResposta),
      cor: t.semResposta > 0 ? COLOR.warning : COLOR.ok,
      linhas: [
        ["Precisam de contato", t.elegiveis > 0 ? pct(t.semResposta / t.elegiveis) : "—"],
        ["Concluintes (saem)", n(t.concluintes)],
      ],
    },
    {
      rotulo: "Turmas em risco",
      valor: n(emRisco),
      cor: emRisco > 0 ? COLOR.danger : COLOR.ok,
      linhas: [
        ["Em atencao", n(t.porSituacao.atencao)],
        ["Tranquilas", n(t.porSituacao.ok)],
      ],
    },
  ];

  return (
    <div className="space-y-2">
      <section className="panel overflow-hidden">
        <div className="-ml-px -mt-px grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[1.35fr_1fr_1fr_1fr_1fr]">
          {celulas.map((c) => (
            <div
              key={c.rotulo}
              className="cell min-w-0 px-4 py-2.5"
              style={c.destaque ? { background: `linear-gradient(120deg, ${AZUL}3d, ${AZUL}12)`, boxShadow: `inset 4px 0 0 ${AZUL}` } : undefined}
            >
              <div className={`kpi-label truncate leading-tight ${c.destaque ? "!text-white" : ""}`}>{c.rotulo}</div>
              <div className="mt-1 flex items-center justify-between gap-3">
                <div
                  className={`font-display font-bold leading-none tabular-nums ${
                    c.destaque ? "text-[clamp(2rem,2.6vw,3rem)]" : "text-[clamp(1.4rem,1.8vw,1.8rem)]"
                  }`}
                  style={{ color: c.cor ?? COLOR.neutral }}
                >
                  {c.valor}
                </div>
                <dl className="min-w-0 space-y-0.5 text-[11.5px] leading-tight">
                  {c.linhas.map(([k, v]) => (
                    <div key={k} className="flex items-baseline justify-end gap-2">
                      <dt className={`truncate ${c.destaque ? "text-white/70" : "text-white/45"}`}>{k}</dt>
                      <dd className="shrink-0 font-semibold tabular-nums text-white/90">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="panel p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="eyebrow-label">Situacao por turma — {ANO_LETIVO}</div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/55">
            <Legenda cor={COR_REMAT}>Rematriculados</Legenda>
            <Legenda cor={COR_NOVAS}>Novos</Legenda>
            <Legenda cor={COR_REMAT} apagado>Previsao</Legenda>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-px bg-white/60" /> Risco ({pct(p.alerta)})
            </span>
            <span className="text-white/40">Teto {n(p.teto)} por turma</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          {turmas.map((tu) => (
            <CartaoTurma key={tu.id} t={tu} p={p} />
          ))}
        </div>
        <p className="mt-2 text-[11px] leading-snug text-white/40">
          Previsao: {pct(p.permanencia)} de quem esta hoje na serie anterior continua (nunca menos que os ja confirmados).
          Selo pela previsao: OK abaixo de {pct(p.atencao)} · Atencao a partir de {pct(p.atencao)} · Risco a partir de {pct(p.alerta)} · Acima = passou do teto.
          {quando && <> Atualizado em {quando}.</>}
        </p>
      </section>
    </div>
  );
}

function Legenda({ cor, apagado, children }: { cor: string; apagado?: boolean; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: cor, opacity: apagado ? 0.35 : 1 }} />
      {children}
    </span>
  );
}

function CartaoTurma({ t, p }: { t: TurmaProjetada; p: ParametrosTurmas }) {
  const cor = COR_SITUACAO[t.sitPrev];
  const largura = (v: number) => `${Math.max(0, Math.min(100, (v / p.teto) * 100))}%`;
  const extra = Math.max(0, t.previstas - t.rematriculas);
  const acima = t.previstos > p.teto;
  return (
    <div
      className="flex min-w-0 flex-col rounded-md border bg-white/[0.025] p-2.5"
      style={{ borderColor: t.sitPrev === "ok" ? "var(--hair)" : `${cor}66` }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-display text-[15px] font-bold leading-tight text-white">{t.nome}</div>
          <div className="truncate text-[10.5px] text-white/40">
            {t.origemNome ? `vem do ${t.origemNome} (${t.vemDeHoje} hoje)` : "turma nova"}
          </div>
        </div>
        <span
          className="shrink-0 rounded-full px-1.5 py-0.5 font-ui text-[10px] font-bold uppercase tracking-wider"
          style={{ background: `${cor}22`, color: cor }}
          title="Situacao pela previsao"
        >
          {SITUACAO_ROTULO[t.sitPrev]}
        </span>
      </div>

      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <div className="font-display font-bold leading-none tabular-nums">
          <span className="text-[clamp(1.4rem,1.9vw,1.9rem)] text-white">{t.confirmados}</span>
          <span className="text-[13px] text-white/40">/{p.teto}</span>
        </div>
        <div className="text-right text-[11px] leading-tight text-white/50">
          prev. <b className="tabular-nums" style={{ color: cor }}>{t.previstos}</b>
          <div className="tabular-nums">{pct(t.ocupPrev)}</div>
        </div>
      </div>

      {/* Barra de lotacao ate o teto */}
      <div
        className="relative mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-white/[0.08]"
        style={acima ? { boxShadow: `0 0 0 1px ${COLOR.danger}` } : undefined}
        aria-label={`${t.confirmados} confirmados e ${t.previstos} previstos de ${p.teto}`}
      >
        <span style={{ width: largura(t.rematriculas), background: COR_REMAT }} />
        <span style={{ width: largura(t.novas), background: COR_NOVAS }} />
        <span
          style={{
            width: largura(extra),
            background: `repeating-linear-gradient(135deg, ${COR_REMAT}66 0 4px, ${COR_REMAT}33 4px 8px)`,
          }}
        />
        <span className="absolute inset-y-0 w-px bg-white/70" style={{ left: largura(p.alerta * p.teto) }} />
      </div>

      <dl className="mt-2 space-y-0.5 border-t border-[var(--hair)] pt-1.5 text-[11px] leading-snug">
        <Linha k="Rematric.">
          {t.origemNome ? (
            <>
              {t.rematriculas} de {t.vemDeHoje}
              {t.pctConfirmou !== null && <span className="text-white/45"> · {pct(t.pctConfirmou)}</span>}
            </>
          ) : (
            "—"
          )}
        </Linha>
        <Linha k="Novos">{t.novas}</Linha>
        {t.origemNome && (
          <Linha k="Sem resposta" cor={t.semResposta > 0 ? COLOR.warning : undefined}>
            {t.semResposta}
            {t.desistencias > 0 && <span className="text-white/45"> · {t.desistencias} desist.</span>}
          </Linha>
        )}
        <Linha k="Vagas" cor={t.vagasPrev < 0 ? COLOR.danger : undefined}>
          {t.vagasAtual} <span className="text-white/45">· prev. {t.vagasPrev}</span>
        </Linha>
      </dl>
    </div>
  );
}

function Linha({ k, cor, children }: { k: string; cor?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="shrink-0 text-white/45">{k}</dt>
      <dd className="min-w-0 truncate text-right font-semibold tabular-nums" style={{ color: cor ?? "rgba(255,255,255,.85)" }}>
        {children}
      </dd>
    </div>
  );
}
