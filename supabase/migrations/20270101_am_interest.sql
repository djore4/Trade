-- Relatório de interesse e novos entrantes em cripto (am-interest). Só acrescenta objetos am_interest*; só service role.
create table if not exists public.am_interest (
  metric text not null,        -- wb, wt, btc, stable, wal_*, x*, c*, y*, f_<conta>, rank_*, app_*
  day date not null,
  value double precision not null,
  updated_at timestamptz not null default now(),
  primary key (metric, day)
);
create table if not exists public.am_interest_reports (
  day date primary key,
  state text not null,
  score numeric,
  report jsonb not null,       -- relatório completo (interest.js); nas semanas carregadas do histórico, só o resumo
  created_at timestamptz not null default now()
);
alter table public.am_interest enable row level security;
alter table public.am_interest_reports enable row level security;
revoke all on public.am_interest, public.am_interest_reports from anon, authenticated;
comment on table public.am_interest is 'Asset Manager: séries diárias de interesse por cripto. Fontes públicas via cron; X, YouTube e seguidores via tarefa semanal (LunarCrush).';
comment on table public.am_interest_reports is 'Asset Manager: relatório diário de interesse e novos entrantes. Descreve, não prevê.';

-- Todas as séries num só pedido (evita o limite de 1000 linhas do PostgREST)
create or replace function public.am_interest_series(p_from date)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(metric, pts), '{}'::jsonb) from (
    select metric, jsonb_agg(jsonb_build_array(day, value) order by day) pts
    from public.am_interest where day >= p_from group by metric) s
$$;
-- Carga compacta: valores de p_step em p_step dias a partir de p_from; null = sem dado. Usada pela tarefa semanal.
create or replace function public.am_interest_put(p_metric text, p_from date, p_vals double precision[], p_step int default 1)
returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  if p_metric !~ '^(xp|xa|xi|cp|ci|yi|yc|yq|cq|f_(coinbase|binance|saylor|bitcoinmagazine|ethereum|cointelegraph))$' then raise exception 'métrica desconhecida: %', p_metric; end if;
  insert into public.am_interest (metric, day, value)
  select p_metric, p_from + ((i - 1) * p_step)::int, v from unnest(p_vals) with ordinality u(v, i)
  where v is not null and v > 0 and p_from + ((i - 1) * p_step)::int < current_date
  on conflict (metric, day) do update set value = excluded.value, updated_at = now();
  get diagnostics n = row_count; return n;
end $$;
revoke execute on function public.am_interest_series(date) from public, anon, authenticated;
revoke execute on function public.am_interest_put(text, date, double precision[], int) from public, anon, authenticated;
grant execute on function public.am_interest_series(date) to service_role;
grant execute on function public.am_interest_put(text, date, double precision[], int) to service_role;

-- Recolha diária às 08:50 UTC (as leituras da Wikipedia de ontem já estão publicadas)
select cron.schedule('am-interest-daily', '50 8 * * *', $$ select net.http_post(url := 'https://yifxgiwmibjaornighvt.supabase.co/functions/v1/am-interest', headers := jsonb_build_object('Content-Type','application/json','x-am-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name='am_secret'), '')), body := '{"collect":true}'::jsonb, timeout_milliseconds := 150000); $$);
