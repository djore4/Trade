# Tendência a 3–7 dias e regime de mercado

Período **2020-07-01 → 2026-05-31** · universo point-in-time Binance (uv-bn-2026.12.20-v1: top 50, mediana 30 d ≥ 20 M$, idade ≥ 60 d, revisto à segunda-feira) · 328 moedas diferentes ao longo do período · 8–50 membros por semana
Gerado 2026-12-20 22:52 UTC · commit `4eb73b3 + alterações locais` · `deno run -A backtest/trend/run.ts `

> **Pré-registo:** `docs/preregisto-tendencia-regime.md`. Exposição bruta 1× (sem alavancagem); o Sharpe não depende disso. A pior queda é medida com a estratégia escalada para 15% de volatilidade anual. Intervalos por bootstrap de blocos semanais.

## 1. Todas as configurações (custos base 0,17% ida e volta)

| Configuração | Bruto/ano | Custos/ano | Funding/ano | **Líquido/ano** | Sharpe líquido [IC 95%] | Líquido c/ 0,30% | β BTC | Rotação/ano | Custo de equilíbrio | Trim. positivos | Pior queda (15% vol) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `tsm-w` (principal) | +42,8% | −3,8% | −5,6% | **+33,4%** | +0,56 [−0,18; +1,33] | +30,6% | −0,24 | 44× | 1,68% | 46% | 20% |
| `tsm-3d` | +48,5% | −5,6% | −7,0% | **+35,9%** | +0,57 [−0,18; +1,30] | +31,6% | −0,26 | 66× | 1,25% | 71% | 15% |
| `tsm-w-long` | +41,6% | −1,7% | −7,2% | **+32,7%** | +0,75 [−0,11; +1,51] | +31,4% | +0,45 | 20× | 3,43% | 58% | 19% |
| `xsm-w` | +33,7% | −5,5% | +5,4% | **+33,6%** | +1,09 [+0,32; +1,82] | +29,5% | −0,12 | 64× | 1,22% | 75% | 16% |
| `btc-tsm-w` | +16,1% | −3,0% | −6,2% | **+6,8%** | +0,12 [−0,77; +0,97] | +4,5% | +0,03 | 35× | 0,56% | 46% | 40% |
| `hold-w` (referência) | +44,7% | −1,3% | −8,5% | **+35,0%** | +0,42 [−0,39; +1,20] | +34,0% | +1,15 | 15× | 4,78% | 63% | 24% |
| `btc-hold` (referência) | +52,0% | −0,0% | −11,8% | **+40,2%** | +0,69 [−0,10; +1,54] | +40,2% | +1,00 | 0× | 274,73% | 67% | 29% |
| `random-ts-w` (controlo) | +21,5% | −5,1% | +0,2% | **+16,6%** | +0,91 [+0,10; +1,63] | +12,7% | +0,02 | 60× | 0,72% | 58% | 24% |

Sem alavancagem, as estratégias direcionais têm a volatilidade do mercado (60–80%/ano): compara pelo **Sharpe**, não pelo retorno. `tsm-w-long` fica em dinheiro nas moedas em queda (exposição média < 1×). `xsm-w` é neutra ao mercado (long 20% com mais tendência, short 20% com menos).

## 2. `tsm-w` — configuração principal

**Gates** (custos base):

| Gate | Critério | Valor | |
|---|---|---:|:---:|
| G1 | Sharpe líquido com IC 95% acima de zero | +0,56 [−0,18; +1,33] | ❌ |
| G2 | Retorno anual positivo com custos conservadores (0,30%) | +30,6% | ✅ |
| G3 | ≥ 60% dos anos positivos e positivo em 2022 (ano de queda) | 5/7 anos · 2022 +47,5% | ✅ |
| G4 | Sharpe acima do mercado sem fazer nada (hold-w) | +0,56 vs +0,42 | ✅ |
| G5 | Pior queda ≤ 25% a 15% de volatilidade (provisório) | +20% | ✅ |

**Veredicto:** candidata a paper trading (nível intermédio: falha o IC, mas o resto aguenta)

**Por cenário de custos:**

