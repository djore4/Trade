# CryptoScan: o que sabemos (dezembro de 2026)

> Documento para discutir o projeto com outras ferramentas de IA. Está escrito para ser questionado, não para convencer. Onde há dúvida, diz-se.

## 1. Objetivo

Uma máquina de trading de cripto com **edge provado**, que corre **sozinha** e vai juntando trades.
- **Perfil pretendido:** ganhos pequenos mas recorrentes, com capitalização.
- **Mercado:** futuros perpétuos USDT na Bybit (subconta dedicada), em 15 min / 1 h.
- **Situação a 20/12/2026:** a infraestrutura funciona, mas **não há evidência de edge**. O dono do projeto não sente edge nos números e não percebe a estratégia. Está em cima da mesa recomeçar a hipótese, mantendo a infraestrutura.

## 2. Arquitetura (o que já existe e funciona)

- **Backend:** Supabase, com edge functions em Deno/TypeScript e Postgres com `pg_cron`.

| Peça | Função |
|---|---|
| `cs-bot` | De 15 em 15 min (:05/:20/:35/:50) lê 20 moedas fixas + o universo líquido, corre o motor e regista leituras e sinais. Pode pôr ordens em fila. |
| `cs-settle` | Pontua cada sinal com o desfecho real: 1.º toque stop vs TP1, custos 0,17%, máx. 24 h. |
| `cs-order` / `cs-exec` | Colocam ordens na Bybit com SL/TP anexos. Têm guarda-costas, *dry-run*, kill switch e idempotência. |
| `cs-dash` | Dados para o separador "Análise" da app e para o simulador de limites. |
| Tabelas | `cs_bot_runs` (cada corrida, com as leituras codificadas para o simulador), `cs_suggestions` (sinais e resultados), `cs_universe` (lista fixa), `cs_bot_state` (configuração e limites), `cs_analyses` (registo de decisões). |
| App (PWA) | Separador "Análise": funil por moeda, porque não há sinal, e um simulador que reaplica limites diferentes às leituras guardadas. |

- **Saúde do bot:** 116 corridas entre 19/12 14:00 e 20/12 18:20, sem falhas de leitura desde a v15.
- **Atenção:** os *retries* à Bybit estão a subir.

## 3. A estratégia atual (motor `2026.12.19-f2c`)

### 3.1 Seis sinais e um regime

Cada sinal dá uma direção (−1, 0 ou +1) e uma força de 0 a 100.

| Sinal | Lógica | Natureza | Peso |
|---|---|---|---|
| H1 Funding | z-score do funding vs. o histórico (≥ 1,3); vai contra a multidão | **Reversão** | 22 |
| H2 Open interest | OI −3% em 6 h = *flush* → contra o movimento; OI +3% com preço parado = direção 0 | Reversão / neutro | 18 |
| H3 Cascata | Vela > 1,8 ATR, volume > 2,2× e OI a cair 2 h → contra a vela | **Reversão** | 14 |
| Thrust | Vela no sentido de um momentum de 3 velas, com volume > 1,8× | **Continuação** | 14 |
| Breakout | Fecho acima do máximo (ou abaixo do mínimo) das últimas 48 velas | **Continuação** | 12 |
| Estrutura | Preço nos 20% de cima/baixo do intervalo de 24 h → contra | **Reversão** | 5 |
| Regime (1 h) | ADX ≥ 25 = tendência; largura das Bollinger < p15 = *squeeze*; senão lateral. Soma "fit" ao score. | — | 15 |

### 3.2 Como vira sinal

- **Direção:** é o sinal do voto `Σ dir × força × peso`.
- **Score:**
  - soma `força × peso / 100` dos sinais a favor;
  − subtrai 0,7 × essa parcela para os sinais contra;
  - soma metade da parcela dos neutros;
  - soma o fit de regime.
- **Plano:**
  - entrada ao preço atual;
  - stop = maior de 1,2 ATR e do extremo das últimas 20 velas + folga, limitado a 2,5 ATR;
  - TP1/2/3 a 1/2/3,5 R, a fechar 40/35/25%, cortados pelo intervalo de 24 h;
  - rejeitado se o TP1 não paga 2× os custos ou se o R:R misto for < 1,8.
- **Confiança:** `score/10` ± ajustes (plano, confluência, rácio long/short). **Na prática, confiança ≈ score ÷ 10** (correlação 0,79), por isso é um filtro quase redundante.
- **Limites para ser sinal:**

