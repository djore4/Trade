-- Asset Manager: dados da app sincronizados entre dispositivos (chave -> documento JSON), começando pelas watchlists.
-- `rev` = controlo de concorrência (só grava quem viu a revisão atual), como em am_ppr.
-- Tabela fechada (RLS sem policies): só a edge function am-sync (service role) lê/escreve.
create table if not exists public.am_sync (
  key        text primary key,
  data       jsonb not null,
  rev        int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.am_sync enable row level security;
revoke all on public.am_sync from anon, authenticated;
comment on table public.am_sync is 'Asset Manager: dados sincronizados entre dispositivos (ex.: watchlists). Só edge functions (service role).';
