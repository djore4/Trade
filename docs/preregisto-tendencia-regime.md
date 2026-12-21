# Pré-registo — tendência a 3–7 dias e regime de mercado (hipóteses `trend`, `xsmom` e `macro-regime`)

Escrito a 21/12/2026, **antes** de correr. O que está aqui não se muda depois de ver resultados; uma alteração fica escrita, com data e motivo.

## Porquê agora

- O scan (1–24 h) não encontrou informação nas variáveis de tendência; a tese de tendência é de **dias**, não de horas.
- A carteira long/short perdeu por rodar demais (~500×/ano). Tendência a 3–7 dias roda pouco.
- O período de descoberta anterior (2023 → mai/2026) foi quase todo de subida. **Faltava um mercado em queda com juros e dólar a subir: 2022.** Este teste começa em jul/2020 e apanha 2021 (subida), 2022 (queda, juros a subir, DXY a subir, liquidez a cair), 2023–24 (recuperação) e 2025–26.

## Dados

- Universo point-in-time da Binance (`uv-bn-2026.12.20-v1`, top 50 por liquidez, revisto à segunda, inclui retirados).
- Descoberta: **01/07/2020 → 31/05/2026**. Período trancado: 01/06/2026 → 30/11/2026 (só para o veredicto final de UMA configuração).
- Sinal: `tsmom_vn` (features `fs-2026.12.21-v2`) = média das variações a 7, 14 e 28 dias, cada uma em desvios-padrão da moeda.
- Macro das fontes oficiais (Fed H.4.1 e H.10, Tesouro dos EUA, CBOE) e alternative.me, com atraso de publicação aplicado: só se usa o que já estava publicado em t. (Alteração de 21/12, antes de correr: o FRED bloqueia pedidos deste ambiente; as séries são as mesmas, o reverse repo passa a semanal.)

## Mecânica

Igual à carteira long/short (`docs/preregisto-carteira-ls.md`): marcação diária às 00:00 UTC, execução na abertura seguinte, custos sobre o nocional transacionado (0,08 / 0,17 / 0,30%), funding real, pesos ∝ 1/σ, exposição bruta 1×.

**Tendência (time-series):** cada moeda long se `tsmom_vn` > 0, short se < 0. Em mercado em queda a carteira fica short: é isso que se quer testar.

Pesos direcionais: w_i = d_i · (1/σ_i) / Σ_j (1/σ_j), com d_i ∈ {−1, 0, +1} e σ = volatilidade horária de 7 dias. Com todas as moedas long ou short a exposição bruta é 1×; na versão só-long as moedas em queda ficam em dinheiro (exposição < 1×). `btc-hold` é rebalanceado à semana para 1× (igual a comprar e segurar, a menos da deriva). Os anos de 2020 (jul–dez) e 2026 (jan–mai) são parciais e contam como anos no gate 3.

## Configurações (8, todas reportadas)

| id | sinal | rebalanceamento | universo | papel |
|---|---|---|---|---|
| **tsm-w** | tendência long/short | semanal | top 50 | **principal** |
| tsm-3d | tendência long/short | 3 dias | top 50 | horizonte mais curto |
| tsm-w-long | tendência, só long | semanal | top 50 | quanto vale a perna short |
| xsm-w | momentum entre moedas (20% vs 20%) | semanal | top 50 | hipótese `xsmom`, neutra ao mercado |
| btc-tsm-w | tendência long/short | semanal | só BTC | referência simples |
| hold-w | sempre long | semanal | top 50 | referência: o mercado |
| btc-hold | sempre long | — | só BTC | referência: comprar e segurar |
| random-ts-w | direção aleatória | semanal | top 50 | controlo |

## Gates (configuração escolhida, custos base 0,17%)

1. Sharpe líquido com IC 95% (bootstrap por semanas) acima de zero.
2. Líquido positivo com custos conservadores (0,30%).
3. Pelo menos 60% dos anos positivos **e positivo em 2022** (o ano de queda).
4. Sharpe acima do `hold-w` (o mercado sem fazer nada).
5. Pior queda ≤ 25% a 15% de volatilidade anual (provisório, como no pré-registo anterior).

**Nível intermédio — "candidata a paper"** (acrescentado a 21/12, antes de correr, a pedido: exigir IC > 0 em 6 anos obriga a Sharpe ≳ 0,8, e uma estratégia real com Sharpe 0,5–0,7 seria deitada fora). Passa a paper trading (sem dinheiro, com registo ao vivo) a configuração que cumpra **G2, G3 e G5 e tenha Sharpe pontual ≥ 0,5**, mesmo falhando G1. Dinheiro real continua a exigir os 5 gates mais o período trancado e o paper.

## Regime de mercado (diagnóstico, não filtro)

Cada dia é marcado com o estado de 7 variáveis, todas conhecidas no próprio dia:

