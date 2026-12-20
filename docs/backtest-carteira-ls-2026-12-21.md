# Carteiras long/short entre moedas

Período **2023-01-01 → 2026-05-31** · universo point-in-time Binance (uv-bn-2026.12.20-v1: top 50, mediana 30 d ≥ 20 M$, idade ≥ 60 d, revisto à segunda-feira) · 297 moedas diferentes ao longo do período · 50–50 membros por semana
Gerado 2026-12-20 22:07 UTC · commit `19aeb1d + alterações locais` · `deno run -A backtest/portfolio/run.ts `

> **Pré-registo:** `docs/preregisto-carteira-ls.md` (configurações e gates fixados antes de correr). Retornos sem alavancagem (exposição bruta 1×: 50% long, 50% short em nocional médio). Sharpe não depende da alavancagem; a pior queda é medida com a carteira escalada para 15% de volatilidade anual. Intervalos por bootstrap de blocos semanais.

## 1. Todas as configurações (custos base 0,17% ida e volta)

| Configuração | Bruto/ano | Custos/ano | Funding/ano | **Líquido/ano** | Sharpe líquido [IC 95%] | Líquido c/ 0,30% | β BTC | Rotação/ano | Custo de equilíbrio | Trim. positivos | Pior queda (15% vol) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `combo-d-ivol` (principal) | +15,4% | −41,9% | −3,0% | **−29,6%** | −1,41 [−2,52; −0,39] | −61,6% | +0,14 | 493× | 0,05% | 21% | 54% |
| `lowvol-d-ivol` | +24,2% | −17,2% | −5,7% | **+1,2%** | +0,06 [−0,95; +1,16] | −11,9% | +0,20 | 203× | 0,18% | 43% | 28% |
| `reversal-d-ivol` | +11,6% | −49,2% | +1,0% | **−36,7%** | −1,71 [−2,68; −0,59] | −74,3% | −0,02 | 579× | 0,04% | 29% | 60% |
| `combo-w-ivol` | +13,1% | −6,4% | −9,9% | **−3,2%** | −0,13 [−1,15; +1,15] | −8,1% | +0,11 | 75× | 0,08% | 50% | 40% |
| `lowvol-w-ivol` | +12,5% | −3,6% | −10,7% | **−1,9%** | −0,07 [−1,13; +1,19] | −4,6% | +0,21 | 42× | 0,08% | 43% | 36% |
| `combo-d-eq` | +2,4% | −41,7% | −8,0% | **−47,3%** | −1,50 [−2,46; −0,44] | −79,2% | −0,14 | 491× | nenhum | 21% | 55% |
| `combo-d-ivol-buf` | +11,0% | −30,6% | −2,7% | **−22,3%** | −1,21 [−2,20; −0,19] | −45,7% | +0,13 | 360× | 0,05% | 21% | 50% |
| `random-d-ivol` (controlo) | +11,5% | −50,2% | +0,4% | **−38,3%** | −2,64 [−3,73; −1,53] | −76,7% | −0,01 | 591× | 0,04% | 7% | 77% |

Rotação/ano = nocional transacionado por ano em múltiplos da equity. Com 0,17% ida e volta, cada 100× de rotação custa 8,5% ao ano. **Custo de equilíbrio** = custo ida e volta a que o líquido seria zero (bruto − funding = custos). Abaixo de 0,08% só com ordens limite e quase sem slippage. Nota: com volatilidade de ~21%/ano e 3,4 anos, o erro-padrão do retorno anual é ~11 pontos; diferenças de bruto menores que isso são ruído (vê o controlo aleatório).

## 2. `combo-d-ivol` — configuração principal

**Gates** (custos base):

| Gate | Critério | Valor | |
|---|---|---:|:---:|
| G1 | Sharpe líquido com IC 95% acima de zero | −1,41 [−2,52; −0,39] | ❌ |
| G2 | Retorno anual positivo com custos conservadores | −61,6% | ❌ |
| G3 | ≥ 3 anos positivos e ≥ 60% dos trimestres | 0/4 anos · 21% trimestres | ❌ |
| G4 | |β| ao BTC ≤ 0,3 | +0,14 | ✅ |
| G5 | Pior queda ≤ 25% a 15% de volatilidade (provisório) | +54% | ❌ |

**Por cenário de custos:**

| Cenário | Custo ida e volta | Líquido/ano | Sharpe [IC 95%] |
|---|---:|---:|---:|
| otimista | 0,08% | −7,4% | −0,35 [−1,38; +0,67] |
| base | 0,17% | −29,6% | −1,41 [−2,52; −0,39] |
| conservador | 0,30% | −61,6% | −2,95 [−4,11; −1,88] |

**Por ano** (líquido, custos base, sem alavancagem):

| 2023 | 2024 | 2025 | 2026 |
|---:|---:|---:|---:|
| −25,1% | −28,7% | −14,9% | −32,4% |

**Por trimestre:**

| 2023-T1 | 2023-T2 | 2023-T3 | 2023-T4 | 2024-T1 | 2024-T2 | 2024-T3 | 2024-T4 | 2025-T1 | 2025-T2 | 2025-T3 | 2025-T4 | 2026-T1 | 2026-T2 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| −6,8% | −11,9% | −6,3% | −0,0% | +4,2% | −32,8% | −15,3% | +15,3% | −7,9% | +4,8% | −7,6% | −4,2% | −16,5% | −15,9% |

**Pernas** (bruto, por ano): long +3,0% · short +12,4%. Alavancagem para 15% de vol: 0,7× · volatilidade anual sem alavancagem 21,0%.

## 3. `lowvol-d-ivol` — a melhor na descoberta (escolhida depois de ver: só conta no período trancado)

**Gates** (custos base):

| Gate | Critério | Valor | |
|---|---|---:|:---:|
| G1 | Sharpe líquido com IC 95% acima de zero | +0,06 [−0,95; +1,16] | ❌ |
| G2 | Retorno anual positivo com custos conservadores | −11,9% | ❌ |
| G3 | ≥ 3 anos positivos e ≥ 60% dos trimestres | 3/4 anos · 43% trimestres | ❌ |
| G4 | |β| ao BTC ≤ 0,3 | +0,20 | ✅ |
| G5 | Pior queda ≤ 25% a 15% de volatilidade (provisório) | +28% | ❌ |

**Por cenário de custos:**

| Cenário | Custo ida e volta | Líquido/ano | Sharpe [IC 95%] |
|---|---:|---:|---:|
| otimista | 0,08% | +10,4% | +0,47 [−0,54; +1,59] |
| base | 0,17% | +1,2% | +0,06 [−0,95; +1,16] |
| conservador | 0,30% | −11,9% | −0,55 [−1,54; +0,60] |

**Por ano** (líquido, custos base, sem alavancagem):

| 2023 | 2024 | 2025 | 2026 |
|---:|---:|---:|---:|
| +2,2% | +28,2% | +0,9% | −27,0% |

**Por trimestre:**

| 2023-T1 | 2023-T2 | 2023-T3 | 2023-T4 | 2024-T1 | 2024-T2 | 2024-T3 | 2024-T4 | 2025-T1 | 2025-T2 | 2025-T3 | 2025-T4 | 2026-T1 | 2026-T2 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| −0,8% | −0,4% | −3,1% | +6,6% | +22,1% | −8,2% | −17,1% | +31,3% | +7,8% | +0,4% | +0,9% | −8,3% | −22,4% | −4,6% |

**Pernas** (bruto, por ano): long +26,9% · short −2,7%. Alavancagem para 15% de vol: 0,7× · volatilidade anual sem alavancagem 21,8%.