| Modo | Score mínimo | Confiança mínima |
|---|---|---|
| strict | 30 | 4,0 |
| balanced (em uso) | 22 | 3,5 |
| loose | 16 | 3,0 |

  Mais: stop ≤ 4% e liquidez ≥ 15 M$/24 h (a lista fixa está isenta).
- **Lista fixa (core, 20):** BTC, ETH, SOL, ZEC, XRP, HYPE, NEAR, DOGE, 1000PEPE, ENA, ADA, SUI, AAVE, LINK, WLD, BNB, XMR, AVAX, APT, TRX.

### 3.3 Regra de pontuação (o que conta como ganho)

- Conta o primeiro toque: stop (−1 R) ou TP1 (≈ +1 R, pode ser menos se for cortado). Na mesma vela conta o stop.
- Sem toque em 24 h, fecha ao preço de mercado.
- Custos de 0,17% ida e volta, em R: `0,17 / stop%`. Com stop de 1%, são ~0,17 R por trade.
- **Consequência importante:** o plano mostra um R:R de ~2, mas o que se pontua é **±1 R menos custos**. O acerto de empate é **~55–60%**. Isto é exigente para sinais de 15 min.

## 4. O que os números dizem até agora

| Amostra | n | Resultado | Leitura |
|---|---|---|---|
| Agosto (motor anterior) | 90 | −0,056 R/trade | Indistinguível de zero ou ligeiramente negativo |
| f2c, desde 19/12 14:00 | 2 | −1,17 R e −1,20 R | ADA e AVAX short à mesma hora (03:05 de 20/12), mesmo setup: **na prática uma aposta**. Não prova nada. |

Leituras das 20 moedas core (1980):
- **Com direção:** 53%.
- **Score:** mediana 8,3, p90 16, máximo 34,5. Só 12 leituras ≥ 22.
- **Onde travam:** sobretudo no score (1125) e na falta de direção (1042). O R:R (7) e a confiança (4) quase não pesam.
- **Ritmo:** cerca de 1–3 sinais por dia nas 20 moedas. Para 100–200 trades independentes seriam **meses**.

### Backtest de 12 meses (dez/2025 a nov/2026; feito a 20/12/2026)

As 20 moedas core, modo balanced. Dados do arquivo público da Binance, usados como proxy da Bybit. Mesma regra do `cs-settle`. Relatório completo: `docs/backtest-2026-12-20-balanced.md`.

| | Sinais | Eventos indep. | R médio | IC 95% |
|---|---|---|---|---|
| **Motor** | 3186 | 1524 | **−0,081 R** | −0,128 a −0,033 |
| Sem filtros (direção do motor) | 15 927 | 8572 | −0,244 R | −0,263 a −0,225 |
| Direção ao calhas | 15 927 | 9959 | −0,200 R | −0,218 a −0,182 |

1. **Veredicto: sem edge.** O intervalo de confiança está todo abaixo de zero. Perde em todas as 9 combinações de score × confiança, de −0,06 a −0,09 R.
2. **Os filtros ajudam**: −0,24 R sem filtros contra −0,08 R com eles. Mas não chegam para positivo.
3. **Antes de custos, o motor dá cerca de +0,06 R por trade**, com IC por trade de ±0,034 (o IC por evento é mais largo). Os custos médios, de 0,14 R, comem tudo. Mesmo com custos de ordem limite (0,08% ida e volta), fica em −0,006 R: zero.
4. **84% dos sinais são "Breakout · Continuation"**, a −0,081 R. Na prática, o motor é um sistema de breakout.
5. **O único setup positivo é "Cascade Fade · Reversal"**: +0,117 R, n=142 eventos, mas o IC inclui zero. Isto vem de explorar vários setups ao mesmo tempo, por isso é uma pista a testar fora da amostra, não um resultado.
6. **"Funding Squeeze · Reversal" é claramente negativo**: −0,27 R.
7. **Instável no tempo**: 2026-T1 dá +0,09 R, 2026-T2 −0,22 R e 2026-T3 −0,19 R.
8. **Frequência**: ~8,7 sinais/dia nas 20 moedas, muito mais do que ao vivo (~2 em 28 h). Há que perceber porquê. A diferença pode estar na decisão: o backtest decide com a vela fechada e o bot ao vivo com a vela aberta.

Num teste sintético do backtester (passeio aleatório com tendência lenta), a direção do motor sem filtros perdeu claramente (−0,58 R/trade). A moeda ao ar perdeu −0,05 R/trade. Sem tendência, ambos ficaram perto de −custos. Isto é coerente com a suspeita de que o voto puxa para reversão e sofre em tendência. **São dados sintéticos: não é prova sobre o mercado real.**

