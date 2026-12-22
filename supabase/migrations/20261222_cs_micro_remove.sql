-- O recolhedor ao vivo cs-micro (tabela cs_micro_min, função cs_micro_summary e crons cs-micro-1m / cs-micro-label)
-- correu cerca de 10 h a 21–22/12/2026 e foi removido: o arquivo público da Binance tem o histórico do fluxo
-- (aggTrades) e da profundidade do livro (bookDepth). O intradiário passa a estudo de eventos sobre histórico.
select cron.unschedule(jobname) from cron.job where jobname in ('cs-micro-1m', 'cs-micro-label');
drop function if exists cs_micro_summary();
drop table if exists cs_micro_min;
insert into cs_analyses (at, kind, status, title, question, result, decision, metrics) values
('2026-12-22 09:00+00', 'decisao', 'feita', 'Recolhedor ao vivo removido; o intradiário passa a estudo de eventos sobre histórico',
 'Faz sentido manter a recolha minuto a minuto do livro e do fluxo (cs-micro)?',
 'Não. O arquivo público da Binance tem o histórico do fluxo (aggTrades, desde 2019) e da profundidade do livro (bookDepth, desde 2023). A recolha ao vivo só repetia isso, com menos cobertura (1000 negociações por pedido, 500 níveis).',
 'Crons cs-micro-1m e cs-micro-label desligados; tabela cs_micro_min e função de resumo removidas (correram cerca de 10 h). Em vez disso: motor de estudo de eventos sobre histórico, com um catálogo de gatilhos tirado da literatura de análise técnica, fixado antes de correr, avaliado mês a mês fora da amostra e afinado pelos resultados.',
 '{}'::jsonb);
