-- Simulador de entradas do Lab: exemplos marcados pelo utilizador num gráfico histórico com o futuro escondido.
-- Servem para extrair a regra de entrada (o que os exemplos têm em comum) e testá-la depois em todo o histórico.
create table if not exists cs_examples (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  symbol text not null,
  tf text not null,                      -- tempo gráfico em que a entrada foi marcada (intervalo Bybit: 3, 5, 15, 60, 240, D)
  tfs_seen text[] not null default '{}', -- tempos gráficos vistos antes de decidir
  t_dec timestamptz not null,            -- fecho da última vela visível no momento da decisão
  ref_px numeric not null,               -- último fecho visível
  side text not null check (side in ('long', 'short')),
  order_type text not null check (order_type in ('mercado', 'limite')),
  entry numeric,                         -- preço limite (na entrada a mercado fica o preço real de execução)
  stop numeric not null,
  tps jsonb not null,                    -- [{ px, frac }]
  be boolean not null default false,     -- stop para a entrada depois do 1.º alvo
  lev numeric,
  tags text[] not null default '{}',
  notes text,
  blind boolean not null default true,   -- data e moeda escondidas enquanto decidia
  outcome jsonb                          -- { status, R, gross, mfeR, maeR, fill, fillT, exitT, bars, ambig, legs, riskPct }
);
create index if not exists cs_examples_created on cs_examples (created_at desc);
alter table cs_examples enable row level security;