## 5. Falhas e pontos cegos conhecidos

1. **Hipótese mista:** o mesmo voto junta reversão (funding, cascata, estrutura, *flush*) com continuação (thrust, breakout). Em muitos casos anulam-se, o que dá score baixo. Quando não se anulam, não é claro qual é a tese.
2. **Confiança redundante:** é sobretudo o score ÷ 10. Ter dois filtros dá falsa sensação de rigor.
3. **Pesos e limites escolhidos à mão,** sem otimização nem validação fora da amostra.
4. **Payoff exigente:** com ±1 R e custos de ~0,17 R, é preciso acertar ~58%.
5. **Poucos sinais:** validar ao vivo é lento. Os sinais simultâneos estão correlacionados, porque as criptos mexem juntas.
6. **Viés de sobrevivência:** a lista core é a de hoje.
7. **Momento de decisão:** o bot decide com a vela de 15 min aberta.
8. **TP2/TP3 do plano** não são medidos.

## 6. Plano de recomeço (proposto)

**Recomeçar a hipótese, não a infraestrutura.** A ordem:
1. **Hipótese explícita e simples**, de uma frase. Por exemplo: "funding extremo + OI a cair → reversão em 4–24 h". Escolher **ou** reversão **ou** continuação, não as duas.
2. **Dados históricos** de 1–2 anos (velas de 15 m e 1 h, funding, OI, rácio long/short).
3. **Backtest** com custos realistas, sem olhar para o futuro, com período fora da amostra reservado.
4. **Critérios de edge fixados antes**:
   - ≥ 100 eventos independentes;
   - IC 95% do R médio > 0 depois de custos;
   - bater as baselines aleatória e sem filtro;
   - robusto a mudanças de parâmetros;
   - estável entre trimestres;
   - pior queda aceitável.
5. **Paper trading** ao vivo, para comparar com o backtest.
6. **Dinheiro real pequeno** (risco de 0,25–0,75% por trade), com kill switch e circuit breaker de drawdown.
7. **Automação total** só depois.

### Backtester (já feito: `backtest/`)

- Corre o motor real de produção, vela a vela, sobre histórico da Bybit e fecha com a regra do `cs-settle`.
- Compara com duas baselines (sem filtro e direção aleatória) e faz uma grelha de robustez.
- Divide os resultados por trimestre, setup, regime e moeda.
- O intervalo de confiança é calculado por **evento** (hora + direção), não por trade.
- Corre localmente com `deno run -A backtest/run.ts`; ver `backtest/README.md`.
- **Primeira utilidade:** dizer se o motor atual tem algum edge histórico antes de gastar mais semanas ao vivo. Já respondeu: **não tem** (ver secção 4).
- **Laboratório (`backtest/lab/`):**
  - qualquer estratégia como `{ tf, lookback, decide(view) }`;
  - saídas por stop, alvo, trailing, tempo ou sinal;
  - funding incluído;
  - conta simulada com capitalização e pior queda em %;
  - período trancado desde 2026-06-01.

  Lição da primeira corrida: o motor f2c perde só −0,03 R por trade, mas numa conta com risco de 0,75% por trade e ~200 trades/mês isso é **−48% em 6 meses** (pior queda −55%). Um edge "quase zero" com muitos trades é ruína.
- **Fontes de dados:**
  - arquivo público da Binance (por omissão; corre em qualquer servidor);
  - API da Bybit (`--source bybit`).

### Feature Engine e universo (20/12, noite)

- **Feature Engine** (`supabase/functions/_shared/features/`, versão `fs-2026.12.20-v1`): 23 features por moeda e 4 entre moedas, numa só implementação TypeScript que serve o laboratório e servirá o bot.
  - Point-in-time: uma vela de 1 h só existe depois de fechar, o funding na hora de liquidação, o OI 5 min depois.
  - Janelas fixas: o valor ao vivo é igual ao do recálculo histórico, ao contrário do ATR/ADX do cs-engine, que dependem do número de velas passadas.
  - Valor em falta é um motivo explícito (insuficiente, desatualizado, em falta, não aplicável), nunca zero.
  - O histórico **não** vai para uma tabela: recalcula-se do arquivo. Só se guardarão snapshots ao vivo, para comparar com o recálculo e medir decaimento.
