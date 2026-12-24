# Estratégia v6 — Zonas e liquidez (pré-registo e diário de iterações)

Começada a 24/12/2026, do zero. As regras vêm do conhecimento recolhido do canal Litterio (`conhecimento-trading-litterio.md`, 24/12): zonas do tempo maior, confirmação a 1H com fecho de vela, order flow como confirmação, stop na invalidação com folga, alvo de pelo menos 3R e regras de risco.

**Método de trabalho:** implementar, simular, analisar trade a trade, corrigir e repetir. Cada iteração fica registada aqui e no Lab, com o que mudou e porquê.
- As iterações contam como testes: o critério final é mais exigente quanto mais iterações houver.
- O período trancado jun–nov/2026 não é usado nas iterações. Corre uma vez, no fim, com a versão congelada.

## 1. Universo (sem filtro de ativos)

- **Todos** os perpétuos USDT da Binance com velas de 1 h no arquivo público: 168 moedas com 12 meses ou mais.
- A única regra é de execução: uma moeda só conta nos meses em que a mediana do volume diário dos 30 dias anteriores passa 20 M$. Abaixo disso, os custos reais seriam outros.
- Moedas deslistadas entram enquanto existiram, para evitar viés de sobrevivência.

## 2. Regras v6.0 (fixadas antes de correr)

| Passo | Regra |
|---|---|
| 1. Viés | Diário: fecho acima da média de 50 dias = só longs; abaixo = só shorts. Proxy automático do passo macro, que não é automatizável. Variante sem viés. |
| 2. Zonas | Pivots (fractal de 2 velas de cada lado) em semanal, diário e 4H. A zona é o retângulo entre o extremo do pavio e o corpo dessa vela. Conhecida só depois de fechar a 2.ª vela à direita. Vive 60 dias; zonas sobrepostas juntam-se. |
| 3. Gatilho A, sweep e recuperação | Uma vela de 1 h passa o extremo da zona (abaixo do mínimo numa zona de procura) e **fecha** de volta para dentro ou para lá dela. |
| 4. Gatilho B, quebra e reteste | Uma vela de 1 h fecha para lá da zona; nas 48 h seguintes, uma vela volta a tocar a zona do outro lado e fecha a favor. A zona trocou de papel. |
| 5. Order flow (variante) | Absorção na vela do gatilho: delta agressor contra o trade no percentil ≤ 20% dos 30 dias anteriores, e mesmo assim a vela fecha na metade a favor. |
| 6. Stop | Para lá do extremo do sweep ou do reteste, com folga de 0, 0,25 ou 0,5 × ATR(1 h). |
| 7. Alvo | A zona oposta mais próxima. Se não paga pelo menos 3R já com custos, não há trade. |
| 8. Saída | Alvo inteiro. Variante: stop para a entrada a meio caminho do alvo. Saída por tempo aos 7 dias. |
| 9. Risco | 1% por trade; no máximo 2 entradas por dia e 3 posições abertas; uma zona com 2 perdas morre; sem reforço de posições. |

**Execução:**
- Entrada a mercado na abertura da vela seguinte ao fecho do gatilho.
- Custos: taker 0,055% + 0,02% de derrapagem; alvo maker 0,02%, só com o preço a passar o alvo; funding 0,01% por 8 h de posição, sempre como custo.
- Simulação em velas de 1 h; se o stop e o alvo cabem na mesma vela, conta o stop.

## 3. Como se mede

- **Descoberta:** 2022-01 a 2026-05, com o resultado por trimestre e por ano.
- **Comparação com o acaso:**
  - as mesmas entradas com a direção sorteada;
  - entradas em sítios aleatórios com a mesma estrutura de stop e alvo.
- **Autópsia de cada iteração:**
  - porque perdem os trades;
  - quantos bateram no stop e depois foram ao alvo (stop curto);
  - MFE e MAE em R;
  - resultado por gatilho, por TF da zona e por regime.
