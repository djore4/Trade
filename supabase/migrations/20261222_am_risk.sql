-- Gestor de risco e disciplina (função am-risk, pg_cron a cada 5 min). Só leitura na Bybit.
create table if not exists am_risk_checks (
  id bigserial primary key,
  at timestamptz not null default now(),
  status text not null,            -- ok | aviso | bloqueio | erro
  equity numeric,
  lev numeric,
  open jsonb,
  day jsonb,
  week jsonb,
  streak int,
  violations jsonb,
  rules jsonb,
  pushed int,
  error text
);
create index if not exists am_risk_checks_at on am_risk_checks (at desc);
alter table am_risk_checks enable row level security;

-- Regras do utilizador (22/12/2026): margem de 1000, risco de 20 por trade (1 R); valores em USDT, a moeda da conta.
insert into am_settings (key, value, updated_at) values ('risk_rules', jsonb_build_object(
  'capital', 1000, 'risk_usd', 20, 'max_daily_loss_r', 3, 'max_weekly_loss_r', 6, 'max_trades_day', 6, 'max_open', 2,
  'max_lev', 25, 'cooldown_losses', 2, 'cooldown_min', 60, 'min_stop_pct', 0.15, 'tz', 'Europe/Lisbon'), now())
on conflict (key) do nothing;

select cron.unschedule('am-risk-5m') where exists (select 1 from cron.job where jobname = 'am-risk-5m');
select cron.schedule('am-risk-5m', '*/5 * * * *', $$ select net.http_post(url := 'https://yifxgiwmibjaornighvt.supabase.co/functions/v1/am-risk', headers := jsonb_build_object('Content-Type','application/json','x-am-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name='am_secret'), '')), body := '{}'::jsonb, timeout_milliseconds := 60000); $$);