- **Scan de features** (`backtest/features/`): IC transversal (Spearman) contra o retorno seguinte ajustado à volatilidade, a 1/4/8/24 h. Mostra o IC por trimestre (é aqui que se vê se o edge está a morrer), corrige para testes múltiplos (Benjamini–Hochberg) e usa bootstrap semanal.
- **Universo point-in-time** (`backtest/universe/`, regra `uv-bn-2026.12.20-v1`): top 50 da Binance por mediana do volume a 30 dias (≥ 20 M$, idade ≥ 60 dias), revisto à segunda-feira, incluindo contratos que deixaram de existir. 297 moedas diferentes entre 2023 e maio de 2026. Ficam de fora os perpétuos de ouro, prata, petróleo e ações tokenizadas; ver a nota mais abaixo.
- **Universo ao vivo** (`cs-universe`, de 6 em 6 h): catálogo de todos os perpétuos USDT da Bybit (842, dos quais 344 não cripto), mais liquidez, spread e profundidade a ±0,5%. A 20/12: as moedas 1–20 têm spread mediano de 2,1 pb e 458 k$ de profundidade; as 21–50, 1,9 pb e 106 k$; da 101 em diante, o spread passa de 7 pb.

**Resultados (jan/2023 → mai/2026; relatórios em `docs/scan-features-*.md`):**

| Efeito | 20 moedas fixas (IC 24 h) | Top 50 dinâmico (IC 24 h) | No tempo |
|---|---:|---:|---|
| Baixa volatilidade bate alta (`atr_pct`) | −4,9 ★ | −5,0 ★ | mesmo sinal em 100% dos trimestres; mais fraco em 2026 (−0,5 e −2,7) |
| Reversão 24 h (`ret_24h`) | −1,5 ★ | −3,2 ★ | 79%; muito forte em 2025, ~0 em 2026-T2 |
| Esticado face à EMA20 (`ema_dist_20`) | −1,3 | −3,0 ★ | 86% |
| Momentum 7 dias (`mom_7d_vn`) | +0,2 | −2,2 ★ | negativo até 2025, **positivo** em 2025-T4 e 2026-T2 (+2,5, +4,0) |
| Funding, ADX, eficiência de tendência | ~0 | ~0 | sem informação |

- Alargar o universo **aumenta** a informação de reversão: vem sobretudo das moedas fora do top 20.
- A informação ordena moedas entre si, mas não dá para fazer *timing* de uma moeda isolada: os spreads por quintil de cada moeda ficam abaixo dos 17 pb de custo. O veículo certo é uma carteira long/short entre moedas, não sinais soltos.
- A 1 h há informação (IC de −2,7 a −3,2), mas o movimento esperado é de 1–3 pb, abaixo do custo. Trades mais rápidos aqui não pagam.
- **Tradfi (ouro, prata, ações tokenizadas):** fora do universo cripto, mas não descartados. Têm outro motor de preço (mercado subjacente fecha ao fim de semana e à noite), estragariam as features entre moedas e só têm meses de histórico. O `cs-universe` já os regista; ficam como hipótese de universo separado.


**Backtest da carteira long/short (21/12; pré-registo em `docs/preregisto-carteira-ls.md`, relatório em `docs/backtest-carteira-ls-2026-12-21.md`):**

| Configuração | Bruto/ano | Custos + funding | Líquido/ano | Sharpe [IC 95%] | Custo de equilíbrio |
|---|---:|---:|---:|---:|---:|
| Combinado, diário (principal) | +15% | −45% | −30% | −1,41 [−2,52; −0,39] | 0,05% |
| Baixa volatilidade, diário | +24% | −23% | +1% | +0,06 [−0,95; +1,16] | 0,18% |
| Reversão, diário | +12% | −48% | −37% | −1,71 [−2,68; −0,59] | 0,04% |
| Combinado, semanal | +13% | −16% | −3% | −0,13 [−1,15; +1,15] | 0,08% |
| Aleatório (controlo) | +12% | −50% | −38% | −2,64 | — |

- **Nenhuma passa.** A informação do scan existe, mas é menor que o custo de a explorar: a reversão muda todos os dias e obriga a rodar a carteira ~500× por ano.
- A baixa volatilidade é a única com bruto acima do ruído (+24%/ano), mas perde 27% em 2026, a mesma fraqueza que o IC recente já mostrava.
- Semanal corta os custos, mas a perna long (moedas menos voláteis, com mais nocional) paga ~10%/ano de funding.
- O período trancado não foi usado: não havia configuração que o merecesse.
- **Lição:** IC de 3–5 não é edge com custos de 0,17% e sinais diários. Próximas frentes: horizontes de 3–7 dias (pouca rotação), prémios estruturais (carry de funding) e custo de execução (ordens limite).

