-- ===========================================================================
-- CryptoScan — origem e versão de cada sinal em cs_suggestions.
--
-- O cs-bot passa a registar TODOS os sinais que passam a fasquia (paper), para
-- o cs-settle os pontuar. Para separar amostras (regra "uma versão do motor
-- por amostra") cada sinal guarda:
--   source         'bot' (cs-bot) | 'browser' (cs-log antigo) | 'order' (cs-order/cs-exec)
--   engine_version versão do motor (_shared/cs-engine.ts ENGINE_VERSION)
--   recalibrated   se a camada CS_RECAL estava ligada
-- Os sinais antigos (agosto, do browser) ficam marcados 'browser'.
-- ===========================================================================

alter table public.cs_suggestions
  add column if not exists source text,
  add column if not exists engine_version text,
  add column if not exists recalibrated boolean;

update public.cs_suggestions set source = 'browser' where source is null;

create index if not exists cs_suggestions_source_ver_idx
  on public.cs_suggestions (source, engine_version, entry_ts);
