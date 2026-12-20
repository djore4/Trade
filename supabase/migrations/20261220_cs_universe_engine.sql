-- Asset Universe Engine (níveis 1 e 2): catálogo de contratos e snapshots de liquidez da Bybit.
-- O nível 3 (quem pertence ao universo de investigação) continua em cs_universe, com list_name = versão da regra.
-- A lista core-2026-12 fica como REFERÊNCIA (benchmark), não como universo exclusivo.
create table if not exists public.cs_instrument_catalog (
  symbol            text primary key,
  base_coin         text not null,
  quote_coin        text not null,
  contract_type     text not null,
  status            text not null,             -- estado na exchange (Trading, PreLaunch, Settling, Closed…)
  is_crypto         boolean not null,          -- falso para ouro tokenizado, ações, stablecoins
  launch_at         timestamptz,
  delivery_at       timestamptz,
  state             text not null check (state in ('descoberto','observacao','ativo','suspenso','retirado')),
  first_seen_at     timestamptz not null default now(),
  last_seen_at      timestamptz not null default now(),
  status_changed_at timestamptz,
  meta              jsonb not null default '{}'::jsonb,
  updated_at        timestamptz not null default now()
);
alter table public.cs_instrument_catalog enable row level security;

create table if not exists public.cs_universe_snapshots (
  snapshot_at   timestamptz not null,
  symbol        text not null,
  price         numeric,
  turnover_24h  numeric,       -- USDT negociados nas últimas 24 h (ticker)
  volume_24h    numeric,       -- em moeda base
  oi_value      numeric,       -- open interest em USDT (ticker)
  funding_rate  numeric,       -- funding PREVISTO do ticker (fração)
  bid           numeric,
  ask           numeric,
  spread_bps    numeric,
  depth_05_usd  numeric,       -- USDT no livro até ±0,5% do preço médio, lado mais fino (só os 60 mais negociados)
  depth_1_usd   numeric,       -- idem até ±1%
  method        text not null, -- versão do método de recolha
  primary key (snapshot_at, symbol)
);
create index if not exists cs_universe_snapshots_symbol_idx on public.cs_universe_snapshots (symbol, snapshot_at desc);
alter table public.cs_universe_snapshots enable row level security;

comment on table public.cs_instrument_catalog is 'Asset Universe Engine nível 1: todos os perpétuos USDT da Bybit e o seu estado (cs-universe, 6/6 h).';
comment on table public.cs_universe_snapshots is 'Asset Universe Engine nível 2: liquidez e custo de execução por contrato, 6/6 h. Nunca se sobrescreve.';

-- Recolha de 6 em 6 h (aplicado diretamente com cron.schedule a 20/12/2026; aqui para registo).
-- select cron.schedule('cs-universe-6h', '7 */6 * * *', $$ select net.http_post(url := 'https://yifxgiwmibjaornighvt.supabase.co/functions/v1/cs-universe',
--   headers := jsonb_build_object('Content-Type','application/json','x-am-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name='am_secret'), '')),
--   body := '{}'::jsonb, timeout_milliseconds := 120000); $$);

-- Resumo para o cs-dash (bandas de liquidez do último snapshot). Só service_role.
CREATE OR REPLACE FUNCTION public.cs_universe_summary()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
with last as (select max(snapshot_at) t from cs_universe_snapshots),
s as (
  select s.*, row_number() over (order by s.turnover_24h desc nulls last) rk
  from cs_universe_snapshots s join cs_instrument_catalog c using (symbol), last
  where s.snapshot_at = last.t and c.is_crypto and c.state in ('ativo','observacao')
),
b as (
  select case when rk <= 20 then 1 when rk <= 50 then 2 when rk <= 100 then 3 when rk <= 200 then 4 else 5 end ord, *
  from s
)
select jsonb_build_object(
  'snapshot_at', (select t from last),
  'snapshots', (select count(distinct snapshot_at) from cs_universe_snapshots),
  'states', (select coalesce(jsonb_object_agg(state, n), '{}'::jsonb) from (select state, count(*) n from cs_instrument_catalog where is_crypto group by state) x),
  'non_crypto', (select count(*) from cs_instrument_catalog where not is_crypto),
  'bands', (select coalesce(jsonb_agg(jsonb_build_object(
      'ord', ord, 'label', (array['1–20','21–50','51–100','101–200','201+'])[ord], 'n', n,
      'min_turnover', min_t, 'med_turnover', med_t, 'med_spread_bps', med_s, 'med_depth05', med_d) order by ord), '[]'::jsonb)
    from (select ord, count(*) n, min(turnover_24h) min_t,
            percentile_cont(0.5) within group (order by turnover_24h) med_t,
            percentile_cont(0.5) within group (order by spread_bps) med_s,
            percentile_cont(0.5) within group (order by depth_05_usd) med_d
          from b group by ord) z),
  'new_listings', (select coalesce(jsonb_agg(jsonb_build_object('symbol', symbol, 'launch_at', launch_at, 'state', state) order by launch_at desc), '[]'::jsonb)
    from cs_instrument_catalog where is_crypto and launch_at > now() - interval '30 days')
);
$function$;
revoke all on function public.cs_universe_summary() from public, anon, authenticated;
grant execute on function public.cs_universe_summary() to service_role;
