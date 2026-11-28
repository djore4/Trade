-- Diário de bordo do trade atual: uma narrativa (título + texto) por dia completo, escrita uma vez pelo Claude (am-diary).
-- Chave inclui o início do trade: se o trade mudar, as entradas antigas deixam de aparecer mas não se perdem.
create table if not exists public.am_diary (
  symbol      text not null,
  trade_start timestamptz not null,
  day         date not null,                -- dia civil de Lisboa
  title       text not null,
  body        text not null,
  facts       jsonb,
  model       text,
  created_at  timestamptz not null default now(),
  primary key (symbol, trade_start, day)
);
alter table public.am_diary enable row level security;
revoke all on public.am_diary from anon, authenticated;
