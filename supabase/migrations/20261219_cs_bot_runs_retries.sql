-- cs_bot_runs: quantas novas tentativas a Bybit exigiu e quantos pares a 2.ª passagem recuperou.
alter table public.cs_bot_runs add column if not exists retries int not null default 0;
alter table public.cs_bot_runs add column if not exists recovered int not null default 0;