- **Passa para o período trancado se:**
  - pelo menos 300 trades;
  - R líquido > 0 com o limite inferior do intervalo acima de 0 (bootstrap por semanas, a 99% com mais 0,5 pp por cada iteração além da primeira);
  - pelo menos 60% dos trimestres positivos;
  - melhor do que o acaso.

## 4. Diário de iterações

Código em `backtest/zones/`:
- `engine.py`: zonas, gatilhos, simulação e carteira;
- `run.py`: 72 variantes por iteração;
- `autopsy.py`: autópsia por trade;
- `fwd.py`: retorno seguinte sem stops;
- `drift.py`: teste da deriva;
- `test_zones.py`: 7 testes.

Os resultados ficam em `.cache/zones/<versão>/`, que não vai para o git.

As 72 variantes de cada iteração cruzam:
- viés: obrigatório ou livre;
- gatilho: sweep, reteste ou ambos;
- absorção: com ou sem;
- folga do stop: 0, 0,25 ou 0,5 ATR;
- saída: alvo inteiro, ou stop para a entrada a meio caminho.

A variante principal, fixada antes de correr, é: viés obrigatório, os dois gatilhos, sem absorção, folga 0,25, alvo inteiro.

| Iteração | Mudança | Principal (R) [IC 99%] · trim. + | Melhor das 72 (R) [IC] · trim. + |
|---|---|---|---|
| v6.0 | regras em 1 h | −0,19 [−0,29; −0,09] · 1/18 | +0,01 [−0,27; +0,32] · 10/18 |
| v6.1 | gatilho 4H, zonas D/W | −0,09 [−0,23; +0,04] · 6/18 | −0,01 [−0,19; +0,19] · 7/18 |
| v6.2 | + vela de confirmação | +0,02 [−0,15; +0,24] · 8/18 | +0,09 [−0,12; +0,32] · 9/18 |

**Correção de 24/12:** os números acima já vêm de um motor corrigido.
- **O defeito:** o alvo e os limites da zona eram lidos no estado final da zona, depois de fusões que podiam acontecer mais tarde, ou seja, um pequeno olhar para o futuro.
- **A correção:** passaram a ser fotografados no momento do gatilho (teste `test_target_snapshot`).
- **Efeito:** os resultados melhoraram ligeiramente, mas nenhuma conclusão mudou.
- O texto abaixo mantém os números da primeira corrida. Por exemplo, v6.0: −0,23 → −0,19; v6.2, principal: −0,04 → +0,02.

### v6.0, regras do documento em 1 h: rejeitada
- **Volume:** 50 720 candidatos (folga 0,25) e cerca de 3 200 trades depois das regras de carteira.
- **Resultado:** líquido −0,21 R e bruto −0,05 R. Com a direção sorteada dá −0,17 R: a estratégia é **pior do que o acaso**.
- **Sem stops nem alvos** (`fwd.py`, 323 mil gatilhos): 24 h depois, o preço andou +0,003 ATR no sentido do trade. As zonas não preveem nada.
- **O único efeito é o viés de tendência:** a favor +0,075 ATR, contra −0,065 ATR (t ≈ ±6, inflado por eventos correlacionados). 0,075 ATR(1 h) são ~0,07% em 24 h, metade do custo de um trade.
- **Autópsia:**
  - 52% dos stops na 1.ª hora;
  - 38% dos trades parados tinham ido a +1R antes;
  - custos de 0,16 R por trade, com um stop mediano de 1%;
  - quanto maior o R:R exigido, pior: alvos longe raramente chegam;
  - 20 de 164 moedas positivas, o que é ruído.

### v6.1, o mesmo em 4H, zonas D/W e viés obrigatório: rejeitada
- **Porquê esta mudança:** stops maiores reduzem o peso dos custos e o ruído da vela de 1 h.
- **Resultado:** os custos caíram para ~0,10 R, mas o bruto continua ≈ 0 (−0,03 R).
- **Viés:** a favor dá bruto +0,03 R, contra dá −0,07 R.
- **Lados:** shorts com bruto +0,08 R, longs −0,11 R.
- **Entrada:** 54% dos trades param na vela do gatilho ou na seguinte, o que indica entrada prematura.

