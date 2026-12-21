-- Paper trading das carteiras semanais xsm-w e tsm-w (função cs-paper, pg_cron diário às 00:07 UTC).
-- Sem dinheiro e sem ordens: só marcações diárias com a mecânica do backtest.
create table if not exists cs_paper_marks (
  strategy text not null,
  t timestamptz not null,               -- marcação às 00:00 UTC
  gross numeric not null default 0,     -- variação de preço desde a marcação anterior (fração da equity)
  fund numeric not null default 0,      -- funding pago (positivo = custo)
  turnover numeric not null default 0,  -- nocional transacionado / equity no rebalanceamento deste dia
  cost numeric not null default 0,      -- turnover × 0,17% / 2
  net numeric not null default 0,       -- gross − fund − cost
  equity numeric not null default 1,    -- começa em 1, sem alavancagem (exposição bruta 1×)
  n_long int not null default 0,
  n_short int not null default 0,
  detail jsonb,
  created_at timestamptz not null default now(),
  primary key (strategy, t)
);
create table if not exists cs_paper_positions (
  strategy text not null,
  symbol text not null,
  weight numeric not null,              -- peso com sinal, relativo à equity
  px numeric not null,                  -- preço de referência da última marcação
  updated_at timestamptz not null default now(),
  primary key (strategy, symbol)
);
alter table cs_paper_marks enable row level security;
alter table cs_paper_positions enable row level security;

select cron.unschedule('cs-paper-daily') where exists (select 1 from cron.job where jobname = 'cs-paper-daily');
select cron.schedule('cs-paper-daily', '7 0 * * *', $$ select net.http_post(url := 'https://yifxgiwmibjaornighvt.supabase.co/functions/v1/cs-paper', headers := jsonb_build_object('Content-Type','application/json','x-am-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name='am_secret'), '')), body := '{}'::jsonb, timeout_milliseconds := 150000); $$);
