-- Lista fixa de ativos da hipótese principal da F2 (decidida a 19 dez 2026).
-- Regra: perps USDT da Bybit, só cripto, mediana do volume diário dos últimos
-- 30 dias (19 nov–18 dez) e pior dia ≥ 10 M$ → 17 ativos (origin='rule').
-- O utilizador acrescentou TRX, AVAX e APT à mão (origin='manual'), separáveis
-- na análise. Revisão a 19 mar 2027. Só estes contam para o gate de edge e,
-- mais tarde, para ordens reais; o resto do universo fica só em registo.
create table if not exists public.cs_universe (
  list_name   text        not null,
  symbol      text        not null,
  coin        text        not null,
  origin      text        not null check (origin in ('rule', 'manual')),
  med_turnover_30d numeric,
  min_turnover_30d numeric,
  valid_from  timestamptz not null,
  valid_to    timestamptz,
  review_at   date,
  primary key (list_name, symbol)
);
alter table public.cs_universe enable row level security;

insert into public.cs_universe (list_name, symbol, coin, origin, med_turnover_30d, min_turnover_30d, valid_from, review_at) values
  ('core-2026-12', 'BTCUSDT',      'BTC',      'rule',   5707.8e6, 2351.3e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'ETHUSDT',      'ETH',      'rule',   1943.5e6,  690.7e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'SOLUSDT',      'SOL',      'rule',    408.3e6,  208.6e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'ZECUSDT',      'ZEC',      'rule',    301.7e6,  120.9e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'XRPUSDT',      'XRP',      'rule',    233.7e6,  106.0e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'HYPEUSDT',     'HYPE',     'rule',    183.9e6,   58.5e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'NEARUSDT',     'NEAR',     'rule',    112.9e6,   54.1e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'DOGEUSDT',     'DOGE',     'rule',     66.5e6,   30.2e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', '1000PEPEUSDT', '1000PEPE', 'rule',     62.3e6,   36.5e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'ENAUSDT',      'ENA',      'rule',     53.2e6,   22.9e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'ADAUSDT',      'ADA',      'rule',     38.2e6,   20.5e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'SUIUSDT',      'SUI',      'rule',     35.8e6,   13.8e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'AAVEUSDT',     'AAVE',     'rule',     29.5e6,   11.3e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'LINKUSDT',     'LINK',     'rule',     27.0e6,   13.1e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'WLDUSDT',      'WLD',      'rule',     26.4e6,   12.3e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'BNBUSDT',      'BNB',      'rule',     24.1e6,   11.0e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'XMRUSDT',      'XMR',      'rule',     21.3e6,   10.6e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'AVAXUSDT',     'AVAX',     'manual',   16.7e6,    9.9e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'APTUSDT',      'APT',      'manual',    7.3e6,    4.6e6, '2026-12-19T14:00:00Z', '2027-03-19'),
  ('core-2026-12', 'TRXUSDT',      'TRX',      'manual',    6.9e6,    4.6e6, '2026-12-19T14:00:00Z', '2027-03-19')
on conflict (list_name, symbol) do nothing;

-- Marca, em cada sinal, a lista a que o ativo pertencia (null = universo largo).
alter table public.cs_suggestions add column if not exists universe text;
