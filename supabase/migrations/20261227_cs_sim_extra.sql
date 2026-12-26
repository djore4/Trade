-- Simulador do Lab, 2.ª fase: o que o exemplo guarda além do plano (gestão vela a vela, zoom de entrada, níveis desenhados,
-- duelo com a IA, situações parecidas) e o plano do utilizador registado junto da análise da IA num duelo.
alter table cs_examples add column if not exists extra jsonb;
alter table cs_ai_calls add column if not exists user_plan jsonb;