| Cenário | Custo ida e volta | Líquido/ano | Sharpe [IC 95%] |
|---|---:|---:|---:|
| otimista | 0,08% | +35,4% | +0,59 [−0,15; +1,36] |
| base | 0,17% | +33,4% | +0,56 [−0,18; +1,33] |
| conservador | 0,30% | +30,6% | +0,51 [−0,23; +1,29] |

**Por ano** (líquido, custos base, sem alavancagem; 2020 e 2026 são parciais):

| 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
|---:|---:|---:|---:|---:|---:|---:|
| +8,7% | +132,4% | +47,5% | +11,8% | −40,4% | +49,9% | −11,9% |

**Por trimestre:**

| 2020-T3 | 2020-T4 | 2021-T1 | 2021-T2 | 2021-T3 | 2021-T4 | 2022-T1 | 2022-T2 | 2022-T3 | 2022-T4 | 2023-T1 | 2023-T2 | 2023-T3 | 2023-T4 | 2024-T1 | 2024-T2 | 2024-T3 | 2024-T4 | 2025-T1 | 2025-T2 | 2025-T3 | 2025-T4 | 2026-T1 | 2026-T2 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| −12,1% | +20,8% | +85,0% | +34,7% | +18,0% | −5,3% | −1,9% | +51,4% | −15,2% | +13,3% | −0,6% | −7,7% | +7,7% | +12,4% | −11,1% | −4,5% | −9,0% | −15,8% | +29,4% | +5,2% | −8,9% | +24,2% | −5,9% | −6,0% |

**Pernas** (bruto, por ano): long +41,9% · short +0,9%. Volatilidade anual sem alavancagem 60,2% · alavancagem para 15% de vol 0,25×.

## 3. `xsm-w` — a melhor na descoberta (escolhida depois de ver: só conta no período trancado)

**Gates** (custos base):

| Gate | Critério | Valor | |
|---|---|---:|:---:|
| G1 | Sharpe líquido com IC 95% acima de zero | +1,09 [+0,32; +1,82] | ✅ |
| G2 | Retorno anual positivo com custos conservadores (0,30%) | +29,5% | ✅ |
| G3 | ≥ 60% dos anos positivos e positivo em 2022 (ano de queda) | 6/7 anos · 2022 +21,7% | ✅ |
| G4 | Sharpe acima do mercado sem fazer nada (hold-w) | +1,09 vs +0,42 | ✅ |
| G5 | Pior queda ≤ 25% a 15% de volatilidade (provisório) | +16% | ✅ |

**Veredicto:** passa todos os gates → candidata ao período trancado e a paper trading

**Por cenário de custos:**

| Cenário | Custo ida e volta | Líquido/ano | Sharpe [IC 95%] |
|---|---:|---:|---:|
| otimista | 0,08% | +36,5% | +1,19 [+0,42; +1,91] |
| base | 0,17% | +33,6% | +1,09 [+0,32; +1,82] |
| conservador | 0,30% | +29,5% | +0,96 [+0,19; +1,68] |

**Por ano** (líquido, custos base, sem alavancagem; 2020 e 2026 são parciais):

| 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
|---:|---:|---:|---:|---:|---:|---:|
| +61,3% | +65,8% | +21,7% | −22,1% | +26,1% | +32,9% | +13,4% |

**Por trimestre:**

| 2020-T3 | 2020-T4 | 2021-T1 | 2021-T2 | 2021-T3 | 2021-T4 | 2022-T1 | 2022-T2 | 2022-T3 | 2022-T4 | 2023-T1 | 2023-T2 | 2023-T3 | 2023-T4 | 2024-T1 | 2024-T2 | 2024-T3 | 2024-T4 | 2025-T1 | 2025-T2 | 2025-T3 | 2025-T4 | 2026-T1 | 2026-T2 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| +31,1% | +30,3% | +11,7% | +32,3% | +5,3% | +16,4% | +13,8% | −14,1% | −2,6% | +24,6% | −20,3% | +17,8% | +0,9% | −20,5% | +24,1% | −11,0% | −16,8% | +29,8% | +6,0% | +12,2% | +5,5% | +9,1% | +8,5% | +4,9% |

**Pernas** (bruto, por ano): long +38,1% · short −4,4%. Volatilidade anual sem alavancagem 30,7% · alavancagem para 15% de vol 0,49×.

