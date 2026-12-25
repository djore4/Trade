# Pré-registo: divergência bullish no RSI com volume (4h), long com stop curto

Escrito a 2026-12-25, antes de ver qualquer resultado. Pedido do utilizador: procurar no histórico os momentos em que, no gráfico de 4h, aparecem ao mesmo tempo um aumento evidente de volume e uma divergência bullish (preço faz um fundo mais baixo, o RSI faz um fundo mais alto). Entrar long perto do fundo, com stop curto, para apanhar a inversão. Alavancagem de 10 a 15×.

## 1. Dados

- Futuros USDT-M da Binance (arquivo público): 168 moedas, jan/2022 → mai/2026 (**descoberta**).
- Velas de 4h construídas a partir das de 1h (00:00, 04:00, … UTC).
- Velas de 1 min para a entrada e para resolver o stop e o alvo.
- Liquidez: mediana do volume diário a 30 dias ≥ 20 M$, conhecida no dia anterior.
- **Período fora da amostra, intacto para esta estratégia:** jun → nov/2026. Corre-se uma vez, no fim (secção 6).

## 2. O sinal (tudo conhecido no instante do sinal)

1. **RSI(14)** de Wilder sobre os fechos de 4h.
2. **Fundo anterior P1:** um fundo de fractal com 3 velas de cada lado. Só conta depois de confirmado, ou seja, 3 velas depois.
3. **Novo fundo L2, na vela j:**
   - o mínimo de j é mais baixo do que o mínimo de P1, e é o mínimo mais baixo desde P1;
   - entre P1 e j há 5 a 40 velas (20 h a ~7 dias).
4. **Divergência:** RSI(j) > RSI(P1). Na principal, P1 tem de estar em sobrevenda: RSI(P1) ≤ 35.
5. **Volume evidente:** o maior volume entre as velas j−1 e j tem de ser ≥ 2× a mediana das 30 velas anteriores.
6. **Confirmação:** a vela j+1 não faz um mínimo abaixo do de j. O sinal fica conhecido no fecho de j+1.
7. **Sem nova entrada:** depois de um sinal, a mesma moeda não dá outro durante 24 h, e um stop encerra aquele fundo.

## 3. Entrada, stop e saída

- **Stop (invalidação):** 0,1% abaixo do mínimo de L2. Se o stop ficar a mais de 4% da entrada, o trade não se faz: não seria curto, e a 15× a liquidação está a ~6%.
- **Entradas testadas,** nas 24 h depois do sinal:
  - **mercado:** na abertura seguinte ao sinal;
  - **5 min (principal):** primeiro fecho de 5 min acima do máximo das 3 velas de 5 min anteriores (quebra de estrutura curta); entra na abertura seguinte;
  - **3 min:** a mesma regra com velas de 3 min;
  - **limite:** a 38,2% do caminho entre o fecho de j+1 e o mínimo de L2; executada só se o preço passar o nível.
  - Se o preço tocar o stop antes da entrada, o trade não se faz.
- **Saídas testadas:**
  - **3R (principal):** alvo a 3× a distância do stop;
  - **estrutura:** alvo no máximo entre P1 e L2 (o "pescoço"), só se valer ≥ 2R;
  - **parcial:** metade a 2R, stop para a entrada, o resto a 5R.
  - Em todas há um stop de tempo de 5 dias.
- **Custos:**
  - entrada e stop a mercado: 0,055% + 0,02% de slippage cada;
  - alvo com ordem limite: 0,02%, preenchida só se o preço passar o nível em 0,01%;
  - funding: 0,01% por 8 h, como custo.
  - Na mesma vela de 1 min, o stop conta primeiro.
- **Alavancagem:** não muda o edge em R; muda o tamanho e o risco de liquidação. Os resultados vêm em R por trade e traduzidos em % da margem a 10× e a 15×. Confirma-se que nenhum stop fica para lá da liquidação.

## 4. Variantes (grelha fechada)

| Parâmetro | Valores |
|---|---|
| Confirmação | sim (principal) ou não (sinal no fecho de j) |
| Sobrevenda em P1 | RSI ≤ 35 (principal) ou sem filtro |
| Volume | ≥ 2× (principal) ou ≥ 1,5× |
| Entrada | mercado, **5 min**, 3 min, limite |
| Stop | **0,1% abaixo do mínimo** ou 0,25 ATR(4h) abaixo |
| Saída | **3R**, estrutura, parcial |

São 192 variantes. A **principal** está a negrito. A melhor variante é reportada com IC 99,5% (correção para comparações múltiplas).

## 5. Comparações obrigatórias