**Tendência e momentum a 3–7 dias, com regime (21/12; pré-registo em `docs/preregisto-tendencia-regime.md`, relatório em `docs/backtest-tendencia-regime-2026-12-21.md`).** Descoberta alargada a jul/2020 para incluir o bear de 2022.

| Configuração | Líquido/ano (1×) | Sharpe [IC 95%] | 2022 | Veredicto |
|---|---:|---:|---:|---|
| Momentum entre moedas, semanal (`xsm-w`) | +34% | +1,09 [+0,32; +1,82] | +22% | passa os 5 gates (melhor de 8: falta o período trancado) |
| Tendência de cada moeda, semanal (`tsm-w`, principal) | +33% | +0,56 [−0,18; +1,33] | +47% | nível intermédio: candidata a paper |
| Tendência, só long | +33% | +0,75 [−0,11; +1,51] | — | — |
| Comprar e segurar BTC | +40% | +0,69 [−0,10; +1,54] | — | referência |
| Top 50 sem fazer nada | +35% | +0,42 [−0,39; +1,20] | — | referência |
| Direção aleatória (37 sementes) | — | média −0,27, máximo +0,25 | — | controlo |

- **Primeira candidata real:** o momentum entre moedas roda pouco (64×/ano, custo de equilíbrio 1,2%) e recebe funding. Ganha sobretudo na perna long.
- **A tendência não bate comprar e segurar BTC** e a perna short quase não rende: seguir a tendência para ficar short no bear não acrescentou valor no total.
- **Regime:** só o medo extremo (Fear & Greed < 25) se distingue do ruído: semanas seguintes negativas (BTC −1,3%, altcoins −2,6%), em 8 episódios. Juros e liquidez vão no sentido esperado, sem prova. Dólar e VIX: nada.

**Período trancado do `xsm-w` (21/12; critério escrito antes, relatório em `docs/backtest-xsm-trancado-2026-12-21.md`).** Corrida única em jun–nov/2026:

| | Descoberta | Trancado |
|---|---:|---:|
| Bruto/ano | +33,7% | +5,6% |
| Líquido/ano com custos base (0,17%) | +33,6% | +2,9% |
| Líquido/ano com custos conservadores (0,30%) | +29,5% | −1,6% |
| Sharpe [IC 95%] | +1,09 [+0,32; +1,82] | +0,13 [−2,05; +2,29] |

- **Falha no critério T2** (líquido conservador > 0).
- Ficou plano enquanto o mercado caiu 37%/ano: a perna short ganhou, a long perdeu.
- Era a melhor de 8 configurações. O padrão é o enviesamento de escolha.
- Com um Sharpe real de 1,09, há ~22% de probabilidade de 6 meses negativos, por isso o teste não prova que não funciona. Mas não confirma.
- **Consequência fixada antes:** paper trading, dinheiro real fechado até 6 meses de paper positivo, sem alavancagem.
- Antes de abrir, o universo foi corrigido: até 20 dos 50 membros em jun–nov/2026 eram ações e ETFs tokenizados (perpétuos TradFi da Binance). Passaram a ser excluídos a partir de dez/2025, e o universo da descoberta não muda.

**Cascade Fade (21/12; pré-registo `docs/preregisto-cascade-fade.md`, relatório `docs/backtest-cascade-fade-2026-12-21.md`).** Vela de 15 min extrema, com volume alto e OI a cair, entrada contra ela com ordem limite. 20 moedas, 2022 → nov/2025.
- Bruto zero em todas as 7 variantes (−0,015 a 0,000 R).
- A principal fica em −0,149 R [−0,178; −0,123] em 11 674 trades. Tem 0 de 16 trimestres positivos e leva a conta a zero.
- A pista do scan (+0,117 R em 142 eventos) era ruído.

**Rota intradiária fechada (regra de paragem).** f2c, range e Cascade somam mais de 300 mil trades simulados, e nenhuma regra é positiva antes de custos. Em 15 min a 4 h não há direção previsível nestes sinais (preço, volume, OI), e o custo (0,04–0,17% ida e volta) é uma fração grande do movimento típico (0,2–0,8%).

**Paper trading (desde 21/12).**
- `cs-paper` marca `xsm-w` e `tsm-w` todos os dias às 00:07 UTC, com preços e funding da Bybit, rebalanceamento semanal e custos de 0,17%.
- A regra de pesos é partilhada com o backtest.
- Universo: top 50 com ≥ 10 M$/dia na Bybit (41 moedas no 1.º dia).
- Aparece no Lab.

