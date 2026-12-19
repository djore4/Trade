-- cs_bot_runs: diagnóstico de rejeição por corrida (só leitura, não muda decisões).
-- rejects = {first, any, only, core_first}: contagens por filtro; near = até 6 pares mais perto de passar.
alter table public.cs_bot_runs add column if not exists rejects jsonb;
alter table public.cs_bot_runs add column if not exists near jsonb;
