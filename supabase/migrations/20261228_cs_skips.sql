-- Simulador do Lab: gráficos que o utilizador viu e deixou sem trade (passou à frente, desistiu a meio da marcação ou com o
-- plano pronto). Sem isto só ficavam registadas as vezes em que entrou, e não se sabia se "não entrar" foi boa decisão.
-- Os trades abandonados a meio da gestão vão para cs_examples (extra.mode = 'abandonado'), com o resultado do plano.
create table if not exists cs_skips (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  symbol text not null,
  tf text not null,                       -- tempo gráfico à vista quando saiu
  tfs_seen text[] not null default '{}',
  t_load timestamptz not null,            -- momento em que o gráfico foi aberto (fecho da última vela visível)
  t_dec timestamptz not null,             -- momento em que saiu (depois de esperar velas, se esperou)
  ref_px numeric not null,                -- último fecho visível quando saiu
  stage text not null check (stage in ('ler', 'marcar', 'pronto')),
  plan jsonb,                             -- o que já estava marcado (lado, stop, alvos), se alguma coisa
  tags text[] not null default '{}',
  blind boolean not null default true,
  dwell_s integer,                        -- segundos que passou neste gráfico
  bars_waited integer not null default 0, -- velas que avançou antes de sair
  ai_id bigint,                           -- análise da IA pedida neste gráfico, se houve
  extra jsonb
);
create index if not exists cs_skips_created on cs_skips (created_at desc);
alter table cs_skips enable row level security;
