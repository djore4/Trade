-- ===========================================================================
-- CryptoScan bot — F0: sizing por risco + reserva atómica de ordens.
--
-- 1) cs_bot_state.risk_pct: % do capital arriscada por trade (o motor passa a
--    dimensionar por risco; a alavancagem fica só como teto).
-- 2) cs_bot_orders.claimed_at: quando a ordem foi reservada para colocação.
-- 3) cs_claim_order(order_id, open_positions): valida TODOS os limites e marca
--    a ordem 'placing' numa só transação, serializada por advisory lock.
--    Duas confirmações simultâneas já não passam ambas. Fail-closed: qualquer
--    dado em falta recusa. Só a service role a pode executar.
--
-- Aplicar via: supabase db push (ou apply_migration).
-- ===========================================================================

alter table public.cs_bot_state
  add column if not exists risk_pct numeric not null default 0.75;

do $$ begin
  alter table public.cs_bot_state
    add constraint cs_bot_state_risk_pct_range check (risk_pct > 0 and risk_pct <= 2);
exception when duplicate_object then null; end $$;

alter table public.cs_bot_orders
  add column if not exists claimed_at timestamptz;

create or replace function public.cs_claim_order(p_order_id bigint, p_open_positions integer)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  st       public.cs_bot_state;
  r        public.cs_bot_orders;
  day0     timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  inflight integer;
  n_today  integer;
  risk_day numeric;
  bad_risk integer;
begin
  -- Serializa todas as reservas: a validação e a marcação são uma só operação.
  perform pg_advisory_xact_lock(hashtext('cs_claim_order'));

  select * into st from public.cs_bot_state where id = 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'cs_bot_state ausente'); end if;
  if st.killswitch then return jsonb_build_object('ok', false, 'reason', 'killswitch'); end if;

  select * into r from public.cs_bot_orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'ordem não encontrada'); end if;
  if not (r.status = 'confirmed' or (r.status = 'pending_confirm' and st.auto_confirm)) then
    return jsonb_build_object('ok', false, 'reason', 'status=' || r.status);
  end if;
  if r.risk_usd is null or r.risk_usd <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'risk_usd inválido');
  end if;
  if p_open_positions is null or p_open_positions < 0 then
    return jsonb_build_object('ok', false, 'reason', 'posições abertas desconhecidas');
  end if;

  -- Posições reais + ordens já reservadas e ainda a ser colocadas.
  select count(*) into inflight from public.cs_bot_orders where status = 'placing' and id <> p_order_id;
  if p_open_positions + inflight >= st.max_open_positions then
    return jsonb_build_object('ok', false, 'reason',
      format('max_open_positions (%s/%s)', p_open_positions + inflight, st.max_open_positions));
  end if;

  -- Ordens do dia UTC (reservadas ou colocadas) e risco somado.
  select count(*), coalesce(sum(risk_usd), 0), count(*) filter (where risk_usd is null or risk_usd < 0)
    into n_today, risk_day, bad_risk
    from public.cs_bot_orders
   where status in ('placing', 'placed') and coalesce(claimed_at, placed_at) >= day0;
  if bad_risk > 0 then
    return jsonb_build_object('ok', false, 'reason', 'ordem de hoje sem risk_usd válido');
  end if;
  if n_today >= st.max_daily_orders then
    return jsonb_build_object('ok', false, 'reason', format('max_daily_orders (%s/%s)', n_today, st.max_daily_orders));
  end if;
  if risk_day + r.risk_usd > st.max_daily_risk_usd then
    return jsonb_build_object('ok', false, 'reason',
      format('max_daily_risk_usd (%s/%s)', round(risk_day + r.risk_usd, 2), st.max_daily_risk_usd));
  end if;
  if coalesce(r.notional, 0) > st.max_notional_usd then
    return jsonb_build_object('ok', false, 'reason', format('max_notional_usd (%s/%s)', round(r.notional::numeric, 0), st.max_notional_usd));
  end if;

  update public.cs_bot_orders set status = 'placing', claimed_at = now() where id = p_order_id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.cs_claim_order(bigint, integer) from public, anon, authenticated;
grant execute on function public.cs_claim_order(bigint, integer) to service_role;