## 7. Perguntas para outras IAs

1. Com dados de futuros perpétuos (funding, OI, rácio long/short, liquidações), que hipóteses têm **evidência publicada** de edge depois de custos em 15 min a 24 h? O que já foi arbitrado?
2. Uma estratégia de reversão em extremos de funding/OI faz sentido em 2025–2026, ou o mercado já a absorveu?
3. Com custos de ~0,17% ida e volta, que horizonte e que alvo (R) tornam um edge pequeno viável? É melhor um TP mais longe e menos acerto?
4. Como lidar com a correlação entre moedas: um sinal por mercado, *cross-sectional ranking* (long os mais fortes, short os mais fracos), ou neutralizar o beta do BTC?
5. Quantos trades independentes são precisos para distinguir um edge de +0,1 R de zero com confiança razoável?
6. Que métodos de validação evitam enganar-nos: walk-forward, combinatorial purged CV, deflated Sharpe? O que é mínimo para um projeto pessoal?
7. Vale mais um sistema de sinais discretos (este) ou um sistema sistemático contínuo, por exemplo *trend following* diário com volatilidade-alvo, que tem décadas de evidência?
8. Que riscos operacionais faltam: falhas da exchange, *slippage* em eventos, funding pago enquanto se segura a posição, liquidação com alavancagem?

## 8. Registo de decisões (resumo)

- **Liquidez e stop:** stop máximo 4% e liquidez ≥ 20 M$, depois 15 M$. Mais tarde passou-se a uma **lista fixa de 20 moedas** por volume a 30 dias, isenta do filtro de liquidez.
- **Modo e cron:** passagem para o modo balanced sem recalibração; cron ligado de 15 em 15 min.
- **Excluídos:** instrumentos não-cripto (ouro tokenizado, *stablecoins*).
- **App:** registo de falhas por corrida; separador "Análise" com funil, diagnóstico de rejeições e simulador de limites.
- **Confiança:** confirmado que a confiança ≈ score ÷ 10.
- **20/12:** dono do projeto sem convicção na estratégia. Decisão de construir o backtester antes de mais alterações ao motor. O bot continua a recolher dados em segundo plano.
- **20/12 (noite):**
  - Auditoria do sistema em `docs/auditoria-2026-12.md`. A falha principal é o bot ao vivo decidir com a vela de 15 min ainda aberta, o que enfraquece os sinais de volume e explica parte dos poucos sinais.
  - O motor f2c fica **congelado** como referência rejeitada.
  - A investigação passa para o laboratório, que agora tem entrada na abertura seguinte, três cenários de custo, intervalo por blocos semanais, gates fixos e o commit registado em cada relatório.
  - As hipóteses ficam registadas na tabela `cs_hypotheses` e aparecem no separador Análise.
- **20/12 (fim da noite):**
  - Feature Engine e scan de features no laboratório; universo point-in-time no backtest e `cs-universe` ao vivo (cron de 6 em 6 h, cartão no separador Análise).
  - Hipóteses novas no registo: baixa volatilidade entre moedas, reversão entre moedas e tradfi ao fim de semana. Próximo teste: carteira long/short neutra ao mercado, com custos e funding.
  - As 20 moedas fixas ficam como referência; a investigação passa a usar o universo dinâmico.
- **21/12:** backtest pré-registado da carteira long/short (baixa volatilidade + reversão): nenhuma das 8 configurações passa depois de custos; `lowvol-xs` e `reversal-xs` rejeitadas, período trancado intacto. O separador Análise passa a mostrar o caminho da investigação, o último backtest e o scan de features.
- **21/12:** backtest pré-registado de tendência e momentum a 3–7 dias (2020–2026) com regime macro: `xsmom` e `trend` passam a candidatas (gate 1). Proposta: período trancado uma vez em `xsm-w` e paper trading das duas. Criado o nível intermédio "candidata a paper" (antes de correr). O separador passa a chamar-se Laboratório (Lab na barra): resumo, mercado de hoje e uma linha por estratégia.
- **21/12 (noite): recalibração para intradiário com alavancagem** (requisito do João): trades maioritariamente intradiários, futuros das 20 moedas do núcleo, long e short, alavancagem 5–25×. Ver `docs/estrategia-intradiaria.md`.
  - Medido: o movimento mediano a 1 h é 0,37% e a 15 min 0,19%; o custo taker com slippage (~0,17% ida e volta) come 46% e 90% disso. Intradiário só com horizontes de 1–12 h, entradas maker ou trades seletivos.
  - A alavancagem da exchange (5–25×) separa-se da exposição real (risco por trade / distância do stop). Regra: stop a menos de metade da distância até à liquidação (a 25× liquida-se a −3,5%, por isso o stop fica ≤ ~1,7%).
  - Laboratório atualizado: custos maker/taker por lado, entrada por ordem limite que só enche se o preço passar o limite, liquidação em margem isolada, cenários de comissões. Gates intradiários I1–I6 fixados antes de correr.
  - As carteiras semanais (`xsm-w`, `tsm-w`) ficam fora do perfil; a proposta é deixá-las em paper como referência.
