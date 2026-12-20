-- Resultado do scan de features (20/12/2026) no registo de hipóteses do laboratório.
-- Relatórios: docs/scan-features-core-2026-12-20.md e docs/scan-features-dyn-2026-12-20.md.

insert into public.cs_hypotheses (id, ord, name, family, thesis, status, gate, discovery, holdout, result, metrics, next_step) values
('lowvol-xs', 6, 'Baixa volatilidade entre moedas', 'volatilidade',
 'Entre as moedas do universo, as menos voláteis nas últimas 24 h (ATR% e volatilidade realizada) rendem mais, ajustado ao risco, do que as mais voláteis nas 24 h seguintes. Carteira long/short neutra ao mercado.',
 'rascunho', 0, 'jan/2023 → mai/2026 (scan de features)', 'jun/2026 → nov/2026 (trancado)',
 'Scan: IC a 24 h de −4,9 (20 moedas) e −5,0 (top 50 dinâmico), ★ depois da correção para testes múltiplos; mesmo sinal em 100% dos trimestres no universo dinâmico. Mais fraco em 2026 (−0,5 e −2,7). Não dá timing por moeda: só funciona como carteira entre moedas.',
 '{"ic24_core":-4.9,"ic24_dyn":-5.0,"stable_dyn":1.0,"recent_dyn":-1.6}',
 'Backtest da carteira long/short (quintis extremos, rebalanceamento diário ou semanal) com custos, funding e limite de turnover.'),
('reversal-xs', 7, 'Reversão entre moedas (4–24 h)', 'reversao',
 'As moedas que mais subiram, ou mais esticadas face à EMA20 e ao RSI, ficam atrás das outras nas 4–24 h seguintes. O efeito vem sobretudo das moedas fora do top 20.',
 'rascunho', 0, 'jan/2023 → mai/2026 (scan de features)', 'jun/2026 → nov/2026 (trancado)',
 'Scan, top 50 dinâmico: IC de −3,0 a −3,6 a 4–24 h para ret_24h, ema_dist_20 e rsi_14, ★, 79–86% dos trimestres. Nas 20 moedas fixas é metade disso. A 1 h há informação (IC ≈ −3), mas o movimento esperado (1–3 pb) fica abaixo do custo de 17 pb.',
 '{"ic24_ret24_dyn":-3.2,"ic24_ret24_core":-1.5,"ic4_rsi_dyn":-3.6,"stable_dyn":0.79}',
 'Testar junto com lowvol-xs: as duas pedem a mesma carteira long/short; medir se somam ou se é o mesmo efeito.'),
('tradfi-weekend', 8, 'Perpétuos tradfi ao fim de semana', 'reversao',
 'Perpétuos de ouro, prata, índices e ações negociam 24/7 enquanto o mercado subjacente está fechado. O preço do fim de semana exagera e converge na abertura de segunda-feira. Universo separado do cripto.',
 'rascunho', 0, 'Por definir: histórico de poucos meses na Binance e na Bybit', null, null, '{}',
 'Acumular snapshots no cs-universe e histórico de velas; testar quando houver pelo menos 40 fins de semana.')
on conflict (id) do nothing;

update public.cs_hypotheses set
  result = 'Pista do scan (20 moedas, 2023–mai/2026): depois de preço a cair com OI a cair em 4 h, as 24 h seguintes rendem +7,8 pb acima da média; preço a cair com OI a subir, −9,5 pb. Coerente com a tese, mas não passa a correção para testes múltiplos.',
  metrics = metrics || '{"q4_24h_bps":7.8,"q3_24h_bps":-9.5}',
  updated_at = now()
where id = 'cascade';

update public.cs_hypotheses set
  result = 'Scan: em média o momentum de 7 dias é reversão (IC a 24 h de −2,2 no top 50 dinâmico, ~0 nas 20 moedas), mas ficou positivo em 2025-T4 e 2026-T2 (+2,5 e +4,0). Depende do regime.',
  metrics = metrics || '{"ic24_dyn":-2.2,"recent_dyn":1.8}',
  next_step = 'Testar horizontes de 3–7 dias e condicionar ao regime antes de descartar.',
  updated_at = now()
where id = 'xsmom';

update public.cs_hypotheses set
  result = 'Scan: ADX e eficiência de tendência não trazem informação a 1–24 h (IC ≈ 0). A tese é de dias, não de horas: falta medir a 3–7 dias.',
  updated_at = now()
where id = 'trend';

update public.cs_hypotheses set
  result = 'Scan: funding e funding normalizado sem informação a 1–24 h (IC entre −0,3 e +0,7).',
  updated_at = now()
where id = 'funding';

insert into public.cs_analyses (at, kind, title, question, result, decision, metrics, status, due_at) values
('2026-12-20T21:25Z', 'analise', 'Scan de features: que variáveis trazem informação?',
 'Das 27 features do Feature Engine, quais ordenam o retorno seguinte entre moedas, a 1/4/8/24 h, e de forma estável no tempo?',
 'Duas famílias passam a correção para testes múltiplos e são estáveis: baixa volatilidade (IC a 24 h ≈ −5) e reversão a 4–24 h (IC ≈ −3 no top 50 dinâmico). Funding, ADX e momentum de 7 dias não trazem informação estável. A informação a 1 h existe mas é menor que os custos. Nenhuma dá timing por moeda.',
 'Próximo passo: backtest de uma carteira long/short neutra ao mercado, com custos e funding. Alargar o universo vale a pena: a reversão duplica fora do top 20.',
 '{"obs_core":555621,"obs_dyn":1496230,"tests_dyn":192,"ic24_lowvol_dyn":-5.0,"ic24_rev_dyn":-3.2}', 'feita', null),
('2026-12-20T21:30Z', 'decisao', 'Universo de ativos: dinâmico na investigação, cripto apenas',
 'Restringir a 20 moedas faz perder oportunidades?',
 'Universo point-in-time da Binance (top 50 por liquidez, revisto à segunda) com 297 moedas desde 2023, incluindo as que deixaram de existir. Na Bybit ao vivo, até à moeda 50 o spread mediano fica abaixo de 2,1 pb; da 101 em diante passa de 7 pb.',
 'A investigação passa a usar o universo dinâmico; as 20 moedas fixas ficam como referência. Perpétuos tradfi ficam fora do universo cripto, mas registados no cs-universe para uma hipótese separada.',
 '{"symbols_dyn":297,"members_week":50,"bybit_contracts":842,"bybit_non_crypto":344}', 'feita', null);
