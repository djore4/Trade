-- Alertas de sobrevenda: kind='rsi' = RSI(14) diário abaixo de `level` (por defeito 30) nos ativos detidos.
-- As linhas são sincronizadas pela app (am-alerts action 'rsi_sync') a partir das posições atuais;
-- o am-alerts-check avalia-as de 15 em 15 min e re-arma quando o RSI volta a ≥ level + 5 (histerese).
alter table public.am_alerts drop constraint if exists am_alerts_kind_check;
alter table public.am_alerts add constraint am_alerts_kind_check check (kind in ('price', 'liq', 'rsi'));
create unique index if not exists am_alerts_rsi_uniq on public.am_alerts (source, symbol) where kind = 'rsi';
comment on table public.am_alerts is 'Asset Manager: alertas de preço (kind=price), distância à liquidação (kind=liq, level em %) e sobrevenda (kind=rsi, RSI diário < level).';
