-- Colegio: parametros das turmas (lotacao 2027) e funil de matriculas. Idempotente.
-- Substitui as abas "Projecao 2027" (parametros) e "Preechimento funil" / "Budget Mkt"
-- (funil) da planilha "Controle | Turmas e Vagas - CP 27". Rode uma vez no SQL Editor.
-- A carga inicial (valores da planilha em 30/11/2026) NAO sobrescreve o que ja foi editado no Hub.

-- 1) Parametros das turmas (um registro por ano letivo)
create table if not exists public.colegio_parametros (
  ano          integer primary key,                       -- ano letivo (ex.: 2027)
  teto         integer not null default 35 check (teto > 0),            -- alunos por turma
  permanencia  numeric not null default 0.8 check (permanencia between 0 and 1), -- % que continua (previsao)
  atencao      numeric not null default 0.7 check (atencao between 0 and 1.5),   -- "Atencao" a partir de
  alerta       numeric not null default 0.8 check (alerta between 0 and 1.5),    -- "Risco" a partir de
  updated_at   timestamptz not null default now()
);
alter table public.colegio_parametros enable row level security;

insert into public.colegio_parametros (ano, teto, permanencia, atencao, alerta)
values (2027, 35, 0.8, 0.7, 0.8)
on conflict (ano) do nothing;

-- 2) Funil: um registro por dia (leads -> visitas agendadas -> comparecidas -> matriculas)
create table if not exists public.colegio_funil (
  ano          integer not null,
  data         date not null,
  leads        integer not null default 0 check (leads >= 0),
  agendadas    integer not null default 0 check (agendadas >= 0),
  comparecidas integer not null default 0 check (comparecidas >= 0),
  matriculas   integer not null default 0 check (matriculas >= 0),
  updated_at   timestamptz not null default now(),
  primary key (ano, data)
);
alter table public.colegio_funil enable row level security;

-- 3) Plano do funil (metas da campanha)
create table if not exists public.colegio_funil_plano (
  ano               integer primary key,
  budget            numeric not null default 0 check (budget >= 0),        -- R$ de midia da campanha
  cpl               numeric not null default 0 check (cpl >= 0),           -- custo por lead planejado
  tx_visita         numeric not null default 0 check (tx_visita between 0 and 1),         -- lead -> visita agendada
  tx_comparecimento numeric not null default 0 check (tx_comparecimento between 0 and 1), -- agendada -> comparecida
  tx_matricula      numeric not null default 0 check (tx_matricula between 0 and 1),      -- comparecida -> matricula
  investimento      numeric not null default 0 check (investimento >= 0),  -- R$ ja investido (realizado)
  updated_at        timestamptz not null default now()
);
alter table public.colegio_funil_plano enable row level security;

-- Plano da planilha (aba Budget Mkt): budget digital R$ 90.000, CPL R$ 15,
-- 40% respondem x 30% agendam = 12% lead -> visita, 50% comparecem, 60% matriculam.
insert into public.colegio_funil_plano (ano, budget, cpl, tx_visita, tx_comparecimento, tx_matricula, investimento)
values (2027, 90000, 15, 0.12, 0.5, 0.6, 0)
on conflict (ano) do nothing;

-- Dias ja preenchidos na planilha (aba Preechimento funil)
insert into public.colegio_funil (ano, data, leads, agendadas, comparecidas, matriculas) values
  (2027, '2026-09-25', 11, 5, 1, 0),
  (2027, '2026-09-28',  3, 1, 0, 0),
  (2027, '2026-09-29', 14, 3, 2, 0),
  (2027, '2026-09-30',  0, 0, 1, 0),
  (2027, '2026-10-07',  3, 0, 0, 0),
  (2027, '2026-10-08', 49, 2, 0, 0),
  (2027, '2026-10-09',  9, 1, 1, 0),
  (2027, '2026-10-13', 27, 3, 1, 2),
  (2027, '2026-10-14', 27, 2, 30, 27),
  (2027, '2026-10-15',  5, 2, 1, 2),
  (2027, '2026-10-16',  8, 3, 0, 1),
  (2027, '2026-10-17', 16, 0, 0, 1),
  (2027, '2026-10-18', 28, 0, 0, 0),
  (2027, '2026-10-19', 16, 0, 1, 1),
  (2027, '2026-10-20', 15, 1, 1, 0),
  (2027, '2026-10-29',  0, 1, 1, 1),
  (2027, '2026-11-04',  8, 2, 0, 0),
  (2027, '2026-11-09', 30, 1, 0, 0),
  (2027, '2026-11-18', 24, 0, 0, 0),
  (2027, '2026-11-25', 30, 2, 1, 1)
on conflict (ano, data) do nothing;