## 4. Regime de mercado (diagnóstico; nenhum filtro entrou na estratégia)

Fontes: DTWEXBGS (Dólar amplo (Fed, índice nominal), atraso 7 d) · WALCL (Balanço da Fed (M$), atraso 2 d) · WTREGEN (Conta do Tesouro na Fed (mM$), atraso 2 d) · RRPONTSYD (Reverse repo overnight (mM$), atraso 2 d) · DGS2 (Juro do Tesouro a 2 anos (%), atraso 1 d) · VIXCLS (VIX, atraso 1 d) — Fed H.4.1 e H.10, Tesouro dos EUA, CBOE · Fear & Greed (alternative.me, atraso 1 d) · BTC spot diário (Binance)

Cada dia é marcado com o estado conhecido nesse dia (com atraso de publicação). **Episódios** = sequências de ≥ 14 dias seguidos no mesmo estado: é o número de vezes independentes que o regime aconteceu. **BTC/sem.** e **Alts/sem.** = retorno médio nos 7 dias seguintes, amostrado às segundas (sem sobreposição); alts = média simples dos membros do universo sem o BTC. **t** = diferença para as outras semanas, em erros-padrão (|t| < 2 é ruído). As duas últimas colunas são o Sharpe anualizado de `tsm-w` e de `hold-w` nos dias com esse estado.

| Variável | Estado | Dias | Episódios | Semanas | BTC/sem. | t | Alts/sem. | t | `tsm-w` Sharpe | `hold-w` Sharpe |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| BTC vs média de 200 dias | acima | 1297 | 8 | 185 | +1,44% | +1,2 | +0,89% | +0,3 | +1,01 | +0,59 |
| BTC vs média de 200 dias | abaixo | 864 | 8 | 121 | +0,35% | −1,2 | +0,41% | −0,3 | −0,06 | +0,18 |
| Altcoins vs BTC, 28 dias (proxy BTC/TOTAL2) | alts a ganhar | 678 | 17 | 91 | +0,36% | −0,9 | +0,82% | +0,1 | +0,72 | −0,44 |
| Altcoins vs BTC, 28 dias (proxy BTC/TOTAL2) | BTC a ganhar | 1476 | 28 | 215 | +1,28% | +0,9 | +0,65% | −0,1 | +0,45 | +0,84 |
| Dólar amplo, 60 dias | a descer | 1023 | 16 | 145 | +1,25% | +0,5 | +1,02% | +0,4 | +0,32 | +0,50 |
| Dólar amplo, 60 dias | a subir | 1138 | 19 | 161 | +0,79% | −0,5 | +0,41% | −0,4 | +0,75 | +0,35 |
| Liquidez líquida da Fed, 13 semanas | a crescer | 1055 | 16 | 148 | +1,56% | +1,2 | +1,62% | +1,3 | +1,20 | +1,13 |
| Liquidez líquida da Fed, 13 semanas | a encolher | 1106 | 15 | 158 | +0,49% | −1,2 | −0,16% | −1,3 | −0,08 | −0,32 |
| Juro a 2 anos, 90 dias | a descer | 916 | 12 | 129 | +2,03% | +1,9 | +1,54% | +1,0 | +1,16 | +1,13 |
| Juro a 2 anos, 90 dias | a subir | 1245 | 12 | 177 | +0,26% | −1,9 | +0,09% | −1,0 | +0,12 | −0,06 |
| Fear & Greed | medo extremo | 404 | 8 | 55 | −1,26% | −2,5 | −2,56% | −2,2 | +0,01 | −0,25 |
| Fear & Greed | neutro | 1497 | 25 | 214 | +1,09% | +0,2 | +0,90% | +0,4 | +0,34 | +0,57 |
| Fear & Greed | ganância extrema | 260 | 3 | 37 | +3,94% | +1,8 | +4,41% | +1,7 | +2,24 | +0,92 |
| VIX | calmo | 1795 | 19 | 257 | +0,84% | −0,9 | +0,55% | −0,5 | +0,48 | +0,46 |
| VIX | stress | 366 | 8 | 49 | +1,90% | +0,9 | +1,48% | +0,5 | +0,85 | +0,26 |

