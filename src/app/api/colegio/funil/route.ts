import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { todayISORecife } from "@/lib/calc";
import { ANO_LETIVO } from "@/lib/colegioMatriculas";
import { dataValida, normalizarDia, normalizarPlano } from "@/lib/colegioFunil";
import { carregarFunil } from "@/lib/colegioMatriculasServer";

export const dynamic = "force-dynamic";

const SEM_TABELA = "Falta criar as tabelas do funil: rode supabase/colegio-turmas-funil.sql no SQL Editor do Supabase.";

// 42P01 = tabela nao existe (Postgres); PGRST205 = PostgREST nao achou a tabela.
const semTabela = (e: { code?: string }) => e.code === "42P01" || e.code === "PGRST205";

async function soAdmin() {
  const s = await getSession();
  return s?.role === "admin";
}

export async function GET() {
  if (!(await soAdmin())) return NextResponse.json({ error: "Nao autorizado." }, { status: 401 });
  return NextResponse.json(await carregarFunil(), { headers: { "cache-control": "no-store" } });
}

// PUT { dia: { data, leads, agendadas, comparecidas, matriculas } }  -> grava/substitui o dia
// PUT { plano: { budget, cpl, tx_visita, tx_comparecimento, tx_matricula, investimento } }
export async function PUT(req: Request) {
  if (!(await soAdmin())) return NextResponse.json({ error: "Nao autorizado." }, { status: 401 });
  const body = await req.json().catch(() => null);
  const agora = new Date().toISOString();

  if (body?.dia) {
    const dia = normalizarDia(body.dia);
    if (!dataValida(dia.data)) return NextResponse.json({ error: "Data invalida." }, { status: 400 });
    if (dia.data > todayISORecife()) return NextResponse.json({ error: "Nao da para lancar um dia que ainda nao chegou." }, { status: 400 });
    const { error } = await supabaseAdmin
      .from("colegio_funil")
      .upsert({ ano: ANO_LETIVO, ...dia, updated_at: agora }, { onConflict: "ano,data" });
    if (error) return NextResponse.json({ error: semTabela(error) ? SEM_TABELA : error.message }, { status: 500 });
    return NextResponse.json({ ok: true, dia });
  }

  if (body?.plano) {
    const plano = normalizarPlano(body.plano);
    const { error } = await supabaseAdmin
      .from("colegio_funil_plano")
      .upsert({ ano: ANO_LETIVO, ...plano, updated_at: agora }, { onConflict: "ano" });
    if (error) return NextResponse.json({ error: semTabela(error) ? SEM_TABELA : error.message }, { status: 500 });
    return NextResponse.json({ ok: true, plano });
  }

  return NextResponse.json({ error: "Dados incompletos." }, { status: 400 });
}

// DELETE ?data=YYYY-MM-DD -> apaga o dia
export async function DELETE(req: Request) {
  if (!(await soAdmin())) return NextResponse.json({ error: "Nao autorizado." }, { status: 401 });
  const data = new URL(req.url).searchParams.get("data") ?? "";
  if (!dataValida(data)) return NextResponse.json({ error: "Data invalida." }, { status: 400 });
  const { error } = await supabaseAdmin.from("colegio_funil").delete().eq("ano", ANO_LETIVO).eq("data", data);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
