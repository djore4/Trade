# Auditoria do momentum entre moedas (xsm-w) e teste independente 2018–2020

Escrito a 2026-12-24, antes de correr o teste da secção 4. Resposta ao documento externo "nova prioridade estratégica", que põe o xsm-w no primeiro lugar.

## 1. Ponto de partida (factos que o documento externo não tinha)

- O período trancado (jun–nov/2026) **já foi gasto** com o xsm-w a 21/12/2026: +2,9%/ano líquido, Sharpe +0,13 [−2,05; +2,29], veredicto "rejeitada". Não há outro período trancado intacto para esta estratégia.
- No período trancado as pernas inverteram-se: long −9,4%, short +15,0% (na descoberta foram long +38%, short −4%).
- O controlo `random-ts-w` teve Sharpe +0,91 na descoberta, quase tanto como o xsm-w (+1,09). Isto parecia um alerta vermelho para o próprio motor de backtest.
- O momentum intradiário entre moedas já foi tocado: ML v1 (20 moedas, 15 min, IC 0,05 a 1 h; não paga custos) e a reversão entre moedas a 4–24 h (rejeitada: os custos levam tudo).

## 2. Auditoria na descoberta (jul/2020–mai/2026, mesmo motor, mesmo universo)

`backtest/audit/xsm.ts` · resultado em `backtest/out/auditoria-xsm.json` · custos base 0,17% ida e volta.

**Carteiras aleatórias com a mesma construção** (100 sementes: long 20% / short 20% sorteados, pesos 1/σ, rebalanceamento semanal, mesmos custos e funding):

| | Sharpe |
|---|---:|
| xsm-w | **+1,09** [+0,35; +1,88] |
| aleatórias L/S: mediana / p95 / máximo | −0,30 / +0,43 / +0,72 |
| xsm-w só long (1×) | **+0,92** |
| aleatórias só long: mediana / p95 / máximo | +0,33 / +0,55 / +0,59 |

O xsm-w bate as 100 aleatórias, e a perna long sozinha bate as 100 carteiras long aleatórias. O controlo antigo (`random-ts-w`) era **uma única semente** com outra construção (direção aleatória por moeda, exposição líquida variável). Com 100 sementes da mesma construção, o acaso fica muito abaixo. **Não é um defeito do motor:** na descoberta há seleção real.

**Pernas separadas** (1× bruto cada): só long +80%/ano bruto, Sharpe 0,92 (tem o beta do mercado); só short −5% bruto, **+11,6%/ano de funding recebido**, Sharpe 0,01. A perna short não seleciona nada: vive do funding.

**Horizonte de rebalanceamento** (Sharpe líquido): diário 0,87 · 3 dias 1,10 · **7 dias 1,09** · 14 dias 1,19 · 28 dias 0,27. Fração por perna: 10% 0,88 · **20% 1,09** · 30% 0,84. Há um planalto entre 3 e 14 dias; a configuração escolhida não é um pico isolado.

## 3. O período trancado não tinha poder para decidir

Erro de desenho meu: o gate G1 (IC 95% do Sharpe acima de zero) num período de 6 meses só passa se o Sharpe observado for maior do que ~2,8. Mesmo que o Sharpe verdadeiro fosse 1,09, a probabilidade de passar era **12%**.

| Sharpe verdadeiro | 6 meses | 2,5 anos | 6 anos |
|---:|---:|---:|---:|
| 0,5 | 5% | 12% | 23% |
| 1,09 | 12% | 41% | 76% |
| 1,5 | 18% | 66% | 96% |

(Probabilidade de o IC 95% ficar acima de zero.)

O +0,13 observado está a −0,7 erros-padrão do +1,09 da descoberta. É compatível com a estratégia ter edge e é compatível com não ter. **A rejeição de 21/12 foi formalmente correta pela regra, mas não informa.** Exploratório (não decide nada): no mesmo período, o xsm-w fica no percentil 66 das 100 aleatórias, e a perna long no percentil 63.

A afirmação da minha nota de conclusões v6 (§5.5: "o que está em paper já é dinâmico, ganha na perna long") **estava errada para o período mais recente**: em jun–nov/2026 a perna long não ganhou.

## 4. Pré-registo: teste independente em 2018-01 → 2020-06 (Binance spot)

**Porquê:** é o único período fora da descoberta com duração suficiente (2,5 anos, ~41% de poder para um Sharpe verdadeiro de 1,09) e inclui o bear de 2018 (−80%) e o crash de março de 2020. Nunca foi usado em nenhum teste deste projeto. Os perpétuos da Binance só começam em set/2019, por isso usa-se o **mercado spot**.

**Universo point-in-time `uv-bn-spot-v1`:**
- pares USDT do arquivo spot da Binance, incluindo os já retirados;
- sem stablecoins, moedas fiat e tokens alavancados (UP, DOWN, BULL, BEAR);
- revisto à segunda-feira com dados até domingo: idade ≥ 60 d, negociou no dia anterior, mediana do volume diário a 30 d ≥ **2 M$** (o mercado de 2018 era ~10–20× mais pequeno), top 50 por essa mediana.

**Estratégia:** exatamente o xsm-w congelado. Mesmo código (`runPortfolio`, sinal `tsmom_vn`, pesos 1/σ, 20% por perna, rebalanceamento a cada 7 dias às 00:00 UTC, preço = abertura da vela de 1 h seguinte). Nenhum parâmetro muda.

**Custos:** principal **0,30%** ida e volta (spot taker 0,10% por lado + slippage); também reporto 0,17% e 0,50%. Funding = 0 (spot). A perna short em spot é **teórica** (em 2018 quase nada se podia vender a descoberto na Binance), por isso a perna long sozinha reporta-se à parte, como a parte executável.

**Veredicto** (Sharpe líquido L/S a 0,30%; percentil face a 100 carteiras aleatórias da mesma construção):
- **Confirma:** Sharpe ≥ 0,5 **e** percentil ≥ 90%.
- **Rejeita:** Sharpe ≤ 0 **ou** percentil < 50%.
- **Inconclusivo:** o resto.
- Com um Sharpe verdadeiro de 1,09, P(Sharpe observado ≥ 0,5) ≈ 82% e P(≤ 0) ≈ 4%. Sem edge, P(≥ 0,5) ≈ 21% só pelo Sharpe; o percentil face ao acaso reduz isso.

**Secundário (descritivo, sem veredicto):** perna long sozinha face às carteiras long aleatórias; horizontes de 1, 3, 14 e 28 dias; resultado por ano.

**Corre-se uma vez.** Se o código tiver um erro, corrige-se, regista-se aqui e volta a correr-se, sem mudar a regra.

## 5. Resultado

(preenchido depois de correr)
