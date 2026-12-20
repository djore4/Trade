-- cs_hypotheses — registo das hipóteses de investigação do CryptoScan (Research Lab), lido pelo separador Análise (via cs-dash).
-- Cada hipótese é registada ANTES de ser testada: tese, período de descoberta e período fora da amostra.
-- gate = último gate passado (0 = medição correta … 4 = capital real); ver docs/auditoria-2026-12.md.
create table if not exists public.cs_hypotheses (
  id          text primary key,
  ord         int not null default 100,
  name        text not null,
  family      text not null check (family in ('referencia', 'tendencia', 'reversao', 'momentum', 'carry', 'volatilidade')),
  thesis      text not null,
  status      text not null default 'rascunho' check (status in ('rascunho', 'em teste', 'rejeitada', 'candidata', 'paper', 'validada', 'retirada')),
  gate        smallint not null default 0 check (gate between 0 and 4),
  discovery   text,
  holdout     text,
  result      text,
  metrics     jsonb not null default '{}'::jsonb,
  next_step   text,
  updated_at  timestamptz not null default now()
);
alter table public.cs_hypotheses enable row level security;

insert into public.cs_hypotheses (id, ord, name, family, thesis, status, gate, discovery, holdout, result, metrics, next_step) values
('f2c', 0, 'Motor f2c (referência congelada)', 'referencia',
 'Voto ponderado de 6 sinais (funding, OI, cascata, estrutura, thrust, breakout) + regime, com alvo TP1 ≈ 1 R em 24 h.',
 'rejeitada', 0, 'dez/2025 → nov/2026 (12 meses, 20 moedas)', null,
 'Sem edge. 12 meses: −0,081 R/trade (IC 95% −0,128 a −0,033). Com a medição corrigida (dez/25–mai/26): −0,032 R, IC −0,146 a +0,061; negativo com custos conservadores. Antes de custos ganha ~+0,06 R, que os custos comem.',
 '{"avg_r":-0.081,"lo":-0.128,"hi":-0.033,"signals":3186,"events":1524,"lab_avg_r":-0.032,"lab_lo":-0.146,"lab_hi":0.061}',
 'Não mexer. O bot continua a correr para recolher dados e verificar paridade, sem ordens.'),
('trend', 1, 'Tendência 4 h / 1 dia', 'tendencia',
 'Moedas em tendência tendem a continuar durante dias. Seguir a tendência com trailing stop largo e sair quando inverte. É a família com mais evidência publicada; serve de referência mínima.',
 'rascunho', 0, 'jun/2023 → nov/2025', 'jun/2026 → nov/2026 (trancado)', null, '{}',
 'Fixar regras e parâmetros por escrito antes de correr.'),
('cascade', 2, 'Cascade Fade', 'reversao',
 'Depois de uma vela extrema com volume alto e OI a cair (liquidações forçadas), o preço recupera parte do movimento nas horas seguintes.',
 'rascunho', 0, 'Pista vista em dez/2025–nov/2026: +0,117 R em 142 eventos, IC inclui zero', 'Teste limpo só com dados anteriores a dez/2025',
 null, '{"hint_avg_r":0.117,"hint_events":142}', 'Testar em 2023–2025 com as regras fixadas antes.'),
('funding', 3, 'Funding extremo por regime', 'reversao',
 'Funding muito acima ou abaixo do normal indica posicionamento sobrelotado. Testar separadamente em tendência e em lateral: no f2c o setup combinado perdeu (−0,27 R).',
 'rascunho', 0, 'jun/2023 → nov/2025', 'jun/2026 → nov/2026 (trancado)', null, '{}', 'Definir o que é "extremo" antes de ver resultados.'),
('xsmom', 4, 'Momentum entre moedas', 'momentum',
 'Comprar as moedas mais fortes e vender as mais fracas da semana, rebalanceando semanalmente. Neutraliza a dependência do BTC.',
 'rascunho', 0, 'jun/2023 → nov/2025', 'jun/2026 → nov/2026 (trancado)', null, '{}', 'Precisa do universo por liquidez em cada data.'),
('carry', 5, 'Carry de funding', 'carry',
 'Ficar do lado que recebe funding quando ele é persistentemente extremo. Medir se o prémio ainda compensa custos e risco de preço.',
 'rascunho', 0, 'jun/2023 → nov/2025', 'jun/2026 → nov/2026 (trancado)', null, '{}', 'Depois das três primeiras.')
on conflict (id) do nothing;

insert into public.cs_analyses (at, kind, title, question, result, decision, metrics, status, due_at) values
('2026-12-20T18:40Z', 'analise', 'Backtest de 12 meses do motor f2c',
 'O motor f2c tem edge histórico depois de custos?',
 '20 moedas, dez/2025–nov/2026, dados Binance: 3186 sinais (1524 eventos), −0,081 R/trade, IC 95% −0,128 a −0,033. Sem filtros: −0,244 R. Direção ao calhas: −0,200 R. Antes de custos: +0,06 R. 84% dos sinais são breakout.',
 'Sem edge. Recomeçar pela hipótese e manter a infraestrutura.',
 '{"signals":3186,"events":1524,"avg_r":-0.081,"lo":-0.128,"hi":-0.033,"base_unfiltered":-0.244,"base_random":-0.200,"gross_r":0.06}', 'feita', null),
('2026-12-20T21:00Z', 'decisao', 'f2c congelado; investigação passa para o laboratório',
 'O que muda depois da auditoria?',
 'Auditoria (docs/auditoria-2026-12.md): o bot decide com a vela aberta, por isso os sinais de volume enfraquecem ao vivo. Com a medição corrigida (entrada na abertura seguinte, funding, bootstrap semanal, 3 cenários de custos), o veredicto mantém-se: −0,032 R, IC −0,146 a +0,061, negativo com custos conservadores.',
 'Não mexer mais no motor f2c. O bot continua a recolher dados, sem ordens. Hipóteses novas só no laboratório, registadas antes de correr, com gates fixos e período trancado desde 01/06/2026.',
 '{"lab_avg_r":-0.032,"lab_lo":-0.146,"lab_hi":0.061,"holdout_from":"2026-06-01"}', 'feita', null),
('2027-01-05T10:00Z', 'checkpoint', 'Teste de paridade: backtest vs bot ao vivo (19–31/12)',
 'Com o arquivo de dezembro publicado, o laboratório reproduz os sinais que o bot deu ao vivo?',
 null,
 'Correr o f2c no laboratório entre 19/12 e 31/12 e comparar sinal a sinal com cs_suggestions. Se a diferença vier da vela aberta, decidir só no fecho nas estratégias novas.',
 '{}', 'agendada', '2027-01-05T10:00Z');

update public.cs_analyses set
  title = 'Revisão: fechar a amostra ao vivo do f2c',
  question = 'Os sinais ao vivo das primeiras 48 h batem com o funcionamento esperado?',
  decision = 'O veredicto já foi dado pelo backtest de 12 meses (sem edge). Na revisão: registar os sinais ao vivo só como verificação de funcionamento e de paridade; não mudar limites nem pesos.'
where kind = 'checkpoint' and status = 'agendada' and title = 'Revisão das 48 h da amostra f2c';
