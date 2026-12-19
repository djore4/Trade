-- cs_analyses — registo das análises, decisões e checkpoints do CryptoScan, lido pelo tab "Análise" da app (via cs-dash).
-- Cada linha: a pergunta, o resultado em números e o que se decidiu. Checkpoints futuros ficam com status 'agendada'.
create table if not exists public.cs_analyses (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  kind        text not null check (kind in ('analise', 'decisao', 'checkpoint')),
  title       text not null,
  question    text,
  result      text,
  decision    text,
  metrics     jsonb not null default '{}'::jsonb,
  status      text not null default 'feita' check (status in ('feita', 'agendada', 'cancelada')),
  due_at      timestamptz
);
create index if not exists cs_analyses_at_idx on public.cs_analyses (at desc);
alter table public.cs_analyses enable row level security;

insert into public.cs_analyses (at, kind, title, question, result, decision, metrics, status, due_at) values
('2026-12-19T10:00Z', 'analise', 'Amostra de agosto (browser)',
 'Os sinais antigos do scanner tinham edge?',
 '90 sinais, todos fechados: média −0,056 R (desvio 0,97). Só 31 horas distintas e 53 moedas em 10 dias, logo é ruído.',
 'Sem evidência de edge. Não serve para calibrar; recomeçar a amostra com regras fixas.',
 '{"n":90,"avg_r":-0.056,"sd":0.97,"distinct_hours":31,"coins":53}', 'feita', null),
('2026-12-19T11:00Z', 'analise', 'Filtros de liquidez e stop na amostra de agosto',
 'Os filtros ≥20 M$ e stop ≤4% teriam melhorado o resultado?',
 '≥20 M$: −0,07 R (n=65). ≥20 M$ com stop ≤4%: −0,18 R (n=55). 15–20 M$: −0,17 R. 10–15 M$: −0,15 R.',
 'Os filtros não ajudaram historicamente. Mantêm-se por gestão de risco, não por edge.',
 '{"ge20":{"n":65,"avg_r":-0.07},"ge20_stop4":{"n":55,"avg_r":-0.18},"b15_20":{"avg_r":-0.17},"b10_15":{"avg_r":-0.15}}', 'feita', null),
('2026-12-19T12:30Z', 'decisao', 'F0: sinais do bot passam a ficar registados',
 null, 'cs-bot grava cada sinal em cs_suggestions com engine_version.',
 'Separar amostras por versão do motor (in-sample e out-of-sample).', '{}', 'feita', null),
('2026-12-19T13:00Z', 'decisao', 'F2: stop máximo 4%, liquidez 20 M$, cron a cada 15 min',
 null, 'Modo balanced, sem recalibração, killswitch ligado e dry-run.',
 'Início da amostra F2.', '{"max_stop_pct":4,"healthy_turnover":20000000,"cron":"5-59/15 * * * *"}', 'feita', null),
('2026-12-19T13:20Z', 'analise', 'Universo: só cripto',
 'Quantos instrumentos não-cripto estavam no scan?',
 'Na Bybit: 257 ações, 70 ETF, 8 commodities, 4 forex. Universo cripto: 32 ativos a ≥20 M$, 39 a ≥15 M$, 48 a ≥10 M$.',
 'Excluir tudo o que não é cripto (f2b).', '{"stock":257,"etf":70,"commodity":8,"forex":4,"u20":32,"u15":39,"u10":48}', 'feita', null),
('2026-12-19T14:00Z', 'decisao', 'Lista fixa core-2026-12 (f2c)',
 'Em que ativos nos concentramos?',
 '17 ativos pela regra (top por volume mediano a 30 dias em perpétuos Bybit) + TRX, AVAX e APT manuais. Liquidez mínima passa a 15 M$.',
 'Amostra f2c começa às 14:00 UTC. Lista revista a 19-03-2027.', '{"rule":17,"manual":3,"healthy_turnover":15000000}', 'feita', null),
('2026-12-19T14:12Z', 'analise', 'Falhas silenciosas da Bybit por corrida (v14)',
 'Quantos pedidos falham sem darmos por isso?',
 'Primeira corrida contada: 19 de 71 pedidos falharam (27%) por rate limit 10006; 2 eram da lista core.',
 'Os ativos que falham não são avaliados nessa corrida. Pendente: retry com espera.', '{"fetch_errors":19,"scanned":71,"core_fetch_errors":2}', 'feita', null),
('2026-12-21T13:40Z', 'checkpoint', 'Revisão das 48 h da amostra f2c',
 'A lista core gera sinais suficientes?',
 null,
 'Regras fixadas antes de ver os dados: 0 sinais → propor stop máx. 5%; 4 ou mais → manter tudo; 1–3 → esperar até 26-12.',
 '{}', 'agendada', '2026-12-21T13:40Z');