- **21/12 (madrugada): range trading 15 min / 3 min rejeitado** (pré-registo `docs/preregisto-range-3m.md`, relatório `docs/backtest-range-3m-2026-12-21.md`). Suportes e resistências por pivôs de 15 min, entrada em 3 min (toque, rejeição, furo e recuperação), stop 0,4–1,5%, alvo com ganho/risco ≥ 2; 20 moedas, jan 2023 → mai 2026, ~190 mil trades simulados no total (somando as 14 variantes).
  - O bruto é ~0 R em todas as 14 variantes (incluindo a rutura), e o líquido fica entre −0,24 e −0,38 R. Os custos, com stops curtos, valem 0,23–0,38 R por trade.
  - O resultado é negativo em todos os anos e em todas as moedas. Com 1% de risco, a conta vai a zero em ~15 meses. Período trancado intacto.
  - O histórico manual do João na Bybit (10 trades desde 3 dez) não serve de prova: −4342 $, 97% num APT long aguentado até −40%.
- **21/12 (noite): período trancado e Cascade Fade.**
  - `xsm-w` falha o período trancado (T2: −1,6%/ano com custos conservadores) e vai para paper com `tsm-w`. Dinheiro real fechado até 6 meses de paper positivo.
  - Cascade Fade rejeitado, e a regra de paragem fecha a rota intradiária.
  - Paper trading ao vivo (`cs-paper`, tabelas `cs_paper_marks` e `cs_paper_positions`) e cartão no Lab.
- **22/12: BTC intradiário com níveis fechado; lançado o gestor de risco.**
  - Quatro estudos no BTC (eventos, ML v1, níveis com stop colado v2, entrada com confirmação v3) dão bruto ≈ 0 por trade. A v3 dá −0,07 R antes de custos, igual com níveis reais e falsos. Os custos só decidem quanto se perde. Período trancado (jun–nov 2026) intacto.
  - Consequência: deixa de haver investigação intradiária com velas e níveis no BTC (regra de paragem pré-registada).
  - Gestor de risco e disciplina (`am-risk`, cron de 5 min, tabela `am_risk_checks`, regras em `am_settings.risk_rules`). Lê a conta principal da Bybit e verifica: stop presente, risco ≤ 1 R (20 USDT), perda do dia ≤ 3 R, da semana ≤ 6 R, ≤ 6 trades por dia, ≤ 2 posições e pausa de 60 min depois de 2 perdas seguidas. Avisa no telemóvel quando aparece uma violação nova. Só lê: não abre nem fecha ordens.
  - No Lab: cartão do gestor com os trades reais dos últimos 30 dias em R, e calculadora de posição. O tamanho sai do stop, com comissões: com 1000 USDT e 20 USDT de risco nunca é preciso mais de ~15×, e um stop de 0,05% deixa ~70% da perda em comissões.
- **23/12: v4 (reação no nível com OI, fluxo e livro, entradas 3/5 min) e v5 (quem está a comprar: spot, Coinbase, basis, funding) rejeitados.**
  - Dados novos do arquivo público da Binance: `metrics` (OI a 5 min, rácios long/short) e `bookDepth` (profundidade a ±1–5% a cada ~30 s) desde 2023; spot BTCUSDT; índice de prémio; funding. Também Coinbase BTC-USD a 1 min. O histórico de livro **existe**; não é preciso esperar por um coletor para testar a minutos.
  - v4: melhor variante −0,13 R/trade. O modelo ordena, mas o bruto das entradas escolhidas é +0,025 R. Níveis falsos = reais. Alargar o stop até ×3 com o mesmo risco em euros deixa o bruto constante (+0,05 R) e só dilui os custos (−0,02 R). O stop apertado não captura vantagem nenhuma.
  - v5: correlações de ordem estáveis em 7/7 semestres (reversão 1–4 h, desequilíbrio do livro +0,05, OI a 24 h −0,04), mas a diferença média é de poucos bps. O modelo fica entre −0,06 e −0,09 R, e as variáveis novas pioram face ao só preço.
  - Sazonalidade: 22–23 h UTC rejeitada no teste independente 2020–2022 (t = 0,96). 21–23 h fica como candidato só para paper (t = 2,65 fora da amostra, mas era secundário).
  - Saldo: 13 hipóteses intradiárias no BTC, bruto ≈ 0 com toda a informação pública a 1 min/5 min/30 s. O que falta testar tem outra natureza: dados de negócio a negócio (`aggTrades`), dados próprios da Bybit, ou horizontes mais longos.