- **Acaso justo:** para cada trade, o mesmo long, com os mesmos stop e alvo em %, entrando a mercado numa hora ao acaso na mesma moeda (±15 dias, 20 sorteios). Retira a deriva do mercado.
- **Regime:** separado por breadth das altcoins (> 50% acima da EMA50) e por BTC acima ou abaixo da média de 200 dias.
- **Por trade:** a distribuição de MFE e MAE. Nos stops, quantos teriam chegado ao alvo com um stop mais largo (0,25 / 0,5 / 1 ATR). Responde a "o stop era demasiado curto?".

## 6. Critério de decisão

- **Passa na descoberta se,** na principal:
  - o R médio líquido tem IC 95% (bootstrap por semanas) acima de zero;
  - **e** bate o acaso justo (diferença com IC 95% acima de zero);
  - **e** em pelo menos 60% dos trimestres é positiva.
- **Se a principal falhar,** a melhor variante só segue se passar os três critérios com IC 99,5%.
- **A que passar** corre uma vez em jun–nov/2026 (velas de 1 min descarregadas só nessa altura), com a regra congelada.
  - **Confirma:** R médio > 0 e acima do acaso justo.
  - **Antes de correr,** calcula-se o poder com o número de trades esperado. Se for menor que 40%, o resultado conta como inconclusivo, não como rejeição.

---

## 7. Resultado (corrido a 2026-12-25, depois do commit 6806de6 deste pré-registo)

Código: `backtest/div/` (signals.py, sim.py, run.py, report.py, test_div.py com 7 testes). Resultado completo em `backtest/out/divergencia-4h.json` (fora do git).

**Veredicto: a principal FALHA o critério 1. Nenhuma das 192 variantes tem IC acima de zero. Não segue para o período fora da amostra.**

### Principal (confirmação, RSI(P1) ≤ 35, volume ≥ 2×, entrada 5 min, stop 0,1% abaixo do fundo, alvo 3R)

| Métrica | Valor |
|---|---|
| Sinais (após 24 h sem nova entrada) | 2 059 |
| Trades (entrada 5 min feita, stop ≤ 4%) | 877 |
| R médio líquido | **−0,06** [−0,32; +0,27] |
| R médio bruto | +0,01 |
| Custos em R | 0,07 |
| Alvos / stops / tempo | 22% / 71% / 7% |
| Stop mediano | **2,6%** da entrada |
| Trimestres positivos | 39% (7 de 18) |
| Acaso justo (mesmo stop e alvo, hora ao acaso) | −0,33 R |
| Sinal − acaso | **+0,27** [+0,02; +0,57] |

- **O sinal tem informação, mas não chega para lucro.** Comprar depois destas divergências é 0,27R melhor do que comprar numa hora qualquer, e essa diferença é estatisticamente real. Mas, no período, comprar numa hora qualquer perdia 0,33R; o sinal só reduz a perda para perto de zero.
- **Melhor variante:** saída na estrutura, entrada 5 min: +0,12R [−0,54; +1,31] com IC 99,5%; 576 trades. Não passa.
- **Grelha:** só 3 de 192 variantes têm R médio positivo; nenhuma tem IC acima de zero.

### O stop não é curto, e quando é curto é pior

- O sinal só existe depois da confirmação, 8 h depois do fundo de 4h. Nessa altura o preço já subiu: o stop mediano fica a **2,6%** da entrada, não a 0,1%.
- A 10×, um stop custa ~28% da margem; a 15×, ~42%. Com 71% de stops, isto é uma sequência de perdas grandes. Nenhum stop ficou para lá da liquidação.

| Distância do stop | Trades | R médio | Acaso |
|---|---:|---:|---:|
| ≤ 1% | 33 | −0,35 | −0,47 |
| 1–2% | 198 | −0,19 | −0,24 |
| 2–3% | 336 | −0,22 | −0,34 |
| 3–4% | 310 | **+0,23** | −0,36 |

- A entrada com limite perto do fundo dá stops de ~1%, e é a pior entrada (mediana das variantes −0,22R). As ordens que executam são as dos fundos que falham, ou seja, seleção adversa.
- Stops mais largos (0,25 / 0,5 / 1 ATR abaixo do fundo) também não salvam: −0,20 / −0,20 / −0,03 R.

### Diagnóstico por trade (exploratório: não entra no veredicto)

- **Stops que antes andaram a favor:** 42% passaram 0,5R e 22% passaram 1R antes de bater no stop.
  - Contrafactual otimista com o stop à entrada a 1R: +0,09R médio.
- **Divergência mais forte é pior:** RSI(L2) − RSI(P1) > 10 dá −0,59R (86 trades); até 5 pontos, +0,06 a +0,13R.
- **Fundos mais afastados no tempo:** entre P1 e L2 há > 10 velas (> 40 h).
  - No total, +0,30R contra −0,38R com 5–7 velas.
  - Por ano: 2022 +1,62R; 2023 +0,15; 2024 −0,31; 2025 −0,32; 2026 −0,26.
  - É um efeito de 2022, não uma regra.
