# Estudo v4 — reação no nível: suporte/resistência do tempo maior + open interest + fluxo + livro, entrada em 3/5 min (pré-registo)

Fixado a 23/12/2026, antes de correr. Junta duas peças:
- **a ideia do utilizador:** long no suporte e short na resistência, com leitura em vários timeframes, o open interest como peça central, entrada em 3 ou 5 min e caixa negra autorizada;
- **a proposta de outra IA** (`cryptoscan_proposta_edge_microestrutura.md`, 23/12): microestrutura (pressão agressora face à resposta do preço, liquidez do livro) e separação entre investigação de entrada, de saída e de execução.

## 1. Análise da proposta da outra IA

**O que adoto:**
- **Investigação de saída separada da de entrada.** As mesmas entradas são testadas com várias políticas de saída (secção 5). Os trades reais mostraram que o maior dinheiro perdido foi na saída.
- **Nunca assumir execução de ordens limite só por tocar no preço.** Já era regra: só há execução se o preço passar o limite.
- **Período trancado intocável;** controlo de comparações múltiplas; comparação com bases simples e com o acaso.
- **Absorção** (pressão agressora face à resposta do preço) **como variável central.** É a mesma intuição do utilizador sobre o que acontece num nível.
- **O gestor de risco tem de bloquear, não só avisar.** Fica para quando houver execução pela ferramenta. Uma chave só de leitura não impede ordens manuais na Bybit; o único limite rígido para o manual é uma subconta com capital limitado.

**O que corrijo:**
1. **"Não há histórico de livro, é preciso recolher prospetivamente."** Falso para o que interessa a minutos:
   - o arquivo público da Binance tem `bookDepth` (profundidade acumulada a ±1–5% do preço, a cada ~30 s) desde 2023;
   - tem `aggTrades` (cada negócio com o lado agressor) e `metrics` (OI a 5 min, rácios long/short, rácio taker).
   Esperar meses por dados próprios antes do primeiro teste é desperdício. Testa-se já com 3,5 anos.
2. **Coletor WebSocket persistente.** As edge functions do Supabase não mantêm ligações persistentes; seria preciso um servidor novo. A API da Bybit está bloqueada no ambiente de desenvolvimento, e um coletor semelhante (`cs-micro`) já foi feito e retirado.
   Só se justifica **depois** de o histórico mostrar efeito.
3. **Horizonte.** O desequilíbrio do livro (OFI, microprice) prevê movimentos de segundos (Cont, Kukanov e Stoikov, 2014). A 1–30 min, com 0,11% de custo de ida e volta, quem recolhe esse efeito é quem faz mercado, não o retalho.
   O vácuo de liquidez (H2 da proposta) tem por isso probabilidade baixa: entra só como variável, não como hipótese principal.
4. **A proposta quase ignora o open interest**, que é a leitura central em futuros (quem está a entrar ou a sair). Aqui o OI é uma família de variáveis de primeira linha.
5. **"Deixar de testar níveis."** Os níveis foram testados como **regra que decide sozinha**, e deram bruto ≈ 0. Nunca foram testados como **sítio** onde se lê o que o OI, o fluxo e o livro estão a fazer. O nível é o **onde**; o OI, o fluxo e o livro são o **quê**.
6. **Liquidações:** o arquivo já não publica liquidações. A queda brusca de OI a 5 min com o preço a mover-se é o substituto (H3 da proposta entra como variável).

## 2. Dados (BTCUSDT perpétuo, arquivo público da Binance)

| Fonte | Conteúdo | Resolução |
|---|---|---|
| `klines` 1 min | OHLC, volume, volume comprador agressor (fluxo/CVD por minuto) | 1 min |
| `metrics` | OI (BTC e USD), rácio long/short dos top traders, rácio de contas, rácio de volume taker | 5 min |
| `bookDepth` | Profundidade acumulada a −5…−1% e +1…+5% do preço (notional) | ~30 s |

- **Conhecimento:** os dados de `metrics` só contam 5 min depois do carimbo; os de `bookDepth`, a partir do minuto seguinte. Sem dados, a variável fica vazia (o modelo trata o vazio).
- **Descoberta:** de 2023-01 a 2026-05. Validação progressiva por trimestre, de 2024-T1 a 2026-T2 (abr–mai).
- **Período trancado:** jun–nov/2026. Corre uma única vez, no fim, só se a descoberta passar.

