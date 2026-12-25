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
