-- Analista IA do Lab: cada análise pedida ao modelo fica registada NO MOMENTO em que é feita (antes de se saber o resultado),
-- para que a calibração conte todas as análises e não só as que correram bem. O resultado (cenário realizado às 12 h e
-- o trade sugerido resolvido em velas de 5 min) é preenchido depois, uma única vez.
create table if not exists cs_ai_calls (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  mode text not null check (mode in ('hist', 'live', 'ext')),  -- histórico (futuro escondido), ao vivo, imagem externa
  model text not null,                   -- modelo pedido
  model_served text,                     -- modelo que respondeu (pode diferir se houver fallback)
  symbol text,                           -- null nas imagens externas
  tf text,                               -- tempo gráfico da imagem
  t_dec timestamptz,                     -- momento da decisão (fecho da última vela visível)
  blind boolean not null default false,  -- moeda, data e escala escondidas do modelo
  scale double precision,                -- preço mostrado ao modelo = preço real × scale (1 se não normalizado)
  ref_px double precision,               -- último preço real no momento da decisão
  thr jsonb,                             -- { atr1h, up, dn } em preço real: limiares dos cenários a 12 h
  series jsonb,                          -- velas enviadas ao modelo (já normalizadas), para repetir a análise com outro modelo
  note text,                             -- pergunta ou foco escrito pelo utilizador
  analysis jsonb not null,               -- resposta do modelo (cenários, níveis, trade) em preço real
  usage jsonb,                           -- tokens
  cost_usd numeric,
  outcome jsonb,                         -- { real, c12, brier, brier_base, top_hit, trade: { status, R, gross, ... } }
  resolved_at timestamptz
);
create index if not exists cs_ai_calls_created on cs_ai_calls (created_at desc);
alter table cs_ai_calls enable row level security;
