# Skills de trading (agiprolabs/claude-trading-skills)

Adicionadas a 27 dez 2026 em `.claude/skills/`. Origem: o zip `claude-trading-skills-main` (repositório agiprolabs/claude-trading-skills, licença MIT, cópia em `.claude/skills/LICENSE-agiprolabs.md`). O pacote tem 68 skills. Entraram 17 e ficaram 51 de fora.

O que é diferente do marketplace tradermonty já registado em `.claude/settings.json`: esse é focado em ações dos EUA. Este é cripto, mas muito Solana/DEX.

## As 17 que entraram e para que servem aqui

| Skill | Uso neste projeto |
|---|---|
| walk-forward-validation | Validar qualquer regra nova sem sobreajuste: janelas rolantes, purga, CPCV, deflated Sharpe. É a mais importante. |
| strategy-framework | Modelo de pré-registo de estratégias: entrada, saída, tamanho e risco escritos antes do teste. |
| exit-strategies | Saídas parciais, stop na entrada, trailing, saída por tempo (o problema central dos exemplos do simulador). |
| trade-journal | Diário e deteção de padrões de comportamento nos exemplos do simulador. |
| kelly-criterion | Diz se há edge suficiente para arriscar, e quanto, a partir dos trades. |
| position-sizing | Tamanho por risco fixo, ajustado à volatilidade. |
| risk-management | Limites de drawdown e disjuntores (complementa o am-risk). |
| regime-detection | Classificar o mercado (tendência, lateral, volatilidade) para regras que mudam com o regime. |
| volatility-modeling | ATR, GARCH, EWMA: stops dimensionados à volatilidade. |
| mean-reversion | Hurst, meia-vida, z-score: testar se o ressalto em suporte/resistência tem base estatística. |
| signal-classification | Classificadores (XGBoost/LightGBM) com walk-forward e SHAP: a caixa negra autorizada. |
| feature-engineering | Construção de variáveis para esses modelos. |
| market-microstructure-traditional | Livro de ordens, fluxo, OI e funding em mercados centralizados. |
| ohlcv-processing | Reamostragem, falhas e anomalias nas velas. |
| custom-indicators | Indicadores cripto: sinais de funding, fluxos. |
| sentiment-analysis | Fear & Greed e sentimento. |
| correlation-analysis | Correlação entre as moedas e com o BTC, por regime. |

## Cuidados

- Vários scripts vão buscar dados à Birdeye (Solana) e o `sentiment_scanner.py` à `fapi.binance.com`. Os dados de cripto deste projeto vêm do get-candles da app e do arquivo público da Binance. A Bybit e a Binance estão bloqueadas a partir do contentor e não se contorna esse bloqueio.
- A metodologia é o que interessa; os exemplos de código são ponto de partida, não verdade testada.
- Execução de ordens continua desligada: nenhuma skill de execução entrou.

## As 51 que ficaram de fora

- Solana, DEX e on-chain (birdeye, helius, solana-rpc, solanatracker, dexscreener, raptor-dex, yellowstone-grpc, shredstream, pumpfun, wallet-profiling, whale-tracking, token-holder-analysis, sybil-detection, copy-trading, liquidity-analysis, market-microstructure, dex-pool-analysis, mev-analysis, slippage-modeling): o projeto opera futuros perpétuos numa corretora centralizada.
- Execução (dex-execution, jito-bundles, solana-tx-building): a execução está desligada.
- Mercados de previsão (kalshi ×3, polymarket, prediction-market ×2).
- Impostos e contabilidade (cost-basis, crypto-tax-export, tax-liability, tax-loss-harvesting, wash-sale, regulatory-reporting, trade-accounting): regras dos EUA.
- DeFi e outros (lp-math, impermanent-loss, yield-analysis, defillama-api, token-economics, fixed-income e options-pricing, que são esboços, e cointegration-analysis, que é para pares).
- Ferramentas duplicadas (backtrader, vectorbt, pandas-ta, ta-lib, trading-visualization, portfolio-analytics, coingecko-api, rl-execution): os motores de backtest e os indicadores do projeto já existem em JS/TS.

## forward-test-designer (tradermonty/claude-trading-skills)

Adicionada a 1 jan 2027, copiada do commit `6a81026f` (licença MIT, cópia em `.claude/skills/LICENSE-tradermonty.md`). Os scripts são iguais aos originais. Só mudaram os textos que remetiam para skills que não temos.

**Para que serve aqui:** antes de começar um teste ao vivo, diz quantas semanas são precisas para distinguir edge de sorte, e fixa as regras de paragem. Depois revê os registos contra esse plano.

**Verificação:** os 114 testes do autor passam. A potência coincide com a da distribuição t não central do SciPy e com a tabela da secção 3 de `docs/auditoria-xsm.md`.

**Aplicada ao paper do `xsm-w`** (um retorno por semana, teste unilateral a 5%, uma só estratégia, retornos normais e independentes):

| Sharpe verdadeiro | Potência em 6 meses | Anos para 80% de potência |
|---:|---:|---:|
| 0,5 | 10% | 24,8 |
| 1,09 | 19% | 5,2 |
| 1,5 | 27% | 2,8 |

Com correção para as três carteiras em paper, o Sharpe 1,09 pede 7,5 anos. O paper até 21/06/2027 serve para apanhar avarias e quedas anormais; não prova edge sozinho. O plano sai marcado `RETROSPECTIVE`, porque o paper começou a 21/12/2026. A regra em vigor não foi alterada.

**Cuidados:**
- Assume retornos normais e acontecimentos independentes. Com perdas raras e grandes, os falsos alarmes sobem muito.
- Para trades que se sobrepõem ou seguem o mesmo movimento do BTC, contar o grupo como um só acontecimento.

**O que ficou de fora do mesmo repositório:**
- `trading-strategy-auditor`: pesado e repete o que já temos (walk-forward, pré-registo, gates).
- `strategy-research-journal`: os pré-registos e relatórios em `docs/` já cumprem essa função.
- `lookahead-bias-tester`: os motores já têm testes que mudam o futuro e confirmam que o passado não muda.
- O resto é sobretudo para ações e opções dos EUA.

## Correção ao Deflated Sharpe (1 jan 2027)

O `overfit_detector.py` da skill `walk-forward-validation` comparava o Sharpe por período com um máximo esperado em erros-padrão, sem o converter. Com 8 variantes e 2160 dias exigia um Sharpe anual de 27,9. O valor certo é 0,60, e uma simulação de 1500 repetições dá 0,59. Na prática, rejeitava tudo.

- **Impacto nos resultados anteriores:** nenhum. O código do projeto nunca usou esta função; os vereditos vêm de intervalos por bootstrap, gates e carteiras aleatórias.
- **Valor corrigido para o `xsm-w`** (Sharpe 1,09 na descoberta, 2160 dias, retornos normais): 0,88 com as 8 configurações do pré-registo e 0,80 com 17 tentativas. Fica abaixo de 0,95: a descoberta sozinha não chega como prova. O argumento mais forte continua a ser a amostra independente de 2018–2020.
- É uma aproximação: as configurações são correlacionadas, e as séries diárias não estão no repositório para medir assimetria e caudas.