### 24/12/2026 — Estratégia v6, zonas e liquidez (conhecimento Litterio), 167 moedas
- **v6.0, 1 h:** −0,23 R. As zonas não preveem a direção: o retorno a 24 h depois do gatilho é zero.
- **v6.1, 4H:** −0,11 R. Os custos caíram, mas o bruto continua ≈ 0.
- **v6.2, mais confirmação:** a melhor variante dá +0,06 R, com IC a cruzar zero.
- **Teste da deriva:** um short numa hora ao acaso dá o mesmo que a estratégia. O ganho é a queda das altcoins, não as zonas.
- **Lição:** comparar sempre com o mesmo lado numa hora ao acaso, não só com a direção sorteada. Num mercado com deriva, a direção sorteada favorece qualquer estratégia que shorte mais.
- Detalhe em `docs/estrategia-zonas-v6.md`.
- **Continuação, 24/12:**
  - **Ouro:** PAXG, validado contra o perpétuo XAU (correlação 0,988). Perde −0,4 a −0,6 R por trade.
  - **Order flow real:** velas de 1 min com volume agressor, ou seja, CVD exato por minuto. Absorção, CVD, retoma e queda do OI não separam nada: os decis são planos.
  - **Comparação por regime:** a estratégia perde para a hora ao acaso com as altcoins a subir e a descer.
  - **Família «reação a níveis» fechada:** seis estudos, v2 a v6.
  - **Correção no motor:** o alvo e os limites da zona passam a ser fotografados no momento do gatilho.
  - **Regra nova:** comparar sempre com o mesmo trade numa hora ao acaso e separar por regime.

### 24/12/2026 — Auditoria do momentum entre moedas (xsm-w) e teste independente 2018–2020

Detalhe em `docs/auditoria-xsm.md`.
- **O controlo aleatório antigo enganava:** `random-ts-w` era uma única semente com outra construção. Com 100 carteiras aleatórias da mesma construção, o xsm-w (Sharpe 1,09) bate todas (máximo 0,72). A perna long sozinha bate as 100 long aleatórias.
- **A perna short não seleciona:** vive do funding recebido (+11,6%/ano).
- **O período trancado de 6 meses não tinha poder:** com Sharpe verdadeiro 1,09, o gate «IC acima de zero» passava em 12% dos casos. A rejeição foi correta pela regra, mas não informa.
- **Teste independente pré-registado (Binance spot 2018-01 → 2020-06, custos 0,30%):** Sharpe +1,00, +29%/ano, percentil 97 face ao acaso. **Veredicto: confirma.** Todos os horizontes de 1 a 28 dias deram positivo. Limitações: universo pequeno (mediana de 15 moedas), short teórico, sem funding.
- **Regra nova:** antes de fixar um gate, calcular a probabilidade de passar com o edge esperado. Um teste com menos de ~40% de poder não decide nada.
- A regra «6 meses de paper positivo» separa mal: passa em 78% dos casos com edge e em 50% sem edge.

### 24/12/2026 — Reteste: deixámos edge para trás? (`docs/reteste-2026-12-24.md`)
- **Erros que podiam puxar para baixo:**
  - o controlo com uma só semente: revisto;
  - o período trancado curto: revisto;
  - a regra «stop primeiro»: afeta só 0,2–0,5% dos stops, sem efeito.
- **Nenhuma estratégia rejeitada tinha edge escondido.** A baixa volatilidade (percentil 98 na descoberta) dá negativo em 2018–2020.
- **Só dois sinais passam nas duas amostras face ao acaso:** momentum entre moedas (`xsm-w`) e tendência a 3 dias (`tsm-3d`). A correlação entre eles é de 0,2.
- A zona de tolerância baixa a rotação sem perder Sharpe. O carry de funding sozinho não seleciona (bruto zero).
