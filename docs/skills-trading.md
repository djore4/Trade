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
