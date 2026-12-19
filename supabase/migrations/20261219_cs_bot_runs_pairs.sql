-- Valores por par em cada corrida (score, confiança, stop, flags) para o simulador "e se…" do tab Análise.
-- Formato: { k: limites em vigor {score, conf, stop, liq}, p: [[símbolo, core, dir, score, conf, stop%, flags], …] }.
alter table public.cs_bot_runs add column if not exists pairs jsonb;