- **Regime:** com BTC abaixo da média de 200 dias, +0,06R; acima, −0,22R. Nenhum dos dois é significativo.

### Conclusão

- **A divergência bullish com volume em 4h, como gatilho de long com stop no fundo, não tem edge nestes dados.** Tem algum conteúdo informativo (bate o acaso), mas não o suficiente para pagar a geometria do trade.
- **"Divergência confirmada em 4h" e "stop curto" contradizem-se.** A invalidação natural (o fundo) fica longe quando o sinal fica conhecido; e as entradas perto do fundo são as piores.
- **A ideia não é rejeitada como informação,** só como estratégia isolada. Isto é coerente com o resultado das zones v6: o stop curto colado à estrutura perde, porque o preço testa o fundo outra vez antes de inverter.

---

## 8. Adendo: entrada em 15 min (escrito a 2026-12-25, antes de correr)

Pedido do utilizador: simular em 15 min em vez de 1 min. Os dados de descoberta já foram vistos (secção 7), por isso qualquer variante que passe aqui vai obrigatoriamente ao período fora da amostra (jun–nov/2026) antes de contar.

- **Sinais:** os mesmos 8 conjuntos de deteção da secção 4, já com as 24 h sem nova entrada.
- **Gatilho de 15 min:** primeiro fecho de 15 min acima do máximo das 3 velas de 15 min anteriores, nas 24 h depois do sinal. Entra na abertura seguinte. Se o fundo de 4h (−0,1%) for tocado antes, o trade não se faz.
- **Stops:**
  - **4h:** 0,1% abaixo do fundo L2, como antes;
  - **15m (nova):** 0,1% abaixo do mínimo das 3 velas de 15 min antes da entrada. É a invalidação da quebra de estrutura de 15 min.
  - Em ambos, o trade não se faz se o stop ficar a mais de 4%.
- **Saídas:** 3R, estrutura e parcial, como antes. Stop de tempo de 5 dias.
- **Simulação:** o percurso do preço em 1 min (principal). Para comparar, a variante com stop de 4h corre também com o percurso em velas de 15 min, contando o stop primeiro quando a mesma vela toca stop e alvo. Reporta-se quantas vezes isso acontece.
- **Principal:** confirmação, RSI(P1) ≤ 35, volume ≥ 2×, stop 15m, alvo 3R. Critérios da secção 6. Como os dados já foram vistos, a melhor das 48 variantes novas só conta com IC 99,5%.

## 9. Resultado do adendo de 15 min (corrido a 2026-12-25, depois do commit 789b8e3)

Código: `backtest/div/run15.py`, `report15.py`. Resultado completo em `backtest/out/divergencia-4h-15m.json`.

**Veredicto: falha. Nenhuma das 48 variantes novas tem IC acima de zero. Não segue para o período fora da amostra.**

| Métrica | Principal (gatilho 15 min, stop 15m, 3R) |
|---|---|
| Trades | 1 673 |
| R médio líquido | **+0,03** [−0,19; +0,26] |
| R bruto | +0,15 |
| Alvos / stops | 29% / 71% |
| Stop mediano | **1,17%** |
| Trimestres positivos | 33% |
| Acaso justo | −0,27 R |
| Sinal − acaso | **+0,30** [+0,07; +0,53] |
| A 10×: perda num stop / média por trade | −13% / +2,2% da margem |
| A 15× | −20% / +3,3% da margem |

- **Melhor variante:** saída na estrutura, +0,22R, com IC 99,5% [−0,34; +0,99]. Não passa.
- **Simular em 15 min ou em 1 min dá o mesmo:** −0,020 contra −0,021 R (stop de 4h, 671 trades). Nenhuma vela de 15 min tocou ao mesmo tempo stop e alvo. A resolução da simulação não é o problema.
- **Outra vez, quanto mais curto o stop, pior:**

| Distância do stop | Trades | R médio |
|---|---:|---:|
| ≤ 0,5% | 81 | −0,41 [−0,66; −0,09] |
| 0,5–1% | 548 | −0,24 [−0,44; −0,03] |
| 1–2% | 785 | +0,08 |
| 2–4% | 259 | +0,57 [−0,12; +1,08] |

- **Por ano, alterna:** 2022 +0,45; 2023 −0,27; 2024 +0,30; 2025 −0,24; 2026 −0,49.
- **Stops que antes andaram a favor:** 54% passaram 0,5R e 32% passaram 1R antes de bater no stop.

### Leitura

- **O padrão repete-se nos dois testes:** a divergência bate o acaso em ~0,3R, de forma consistente. Mas um long com stop curto e alvo fixo perde ~0,3R numa hora qualquer, por isso o sinal fica perto de zero.
- **O stop curto é o que estraga.** Com stops < 1% o resultado é negativo e significativo; acima de 2% é o melhor grupo, embora exploratório.