## 3. Níveis (onde)

- Pivots de 1 h (±3 velas), 4 h (±2) e diário (±2). Máximo e mínimo do dia anterior e da semana anterior (UTC).
- Só contam a partir do momento em que são conhecidos. Níveis a menos de 0,10% juntam-se, e a força soma-se. Cada nível vive 14 dias.
- A origem (1 h, 4 h, diário, semana) e a força entram como variáveis: o modelo decide que níveis importam.

## 4. Evento e decisão (quando)

- **Evento:** o preço chega a menos de 0,15% de um nível vindo de mais de 1,0% de distância. Vindo de cima, é um suporte (long); vindo de baixo, uma resistência (short).
- **Janela de decisão:** 60 min a partir do toque. Há um ponto de decisão em cada fecho de vela de **3 min** (variante A) ou de **5 min** (variante B), em horas certas.
- **O nível rompe** (fim do evento, sem trade) se o preço for mais de 1,0% além dele.
- **Uma entrada por evento, no máximo;** depois o nível fica gasto (sem reentrada). Uma posição aberta de cada vez.
- **Entrada:** a mercado, na abertura do minuto seguinte à decisão (taker 0,055% + 0,01%).

## 5. Saída (investigação de saída: as mesmas entradas, 8 políticas)

**Stop**, sempre do outro lado do extremo da varridela desde o toque (a invalidação estrutural):
- **S1:** extremo − 0,10%;
- **S2:** extremo − 0,5 × ATR de 1 h.
- Distância mínima de 0,15%.

**Saída:**

| Código | Regra |
|---|---|
| E1 | Alvo fixo a 2 R |
| E2 | 50% a 1 R, depois stop na entrada; resto a 3 R |
| E3 | 50% no primeiro nível oposto a ≥ 1 R; stop na entrada; resto no nível seguinte ou a 3 R |
| E4 | Trailing: a partir de +1 R, o stop segue o máximo a 1 R de distância |

Todas saem por tempo ao fim de 24 h.

**Custos sobre o valor da posição:**
- stop: taker + 0,02% de derrapagem;
- alvos: maker 0,02%, só executados se o preço passar o alvo em 0,01%;
- tempo: taker + 0,01%.

R = distância ao stop + custos de entrada e de stop. Dentro de cada vela, o stop conta antes do alvo.

## 6. Variáveis (caixa negra; o modelo dá os pesos)

Todas no sentido do trade, para que long e short sejam simétricos. Só informação conhecida no momento da decisão.

- **Sítio:**
  - origem e força do nível, idade e toques;
  - distância ao nível;
  - profundidade da varridela (em ATR);
  - minutos desde o toque;
  - espaço até ao nível oposto (em ATR e em múltiplos do stop);
  - distância do stop.
- **Contexto multi-timeframe:**
  - preço face às médias de 1 h, 4 h, 1 dia e 3 dias;
  - variação a 1 h, 4 h, 24 h e 72 h;
  - posição no intervalo de 24 h e de 7 dias;
  - volatilidade a 1 h e a 24 h.
- **Fluxo (absorção):**
  - fluxo agressor normalizado na aproximação (60 min), desde o toque e nos últimos 3, 5 e 15 min;
  - surto de volume;
  - movimento do preço desde o toque face ao fluxo.
- **Open interest:**
  - variação a 15 min, 1 h e 4 h, e desde o toque;
  - OI face aos últimos 7 dias;
  - quadrante preço × OI na aproximação: longs a sair, shorts a entrar, shorts a fechar, longs a entrar;
  - queda brusca de OI (proxy de liquidações);
  - rácios long/short (top traders e contas) e a sua variação;
  - rácio taker.
- **Livro:**
  - desequilíbrio a ±1%, ±2% e ±5%;
  - variação da profundidade do lado do nível desde o toque (consumo ou reposição);
  - profundidade face aos últimos 7 dias.
- **Tempo:** hora do dia e dia da semana.

## 7. Modelo e política

- **Modelo:** LightGBM, um por política de saída e por variante de timeframe, a prever o R líquido.
  - Validação progressiva trimestral: cada trimestre é previsto com um modelo treinado só com o passado, com mais peso no último ano.
- **Política principal:** em cada ponto de decisão, escolher a política com maior R previsto e entrar se esse R for ≥ 0,10. Uma entrada por evento, uma posição de cada vez.