| Variável | Fonte | Estados | Atraso aplicado |
|---|---|---|---|
| BTC vs média de 200 dias | Binance | acima / abaixo | — |
| Altcoins vs BTC, 28 dias (proxy de BTC/TOTAL2) | mediana do universo − BTC | alts a ganhar / BTC a ganhar | — |
| Dólar (índice amplo, `DTWEXBGS`), variação a 60 dias | Fed H.10 | a subir / a descer | 7 dias |
| Liquidez líquida da Fed (balanço − conta do Tesouro − reverse repo), 13 semanas | Fed H.4.1 (nível de quarta) | a crescer / a encolher | 2 dias |
| Juros a 2 anos (`DGS2`), variação a 90 dias | Tesouro dos EUA | a subir / a descer | 1 dia |
| Fear & Greed | alternative.me | medo extremo (< 25) / neutro / ganância extrema (> 75) | 1 dia |
| VIX | CBOE | stress (> 25) / calmo | 1 dia |

Detalhes fixados antes de correr: o estado de um dia é o conhecido às 00:00 UTC desse dia; o retorno diário da estratégia entre t−1 e t conta no estado de t−1 (quando a posição já estava decidida). Retornos seguintes de 7 dias amostrados às segundas-feiras (sem sobreposição); "alts" = média simples dos membros do universo sem o BTC. Diferença entre estados medida com t de Welch (estado contra todas as outras semanas). **Episódio** = sequência de pelo menos 14 dias seguidos no mesmo estado.

Perguntas, decididas antes:
1. O retorno do BTC e das altcoins nos 7 dias seguintes difere entre estados de cada variável?
2. O retorno da estratégia principal difere entre estados?
3. Quantos **episódios independentes** de cada estado existem? Um regime que só aconteceu 2 vezes não prova nada.

**Nenhum filtro macro entra na descoberta.** Se uma variável mostrar diferença grande, com sentido económico e em vários episódios, passa a hipótese própria (`macro-regime`) com uma regra escrita antes e o teste no período trancado.

Guerras e geopolítica não entram: não há uma série point-in-time que as meça sem escolher episódios a posteriori. O efeito delas, se existir, aparece no preço, no VIX, no dólar e no Fear & Greed.

## Período trancado — critério escrito antes de abrir (21/12/2026, à noite)

O pré-registo dizia só "veredicto final de UMA configuração". Fica escrito agora, **antes** de correr, o que conta como passar.

- **Configuração:** `xsm-w` (momentum entre moedas, semanal, 20% vs 20%). Foi a única que passou os 5 gates na descoberta; também é a melhor de 8, por isso o período trancado é o teste ao enviesamento de escolha. O `tsm-w` (principal, nível intermédio) **não** é testado aqui: vai a paper sem esse teste. Corre-se uma vez; o resultado fica, seja qual for.
- **Período:** 01/06/2026 → 30/11/2026, universo dinâmico, mecânica e custos iguais à descoberta.
- **Passa** se cumprir as três:
  - T1. Retorno líquido positivo com custos base (0,17%).
  - T2. Retorno líquido positivo com custos conservadores (0,30%).
  - T3. Pior queda ≤ 20% a 15% de volatilidade anual.
- O Sharpe e o IC são reportados mas não decidem: em 6 meses o IC é enorme.
- **Limite do teste, dito antes:** com Sharpe verdadeiro de 1,09, a probabilidade de 6 meses darem retorno negativo é ~22%. Uma estratégia sem edge passa T1 em ~50% das vezes. Este teste só apanha um colapso; não prova edge.
- **Consequências:**
  - Passa: segue para paper com registo ao vivo. Dinheiro real só depois de pelo menos 3 meses de paper com retorno positivo e sem queda > 20%.
  - Falha: segue para paper na mesma (o paper também é fora da amostra), mas o caminho para dinheiro real fica fechado até 6 meses de paper positivos.

**Correção de dados antes de abrir (21/12/2026).** A primeira tentativa de correr o período trancado foi parada antes de produzir qualquer resultado (nenhuma linha de saída). Motivo: entrou a Marvell (MRVLUSDT) no universo. A lista de exclusão de ativos não-cripto era curta. Em 2026 a Binance lançou mais de 200 perpétuos TradFi (ações, ETFs, ETFs alavancados, matérias-primas), e entre jun e nov/2026 até 20 dos 50 membros eram desses (Micron, SanDisk, Google, Samsung, SK Hynix, SOXL…). Isso viola a regra do universo (só cripto). A lista passou a ser a de 17/12/2026 (`TRADFI_SYMBOLS`), cortada a partir de 01/12/2025. MDT, NU e ANT eram moedas cripto antes dessa data e o histórico delas fica. Verificado: o universo da descoberta (até 31/05/2026) não muda em nenhuma revisão semanal. O critério T1–T3 acima não muda.
