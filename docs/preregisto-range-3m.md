# Pré-registo: range trading em 15 min com entrada em 3 min (21/12/2026)

Escrito e guardado em commit **antes** de correr qualquer backtest destas regras. O que mudar depois de ver
resultados fica anotado como alteração, com data e motivo.

## Hipótese

Em futuros perpétuos de cripto, comprar suportes e vender resistências de 15 min, com entrada afinada em 3 min
e stop curto abaixo/acima do pavio, tem expectativa positiva depois de custos. A variante que aproveita a
caça aos stops (furo e recuperação) é melhor que a entrada no toque.

## Dados e período

- **Moedas:** as 20 do núcleo (BTC, ETH, SOL, ZEC, XRP, HYPE, NEAR, DOGE, 1000PEPE, ENA, ADA, SUI, AAVE, LINK,
  WLD, BNB, XMR, AVAX, APT, TRX). Cada uma entra quando tiver dados no arquivo.
- **Velas:** 3 min do arquivo público da Binance (futuros USDT-M), agregadas para 15 min e 1 h (só blocos
  completos). Funding da Binance. São um proxy dos preços da Bybit.
- **Período de decisão:** 1 jan 2023 → 31 mai 2026. Dezembro de 2022 serve só de aquecimento. O período
  trancado (jun–nov 2026) não é usado.

## Regras

Notação: ATR = média do true range das últimas 14 velas de 15 min fechadas; z = 0,25 × ATR (meia largura da
zona); folga = max(0,05% do preço, 0,1 × ATR).

### Níveis (15 min)

- **Pivô baixo:** o mínimo da vela i é menor que o das 5 velas anteriores e menor ou igual ao das 5
  seguintes. Só existe a partir do fecho da vela i+5. O pivô alto é o espelho.
- **Nível:** um pivô novo junta-se a um nível do mesmo tipo cujo preço esteja a ≤ z (preço do nível = média
  dos pivôs); senão cria um nível novo.
  - O nível fica **ativo** com 2 ou mais pivôs.
  - **Expira** 48 h depois do último pivô.
  - **Morre** quando uma vela de 15 min fecha para lá dele por mais de 0,5 × ATR, ou depois de 2 stops
    nesse nível.
- **Intervalo:** para um long num suporte S, a resistência ativa mais baixa acima do preço atual. Para um
  short numa resistência R, o suporte ativo mais alto abaixo. A largura (R − S) / S tem de estar entre 1% e
  6%.

### Contexto (1 h)

Tendência de alta: fecho de 1 h acima da EMA50 de 1 h, e a EMA50 acima do que estava 6 h antes. A tendência
de baixa é o espelho.

- **a (ambos):** sem filtro.
- **b (nunca contra a tendência):** nada de longs em tendência de baixa e nada de shorts em tendência de
  alta. Em lateral, os dois lados.

### Entradas (3 min)

Descritas para o long; o short é o espelho.

- **A. Toque:** ordem limite de compra ao preço do suporte, viva enquanto o nível estiver ativo e o filtro
  ganho/risco passar. Só enche se uma vela de 3 min negociar abaixo desse preço; se a vela abrir abaixo,
  enche à abertura. É maker. Stop = (pivô mais baixo do nível ou S − z, o que for menor) − folga. Para
  voltar a armar depois de um trade, o preço tem de voltar acima de S + z.
- **B. Rejeição:** uma vela de 3 min com mínimo dentro da zona [S − z, S + z], fecho ≥ S e fecho no terço de
  cima da vela. Entra à abertura da vela seguinte (taker). Stop = mínimo dessa vela − folga.
- **C. Furo e recuperação:** uma vela de 3 min negoceia abaixo de S − z (o furo); em ≤ 5 velas de 3 min,
  contando com a do furo, uma vela fecha acima de S. Entra à abertura da vela seguinte (taker). Stop =
  mínimo desde o furo − folga. Se o nível morrer entretanto, cancela.

### Stop, alvo e saída

- **Stop:** se ficar a menos de 0,4% da entrada, alarga-se para 0,4%. Se ficar a mais de 1,5%, não há trade.
- **Alvo:**
  - *meio:* (S + R) / 2;
  - *longe:* R − z.
  - É ordem limite em repouso (maker).