### v6.2, mais confirmação pela vela seguinte: rejeitada
- **Resultado:**
  - melhor variante (viés, sweep, folga 0,5, stop para a entrada): +0,06 R, IC [−0,14; +0,33], 9/18 trimestres, 690 trades;
  - a principal dá −0,04 R.
- Não passa nenhum gate: o IC cruza zero e só metade dos trimestres é positiva. Com 216 variantes testadas, é o que o ruído produz.
- **Teste da deriva** (`drift.py`): cada trade comparado com o mesmo lado, stop e alvo numa hora ao acaso da mesma moeda (±15 dias):

| | Estratégia | Hora ao acaso |
|---|---|---|
| Shorts | +0,24 R | +0,23 R |
| Longs | −0,20 R | +0,08 R |
| Total | +0,05 R | +0,16 R |

- **O que o teste mostra:** o momento escolhido pelas zonas vale −0,12 R ± 0,10 face ao acaso. O ganho dos shorts é a queda das altcoins em 2022–26, não a leitura das zonas.

### Conclusão provisória (24/12)
- Em 167 moedas e 4,5 anos, as regras de zonas e liquidez, como regras fixas, não escolhem melhor momento do que o acaso.
- O que funciona na amostra é a tendência (o viés), que já está em paper trading (tsm-w).
- Mais iterações sobre as mesmas regras seriam ajustar ao ruído.
- **Partes do método que não foram testadas, por não serem automatizáveis com estes dados:**
  - o viés macro e os cenários escritos antes;
  - o order flow real (footprint e CVD por nível de preço);
  - o mercado original do método, forex e ouro.

## 5. Resposta ao utilizador (24/12): ouro, teste fidedigno, estratégia dinâmica

### 5.1 Teste fidedigno (fixado a partir de agora para todas as iterações)
- **Comparador principal:** cada trade é comparado com o mesmo lado, o mesmo stop e o mesmo alvo (em %), numa hora ao acaso da mesma moeda (±15 dias, 20 sorteios). Assim, a deriva do mercado deixa de contar como mérito (`fair.py`).
- **Estratégia dinâmica:** os resultados são separados por regime, conhecido no dia anterior:
  - amplitude das altcoins: % das moedas líquidas acima da EMA de 50 dias, com > 50% a contar como subida;
  - BTC acima ou abaixo da média de 200 dias.
- **Gate novo:** a estratégia tem de bater a hora ao acaso nos dois regimes. Não chega ganhar só quando o mercado cai.
- **v6.2 vista assim** (motor corrigido):
  - a variante principal fica −0,14 R ± 0,09 abaixo do acaso, significativamente **pior**;
  - a melhor variante fica −0,02 R ± 0,13;
  - com as altcoins em queda, os shorts da principal ficam −0,07 R face ao acaso;
  - com as altcoins em subida, os longs ficam −0,30 R ± 0,17 face ao acaso. **As zonas falham nos dois sentidos.**

### 5.2 Ouro (`gold.py`)
- **Dados:**
  - PAXGUSDT, spot da Binance, um token 1:1 com ouro físico, de 2021 a 2026-05, só dias úteis;
  - proxy validado contra o perpétuo XAUUSDT (2025-12 a 2026-11): correlação horária de 0,988, amplitude e pavios iguais (0,43% vs 0,46%; 0,21% vs 0,24%).
- **Custos:** de ouro, 0,03% por lado; sensibilidade com custos de cripto.
- **Dukascopy** (XAUUSD e forex com ticks) recusa a ligação a partir deste ambiente; não foi contornado.
- **Resultado:**

| Iteração | Principal (custos de ouro) | Melhor variante | Face à hora ao acaso |
|---|---|---|---|
| v6.0 | −0,42 R (116 trades) | −0,23 R | −0,22 R ± 0,26 |
| v6.1 | −0,58 R | −0,43 R | −0,14 R ± 0,36 |
| v6.2 | −0,51 R (15 trades) | — | — |