## 8. Comparações (o que tem de ganhar)

1. **Níveis falsos:** cada nível deslocado ao acaso 0,4–1,2%. Mostra se o nível acrescenta.
2. **Modelo sem OI, fluxo e livro:** só sítio, contexto e tempo. Mostra se o OI, o fluxo e o livro acrescentam, que é a tese do utilizador.
3. **Leitura descritiva sem modelo:** R médio por quadrante preço × OI e por tercil de absorção, nos suportes e nas resistências. É a leitura de gráfico, em números.

## 9. Critérios para passar (todos, por variante; 3 e 5 min contam como 2 testes, por isso o intervalo é a 99,5%)

1. Pelo menos 200 trades fora da amostra.
2. R médio líquido > 0, com o limite inferior do intervalo a 99,5% acima de 0 (bootstrap por blocos semanais).
3. Pelo menos 60% dos trimestres positivos.
4. Melhor do que os níveis falsos.
5. Melhor do que o modelo sem OI, fluxo e livro.
6. Depois, o período trancado positivo.

Se nenhuma variante passar, a combinação nível + OI + fluxo + livro em velas de 1 min e dados de 5 min/30 s fica rejeitada no BTC. A seguir viria a resolução de negócio a negócio (`aggTrades`) ou dados próprios da Bybit, e só aí se justifica o coletor.

## 10. Resultados (23/12/2026; validação progressiva 2024-T1 a 2026-T2, período trancado intocado)

**Universo:** 21 237 eventos de toque em níveis de 1 h, 4 h, diário, dia anterior e semana anterior, 2023-01 a 2026-05. São 352 000 pontos de decisão a 3 min e 211 000 a 5 min.

| Variante | Décimos do R previsto: pior → melhor | Política (limiar 0) | IC 99,5% | Trimestres + |
|---|---|---|---|---|
| 3 min, tudo | −0,32 … −0,09 | −0,144 R (1 765 trades) | [−0,21; −0,08] | 1/10 |
| 3 min, sem OI, fluxo e livro | −0,29 … −0,13 | −0,136 R | [−0,21; −0,07] | 1/10 |
| 3 min, **níveis falsos** | −0,29 … −0,10 | **−0,123 R** | [−0,19; −0,06] | — |
| 5 min, tudo | −0,32 … −0,06 | −0,130 R (1 611 trades) | [−0,21; −0,05] | 0/10 |

**Leitura:**
1. **O modelo ordena bem** (o R sobe de décimo em décimo), e o OI, o fluxo e o livro acrescentam ≈ 0,05 R ao melhor décimo. **Mas o melhor décimo continua negativo** depois de custos.
2. **Os níveis falsos dão o mesmo ou melhor** que os reais. O nível, como sítio, não acrescenta nada no BTC.
3. **Decomposição** das entradas escolhidas a 3 min: bruto **+0,025 R** (+0,01% do preço por trade); custos −0,17 R. Com ordem limite à entrada (seleção adversa incluída): −0,12 R.
4. **Autópsia das entradas escolhidas**, como o utilizador pediu:
   - 56% bateram no stop (mediana 0,65%);
   - **38% desses chegaram a +2 R depois** (o stop era curto para o ruído);
   - nos que ganharam, o recuo mediano foi −0,8 R antes de seguir.
5. **Alargar o stop, com a mesma entrada e o mesmo risco em euros** (menos alavancagem):

   | Stop | Líquido | Bruto |
   |---|---|---|
   | ×1 | −0,13 R | +0,04 R |
   | ×1,5 | −0,08 R | +0,04 R |
   | ×2 | −0,05 R | +0,05 R |
   | ×3 (≈ 2%) | −0,02 R | +0,05 R |

   O bruto fica **constante em ≈ +0,05 R** qualquer que seja o stop: não há vantagem de preço que o stop apertado capture. Alargar só dilui os custos, e mesmo assim não chega a zero.
6. **Os erros típicos nos gráficos** (`docs/casos-v4-2026-12-23.png`):
   - shorts contra rompimentos de resistência com OI a subir e fluxo comprador (longs novos);
   - shorts contra squeezes, com OI a cair e o preço a subir;
   - longs num suporte já furado, com o OI a cair (flush que continuou).

**Veredicto:** rejeitado nas duas variantes (3 e 5 min). Os critérios 2, 3 e 4 falham.
