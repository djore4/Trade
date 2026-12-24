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
| v6.0 | regras em 1 h | −0,23 [−0,33; −0,13] · 1/18 | −0,12 [−0,32; +0,11] · 7/18 |
| v6.1 | gatilho 4H, zonas D/W | −0,11 [−0,24; +0,02] · 6/18 | −0,05 [−0,21; +0,12] · 8/18 |
| v6.2 | + vela de confirmação | −0,04 [−0,21; +0,16] · 6/18 | +0,06 [−0,14; +0,33] · 9/18 |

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