## 5. Onde estamos hoje

| Variável | Valor | Estado | Nota |
|---|---:|---|---|
| BTC vs média de 200 dias | −33,8% | abaixo | BTC 45742 USDT (fecho 2026-12-18) |
| Altcoins vs BTC, 28 dias | +23,7 pp | alts a ganhar | 49 altcoins do top 50 · fecho de 2026-12-18 |
| Dólar amplo, 60 dias | +2,59% | a subir | conhecido desde 2026-12-18 |
| Liquidez líquida da Fed, 13 semanas | +66 mM$ | a crescer | conhecido desde 2026-12-18 |
| Juro a 2 anos, 90 dias | +0,05 pp | a subir | conhecido desde 2026-12-19 |
| Fear & Greed | 12 | medo extremo | conhecido desde 2026-12-21 |
| VIX | 17,4 | calmo | conhecido desde 2026-12-19 |

Só descreve o estado: nenhum retorno do período trancado foi calculado.

## 6. Adenda (depois de correr): o controlo aleatório e a leitura honesta

**O controlo pré-registado teve sorte.** `random-ts-w` (semente 42) deu Sharpe +0,91, o que não é plausível para direções ao acaso. Para saber se era um erro no motor, corri a mesma configuração com 37 outras sementes (diagnóstico, não seleção):

| Sementes | Média | Mediana | Mínimo | Máximo |
|---|---:|---:|---:|---:|
| 37 sementes (1–30, 41, 43–45, 142, 242, 1042) | −0,27 | −0,29 | −1,03 | +0,25 |

A semente 42 é a mais alta de 38: sorte, não um erro (a perna long apanhou ganhos grandes). A comparação certa é com esta distribuição. O ruído só da composição aleatória é ±0,30 de Sharpe (desvio-padrão) em 6 anos, além do ruído do tempo.

**Leitura:**

1. **`xsm-w`, momentum entre moedas (semanal, neutro ao mercado): passa os 5 gates.** Sharpe +1,09 [+0,32; +1,82], positivo em 6 de 7 anos (2023 −22%), +0,96 mesmo com 0,30% de custos. Rotação baixa (64×/ano: custo de equilíbrio 1,22%) e recebe funding (+5,4%/ano). Está ~4,5 desvios-padrão acima da média dos controlos aleatórios e acima de todos os 38. **Mas não era a configuração principal:** é a melhor de 8, escolhida depois de ver, e por isso só conta depois do período trancado e do paper trading. Ganha sobretudo na perna long (+38%/ano bruto); a perna short perdeu 4%/ano: as moedas fracas também subiram, mas menos.
2. **`tsm-w`, a principal (tendência de cada moeda, long ou short): nível intermédio, candidata a paper.** Sharpe +0,56 com IC a incluir zero. Bate o top 50 sem fazer nada (+0,42) e foi muito boa em 2022 (+47%), **mas não bate comprar e segurar BTC (+0,69)**, perdeu 40% em 2024 e a perna short quase não rendeu (+0,9%/ano). A ideia de "seguir a tendência e ficar short no bear" não acrescentou valor no total de 6 anos.
3. **Regime:** a única diferença acima do ruído é o **medo extremo** (Fear & Greed < 25): nas semanas seguintes o BTC rendeu −1,3% e as altcoins −2,6% por semana (t −2,5 e −2,2, em 8 episódios). É o contrário do "compra no medo", mas são 8 episódios e 15 comparações: pode ser acaso. Juros a subir (t −1,9) e liquidez a encolher (t −1,2) vão no sentido esperado, sem chegar a prova. Dólar e VIX: nada.
4. **Hoje:** 4 de 7 variáveis em modo defensivo (BTC 34% abaixo da média de 200 dias, dólar a subir, juros a 2 anos a subir ligeiramente, medo extremo). A liquidez da Fed está a crescer, o VIX calmo, e as altcoins caíram menos do que o BTC nos últimos 28 dias.

**Próximo passo proposto:** usar o período trancado (jun–nov/2026) **uma vez**, em `xsm-w`, e pôr `xsm-w` e `tsm-w` em paper trading com o registo ao vivo. Nenhum filtro macro entra até haver uma hipótese própria escrita antes.
