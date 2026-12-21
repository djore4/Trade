-- Laboratório intradiário ao vivo (cs-micro): microestrutura minuto a minuto das 20 moedas da lista fixa e etiqueta
-- automática do que teria acontecido a um long e a um short (+1% antes de −0,5% em 60 min). Sem ordens.
-- Definição em supabase/functions/_shared/micro.ts e docs/laboratorio-intradiario.md.

create table if not exists cs_micro_min (
  symbol text not null,
  t timestamptz not null,                 -- início do minuto; o livro é fotografado logo a seguir a t
  version text not null default 'micro-2026.12.21-v1',
  book_ts timestamptz,                    -- hora do livro segundo a Bybit
  err text,
  -- livro de ordens (500 níveis)
  bid double precision, ask double precision, mid double precision,
  spread_bps real, micro_bps real, imb_l1 real, cover_bps real,
  dep_b5 real, dep_a5 real, dep_b10 real, dep_a10 real, dep_b25 real, dep_a25 real,   -- USD dentro da banda (pb do mid)
  imb5 real, imb10 real, imb25 real,
  -- negociações do minuto anterior [t − 60 s, t)
  n_tr integer, buy_usd real, sell_usd real, vwap double precision, hi double precision, lo double precision,
  max_tr_usd real, tr_cov real,           -- tr_cov < 1: a API cortou nas 1000 e falta o início do minuto
  -- ticker
  mark double precision, idx double precision, funding real, oi_usd real,
  -- etiqueta (preenchida ≥ 61 min depois): tp | sl | amb | time | na
  l_out text, l_mins smallint, l_ret real, l_mfe real, l_mae real,
  s_out text, s_mins smallint, s_ret real, s_mfe real, s_mae real,
  primary key (symbol, t)
);
create index if not exists cs_micro_min_t on cs_micro_min (t);
create index if not exists cs_micro_min_unlabeled on cs_micro_min (t) where l_out is null;
alter table cs_micro_min enable row level security;

-- Resumo para o painel: saúde da recolha nas últimas 24 h e taxas de base das etiquetas (entrada ao acaso) face ao
-- ponto de equilíbrio. Só leitura.
create or replace function cs_micro_summary() returns jsonb language sql stable security definer set search_path = public as $$
with cfg as (select 1.0::float8 as tp, 0.5::float8 as sl, 0.17::float8 as cost),
d24 as (select * from cs_micro_min where t > now() - interval '24 hours'),
lab as (
  select symbol, 1 as dir, l_out as out, l_ret as ret from cs_micro_min where l_out is not null and l_out <> 'na'
  union all
  select symbol, -1, s_out, s_ret from cs_micro_min where s_out is not null and s_out <> 'na'
),
agg as (
  select dir, count(*) n, count(*) filter (where out = 'tp') tp, count(*) filter (where out = 'sl') sl,
         count(*) filter (where out = 'amb') amb, count(*) filter (where out = 'time') tm, avg(ret) ret
  from lab group by dir
),
bysym as (
  select symbol, dir, count(*) n, count(*) filter (where out = 'tp')::float8 / nullif(count(*), 0) win, avg(ret) ret
  from lab group by symbol, dir
)
select jsonb_build_object(
  'start', (select min(t) from cs_micro_min),
  'last', (select max(t) from cs_micro_min),
  'symbols', (select count(distinct symbol) from d24),
  'rows24', (select count(*) from d24),
  'minutes24', (select count(distinct t) from d24),
  'ok24', (select count(*) from d24 where mid is not null),
  'cov_full24', (select avg((tr_cov >= 1)::int)::float8 from d24 where tr_cov is not null),
  'thin', (select coalesce(jsonb_agg(jsonb_build_object('symbol', symbol, 'cov_full', c) order by c), '[]'::jsonb)
           from (select symbol, avg((tr_cov >= 1)::int)::float8 c from d24 where tr_cov is not null group by symbol) x where c < 0.95),
  'spread_med24', (select percentile_cont(0.5) within group (order by spread_bps) from d24),
  'break_even', (select (sl + cost) / (tp + sl) from cfg),
  'cost', (select cost from cfg),
  'labels', (select coalesce(jsonb_agg(jsonb_build_object('dir', dir, 'n', n, 'tp', tp, 'sl', sl, 'amb', amb, 'time', tm,
               'win', tp::float8 / nullif(n, 0), 'ret', ret, 'net', ret - (select cost from cfg)) order by dir desc), '[]'::jsonb) from agg),
  'by_symbol', (select coalesce(jsonb_agg(jsonb_build_object('symbol', symbol, 'dir', dir, 'n', n, 'win', win, 'ret', ret) order by symbol, dir desc), '[]'::jsonb) from bysym),
  'pending', (select count(*) from cs_micro_min where l_out is null)
);
$$;
revoke all on function cs_micro_summary() from public, anon, authenticated;

-- Crons: recolha todos os minutos; etiqueta a cada 10 min.
select cron.unschedule(jobname) from cron.job where jobname in ('cs-micro-1m', 'cs-micro-label');
select cron.schedule('cs-micro-1m', '* * * * *', $$
  select net.http_post(url := 'https://yifxgiwmibjaornighvt.supabase.co/functions/v1/cs-micro',
    headers := jsonb_build_object('Content-Type','application/json','x-am-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name='am_secret'), '')),
    body := '{}'::jsonb, timeout_milliseconds := 55000)
$$);
select cron.schedule('cs-micro-label', '3-59/10 * * * *', $$
  select net.http_post(url := 'https://yifxgiwmibjaornighvt.supabase.co/functions/v1/cs-micro?job=label',
    headers := jsonb_build_object('Content-Type','application/json','x-am-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name='am_secret'), '')),
    body := '{}'::jsonb, timeout_milliseconds := 150000)
$$);

-- Registo da decisão de reabrir o intradiário com uma fonte de informação nova.
insert into cs_analyses (at, kind, status, title, question, result, decision, metrics) values
('2026-12-21 21:00+00', 'decisao', 'feita', 'Reabrir o intradiário: laboratório de microestrutura ao vivo',
 'Depois de a regra de paragem ter fechado a rota intradiária com dados de velas, vale a pena voltar a procurar edge intradiário?',
 'A rota fechada usava só velas, funding e OI com histórico. O livro de ordens e o fluxo de negociações nunca foram testados e não há histórico deles acessível. O utilizador reabriu a rota explicitamente, com a condição de não depender do passado.',
 'Recolher ao vivo, minuto a minuto, o livro de ordens, as negociações e o ticker das 20 moedas da lista fixa, e etiquetar cada minuto com o resultado de um long e de um short (+1% antes de −0,5% em 60 min). Sem ordens. As hipóteses são pré-registadas antes de olhar para os dados e avaliadas ao fim de 4 a 6 semanas: precisam de acertar pelo menos 44,7% (ponto de equilíbrio com 0,17% de custo) e bater claramente a taxa de base da entrada ao acaso.',
 jsonb_build_object('version', 'micro-2026.12.21-v1', 'label', jsonb_build_object('tp_pct', 1.0, 'sl_pct', 0.5, 'horizon_min', 60, 'cost_rt_pct', 0.17, 'break_even', 0.4467), 'symbols', 20));
