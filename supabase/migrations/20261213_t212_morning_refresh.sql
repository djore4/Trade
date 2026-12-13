-- Refresh forçado da cópia do portfólio Trading 212 (pf_cache, k='t212:portfolio')
-- todos os dias às 07:25 de Lisboa, para que quem lê a tabela às 07:30 apanhe dados frescos.
-- Autentica-se com o AM_SECRET do Vault (ver 20261115_am_secret_cron.sql).
--
-- Hora de verão: o pg_cron corre em UTC e Lisboa alterna entre UTC+0 (inverno) e UTC+1 (verão).
-- O job corre às 06:25 e às 07:25 UTC, mas só envia o pedido quando em Lisboa são 7h:
--   inverno → 07:25 UTC = 07:25 Lisboa (dispara); 06:25 UTC = 06:25 Lisboa (não faz nada)
--   verão   → 06:25 UTC = 07:25 Lisboa (dispara); 07:25 UTC = 08:25 Lisboa (não faz nada)
-- Resultado: um único pedido real por dia, às 07:25 de Lisboa, durante todo o ano.
--
-- cron.schedule com o mesmo jobname atualiza o job existente. Não toca no job prospec-push (outra app).

select cron.schedule('t212-portfolio-0725', '25 6,7 * * *', $$
  select net.http_post(
    url := 'https://yifxgiwmibjaornighvt.supabase.co/functions/v1/get-t212-portfolio?force=1',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-am-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name='am_secret'), '')),
    body := '{}'::jsonb, timeout_milliseconds := 30000)
  where extract(hour from now() at time zone 'Europe/Lisbon') = 7; $$);
