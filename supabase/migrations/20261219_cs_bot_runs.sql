-- Uma linha por corrida do cs-bot: quantos pares foram analisados e quantos
-- falharam na Bybit (limite de pedidos, etc.). Sem isto, uma falha parecia
-- "sem sinal" e a taxa de sinais ficava subestimada sem ninguém saber.
create table if not exists public.cs_bot_runs (
  id                bigint generated always as identity primary key,
  ran_at            timestamptz not null default now(),
  engine_version    text,
  scanned           integer,
  core_scanned      integer,
  fetch_errors      integer,
  core_fetch_errors integer,
  lsr_errors        integer,
  error_samples     text[],
  candidates        integer,
  core_candidates   integer,
  logged            integer,
  enqueued          integer,
  slot_note         text,
  duration_ms       integer
);
create index if not exists cs_bot_runs_ran_at on public.cs_bot_runs (ran_at desc);
alter table public.cs_bot_runs enable row level security;
