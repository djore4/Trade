# Estudo v3 — entrada com confirmação depois da varridela, BTC (descoberta, 2024-01_2026-05)

Regras fixadas antes de correr em `docs/estudo-confirmacao-btc.md`.

## Veredicto

**Não passa.** 1. ≥ 200 trades: não · 2. intervalo a 99% acima de 0: não · 3. ≥ 60% dos trimestres positivos: não · 4. reais melhores do que falsos: não

## Sem modelo: todas as confirmações fora da amostra (8075 reais, 11400 falsas)

| Variante | Trades | R médio (reais) | Stop total | Risco mediano | R médio (falsos) |
|---|---|---|---|---|---|
| mercado, folga 0.05%, stop p/ entrada após TP1 | 8075 | -0.327 | 67% | 0.43% | -0.332 |
| mercado, folga 0.05%, stop p/ entrada a meio | 8075 | -0.324 | 76% | 0.43% | -0.322 |
| mercado, folga 0.10%, stop p/ entrada após TP1 | 8075 | -0.292 | 64% | 0.48% | -0.294 |
| mercado, folga 0.10%, stop p/ entrada a meio | 8075 | -0.289 | 74% | 0.48% | -0.285 |
| reteste, folga 0.05%, stop p/ entrada após TP1 | 6283 | -0.361 | 76% | 0.28% | -0.367 |
| reteste, folga 0.05%, stop p/ entrada a meio | 6283 | -0.352 | 81% | 0.28% | -0.360 |
| reteste, folga 0.10%, stop p/ entrada após TP1 | 6283 | -0.300 | 72% | 0.33% | -0.309 |
| reteste, folga 0.10%, stop p/ entrada a meio | 6283 | -0.295 | 79% | 0.33% | -0.302 |

## Com modelo: política principal (variante com maior R previsto, entra se ≥ 0,10)

| | Níveis reais | Níveis falsos |
|---|---|---|
| Trades | 173 | 403 |
| Por semana | 1.4 | 3.2 |
| R médio líquido | -0.332 | -0.200 |
| Intervalo a 99% (inferior) | -0.513 | -0.370 |
| Intervalo a 99% (superior) | -0.125 | -0.009 |
| Trades a ganhar | 23% | 26% |
| Stop total | 77% | 74% |
| Trimestres positivos | 11% | 0% |
| € por mês (€1000, €20 por R) | -46 | -85 |
| Pior mês (€) | -511 | -532 |
| Alavancagem mediana | 3× | 3× |

R médio por trimestre (reais): 2024Q1 -0.368, 2024Q2 -0.453, 2024Q3 -0.403, 2024Q4 -0.024, 2025Q1 -0.441, 2025Q2 +0.423, 2025Q3 -0.194, 2025Q4 -0.127, 2026Q2 -0.329

## Variáveis que o modelo mais usou

| Variável | Peso |
|---|---|
| sw_depth | 9.7% |
| risk_mkt | 5.0% |
| rr | 3.5% |
| tp1_d | 2.3% |
| tp2_d | 2.2% |
| x_top_ls | 1.9% |
| imb_15 | 1.9% |
| rv_15 | 1.8% |
| sw_dur | 1.8% |
| x_vix | 1.7% |
| x_upwick | 1.5% |
| hour | 1.4% |
| x_xs_rank_24h | 1.4% |
| app_15 | 1.4% |
| dist_lv | 1.3% |

Correu em 93 s.