- **Filtro:** ganho/risco = (alvo − entrada) / (entrada − stop) ≥ 2, avaliado com os níveis conhecidos antes
  da vela de entrada. Senão, não há trade.
- **Saída:** primeiro toque no stop (taker + slippage; com gap sai à abertura), no alvo (maker), ou tempo
  máximo de 6 h (fecho da vela de 3 min, taker). Na vela de entrada só conta o stop.
- **Alavancagem da exchange:** min(25, ⌊1 / (2 × stop + 0,5%)⌋), com margem de manutenção de 0,5%. Por
  construção, a liquidação fica a mais do dobro da distância do stop. Mesmo assim é simulada.
- Funding nos instantes de funding, enquanto a posição está aberta.

### Controlos

- **Rutura (espelho):** quando uma vela de 15 min fecha para lá de um nível ativo por mais de 0,5 × ATR,
  entra no sentido da rutura à abertura seguinte (taker). Stop no outro lado da zona (S + z para uma quebra
  em baixa) + folga, com o mesmo mínimo e máximo. Alvo a 2 R, 6 h. Contextos a e b.
- **Direção aleatória:** as mesmas entradas (instante, preço, tipo de ordem), a mesma distância de stop e
  de alvo e o mesmo tempo máximo, com a direção sorteada. 20 sementes por variante.

### Conta e regras de risco (simulação da carteira)

- Capital inicial 1000; risco de 1% do capital atual por trade.
- Exposição total ≤ 10× o capital.
- No máximo 1 posição por moeda (aplicado na geração dos trades), 3 no total e 2 no mesmo sentido.
- **Travão diário:** com −3 R realizados no dia UTC, não abre mais nada nesse dia.
- Aproximação: os trades recusados pela carteira não libertam a moeda para outro trade.

### Custos (% do nocional por lado)

| Cenário | Maker | Taker | Slippage nas ordens a mercado |
|---|---:|---:|---:|
| Otimista | 0 | 0,04 | 0,01 |
| Base | 0,02 | 0,055 | 0,03 |
| Conservador | 0,02 | 0,055 | 0,08 |

### Esclarecimentos de implementação (escritos antes de correr)

- **Rearme, para as três entradas:** depois de um gatilho, o nível fica desarmado até uma vela de 3 min fechar
  do lado de onde o preço vem (acima de S + z para um suporte, abaixo de R − z para uma resistência).
  - Um furo que não recupere em 5 velas também desarma.
  - Um nível acabado de ativar só arma depois de um desses fechos.
- **Mais de um nível tocado na mesma vela (entrada A):** enche o nível mais próximo da abertura.
- **Níveis, ATR e tendência:** são os conhecidos no início da vela de 3 min em que se entra. Incluem a vela de
  15 min que fechou nesse instante, mas nunca uma que ainda esteja a decorrer.

## Grelha

3 entradas (A, B, C) × 2 alvos (meio, longe) × 2 contextos (a, b) = 12 variantes, mais a rutura em 2
contextos.

**Principal, fixada agora: C + longe + b.** As outras 11 servem para ler a hipótese. O melhor resultado
entre 12 é suspeito por definição.

## Gates (cenário base, exceto I2)

| Gate | Critério |
|---|---|
| I1 | R médio líquido > 0 e limite inferior do IC 95% > 0 (bootstrap em blocos semanais) |
| I2 | R médio líquido > 0 no cenário conservador |
| I3 | R médio líquido acima do máximo das 20 sementes de direção aleatória |
| I4 | ≥ 60% dos trimestres positivos na simulação da conta, e nenhum trimestre pior que −15% |
| I5 | Simulação da conta: pior queda ≤ 25% e zero liquidações |
| I6 | ≥ 300 trades em ≥ 100 dias distintos |

**Veredicto:**
- Todos → candidata (falta o período trancado e o paper trading).
- I2 + I4 + I5 com R médio ≥ +0,05 → candidata a paper.
- Senão → rejeitada.

## Leitura prevista

- **Se nada passar:** o range trading de 15 min / 3 min com estas regras não paga os custos. Antes de pensar
  em afinações, vale a pena ver se a rutura se sai melhor (seria informação sobre o comportamento dos
  níveis).
- **Afinações depois de ver os resultados** (níveis diários, números redondos, volume) são hipóteses novas,
  com pré-registo próprio.