- Longs e shorts perdem. **Rejeitada também no ouro.**

### 5.3 v6.3, adaptação a cripto com order flow real (pré-registo, escrito antes de calcular)
- **Dados:** velas de 1 min dos futuros (arquivo público da Binance). O `taker_buy_volume` dá o CVD exato minuto a minuto: são os mesmos negócios do aggTrades, agregados.
- **Eventos:** os gatilhos de sweep da v6.0 (1H, zonas 4H/D/W).
- **Medidas dentro da vela do sweep** (para um long; espelhado para shorts):
  - `agg`: volume agressor vendedor nos minutos em que o preço esteve para lá da borda da zona, a dividir pela mediana do volume horário dos 30 dias anteriores;
  - `desl`: até onde o preço foi para lá da borda, em ATR(1 h);
  - `absorção` = agg / max(desl, 0,05): muita agressão, pouco deslocamento (definição do documento);
  - `div`: o CVD da vela desce e o fecho fica na metade de cima (o CVD cai e o preço aguenta, como no documento);
  - `retoma`: CVD desde o minuto do extremo até ao fecho, a dividir pelo volume da vela (os compradores entram depois do sweep).
- **Regra v6.3 (fixa):** sweep com viés a favor, **absorção no terço de cima** (quantil calculado só com os eventos dos 90 dias anteriores, em todas as moedas), **div verdadeiro** e **retoma > 0**.
  - Stop atrás do extremo com folga de 0,25 ATR; alvo na zona oposta ≥ 3R.
  - Sem outras variantes.
- **Diagnóstico** (não decide nada): decis de absorção e de retoma contra o retorno a 24 h e contra a hora ao acaso.
- **Passa se:** bate a hora ao acaso com o limite inferior > 0, nos dois regimes de altcoins e com ≥ 300 trades.

### 5.4 Resultado da v6.3 (`of.py`): rejeitada
- **Volume:** 37 259 sweeps com ≥ 3R em 167 moedas, com order flow de 1 min (4,1 GB de velas de 1 min).
- **Diagnóstico:**
  - os 10 decis de absorção dão todos o mesmo face à hora ao acaso, entre −0,07 e +0,03 R, sempre dentro do erro (±0,07);
  - a retoma e o CVD divergente também não separam;
  - a queda do OI durante o sweep (23 moedas, quintis) também não.
- **Regra pré-registada:** 500 trades, −0,06 R por trade, −0,17 R ± 0,20 face à hora ao acaso.
  - Altcoins em queda: −0,24 R face ao acaso; em subida: −0,03 R.
  - Em carteira: −0,06 R, IC [−0,34; +0,23], 7/18 trimestres.
- **Uma leitura interessante, mas não negociável:**
  - os sweeps contra a tendência batem a hora ao acaso (+0,08 R ± 0,03), e os sweeps a favor perdem para ela (−0,12 R ± 0,03);
  - o sweep tem um pequeno efeito de reversão; o viés que o documento manda seguir apanha-o no sentido errado;
  - mesmo assim, em valor absoluto, os dois perdem (−0,15 e −0,16 R).

### 5.5 Estratégia dinâmica: o que já existe
- **Momentum entre moedas (xsm-w), em paper:** long nas 20% mais fortes e short nas 20% mais fracas, neutro ao mercado.
- **Na descoberta (2020-07 a 2026-05):**
  - o ganho vem da **perna long** (bruta +38%/ano; a short −4%/ano);
  - anos positivos: 2021 (+66%), 2022 (+22%), 2024 (+26%), 2025 (+33%) e 2026 até maio (+13%); negativo em 2023 (−22%).
- Ou seja, já muda de direção sozinha conforme o mercado. Não depende de o mercado cair.

### Conclusão (24/12)
Estratégia v6 rejeitada em cripto, no ouro e com order flow real. Com seis estudos de reação a níveis (v2 a v6) a dar o mesmo resultado, a família fica fechada. Daqui em diante, todos os testes passam a ter:
- a comparação com uma hora ao acaso;
- a separação por regime.
