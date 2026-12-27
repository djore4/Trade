-- Modo "só IA" do Lab: as sugestões ao vivo ficam em cs_ai_calls com mode = 'scan' e user_plan.round
alter table public.cs_ai_calls drop constraint cs_ai_calls_mode_check;
alter table public.cs_ai_calls add constraint cs_ai_calls_mode_check check (mode = any (array['hist','live','ext','scan']));
create index if not exists cs_ai_calls_round_idx on public.cs_ai_calls ((user_plan->>'round')) where mode = 'scan';
