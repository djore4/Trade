# Procura de edge em cripto: tudo o que sabemos (1 de janeiro de 2027)

Documento autónomo, para ser lido por outra ferramenta de IA ou por uma pessoa sem contexto. Junta todas as hipóteses testadas, as regras exatas, os números, os erros cometidos e o que ficou por testar. Foi escrito para ser questionado.

> **Errata (2027-01-01, depois da primeira versão):** o resultado do `xsm-w` em jun–nov/2026 (+2,9%/ano, Sharpe 0,13, percentil 66, −1,6% com custos altos) tinha um erro de dados. Corrigido: +15,0%/ano, Sharpe 0,62, percentil 73, +10,6% com custos altos. Os pontos 4, 6 e 7 da secção 9 já foram testados. Ver `docs/resultado-autopsia-xsm.md` e `docs/preregisto-replica-publica.md`.

## 0. Instruções para quem lê

**O que se pede:**
1. Encontrar erros de método que possam esconder edge, ou que possam ter fabricado o pouco que parece existir.
2. Propor melhorias testáveis ao único efeito que resistiu (secção 5).
3. Propor fontes de informação ou horizontes que não estejam nas secções 6 e 7.
4. Ordenar as propostas por valor esperado face ao custo de as testar.

**Formato de cada proposta:**
- hipótese numa frase e razão económica (quem perde o dinheiro que nós ganhamos, e porque continua a perder);
- dados necessários e onde se obtêm;
- regra exata, sem parâmetros em aberto;
- rotação esperada e custo de equilíbrio;
- número de observações independentes e poder estatístico do teste;
- o que faria rejeitar a ideia.

**O que não ajuda:**
- voltar a propor o que está na secção 6 sem informação nova;
- indicadores, padrões ou parâmetros diferentes sobre as mesmas velas;
- mais alavancagem como solução (multiplica ganhos, perdas e custos por igual);
- taxa de acerto como argumento: acertar 19–27% com ganhos médios de 2,4–3,6 R foi, nos nossos testes, exatamente o que o acaso dá.

**Convenções:**
- **R** = múltiplo do risco do trade (distância ao stop). **Bruto** = antes de custos. **Líquido** = depois de custos e funding.
- **[a; b]** = intervalo de confiança a 95%, por bootstrap de blocos semanais, salvo indicação.
- **IC ×100** = correlação de ordem entre uma variável e o retorno seguinte, multiplicada por 100.
- **Percentil face ao acaso** = posição entre 100 carteiras aleatórias com a mesma construção.
- **OI** = open interest. **pb** = pontos base (0,01%).
- **Descoberta** = período onde se desenvolveu. **Trancado** = período guardado para um só teste final.
- As passagens marcadas **[Nota de compilação]** são leituras feitas ao juntar este documento. Não foram testadas.

## 1. Resumo

- **Intradiário (minutos a 24 h): nada com vantagem confirmada depois de custos.** Foram testados um motor de sinais, range trading, cascatas, 25 gatilhos clássicos, aprendizagem automática, níveis, zonas, fluxo agressor, livro agregado, spot face a perpétuo, divergências e varrimentos. O bruto por trade ficou quase sempre perto de zero.
- **Há informação estatística a curto prazo, mas vale menos do que custa.** Exemplos: IC de 0,05 (t de 7 a 11) no modelo de aprendizagem automática; reversão de 1–24 h entre moedas.
- **Um efeito sobreviveu a um teste independente pré-registado: o momentum entre moedas, semanal (`xsm-w`).** Sharpe líquido de 1,09 em 2020–2026 e de 1,00 em 2018–2020. No semestre mais recente (jun–nov/2026) deu 0,13.
- **Um segundo é promissor: a tendência por moeda a 3 dias (`tsm-3d`).** Sharpe líquido de 0,57 e 0,95 nas mesmas duas amostras. Tem prova mais fraca.
- **Nenhum está provado.** Estão em paper trading desde 21 e 25 de dezembro de 2026. Não há dinheiro real nem execução ligada.

## 2. Objetivo e restrições

- **Objetivo:** um sistema automático com vantagem provada, que corra sozinho, com ganhos pequenos e recorrentes que se capitalizam.
- **Mercado:** perpétuos USDT na Bybit, long e short.
- **Capital:** pequeno, de retalho. Sem colocation nem comissões de market maker.
- **Perfil preferido pelo dono do projeto:** intradiário, 20 moedas líquidas, alavancagem da exchange de 5 a 25×. O horizonte está aberto se a vantagem estiver noutro sítio. Um modelo de caixa negra é aceite.
- **Desenho de trade pretendido:**
  - entrada junto ao ponto de invalidação, com stop apertado e estrutural, sem valores fixos;
  - entrada em 3 ou 5 min com contexto de tempos maiores, de preferência com ordem limite;
  - take-profits parciais, saída total em sinais de exaustão, stop para a entrada ou para lucro depois de uma rutura;
  - sem reentrada depois de um stop.
- **Caminho obrigatório:** pré-registo → backtest com custos → amostra independente → paper → dinheiro real pequeno.

**Alavancagem.** Distingue-se a da exchange (margem presa) da exposição real (`risco por trade ÷ distância do stop`). Em margem isolada, com manutenção de ~0,5%, a liquidação fica a cerca de −9,5% a 10×, −4,5% a 20× e −3,5% a 25×. Regra: stop a menos de metade dessa distância.

## 3. Dados e método

### 3.1 Dados usados

| Fonte | Conteúdo | Período |
|---|---|---|
| Arquivo público da Binance, futuros USDT-M | Velas de 1 min a 1 dia com volume comprador agressor; funding | 2020 → nov/2026 |
| `metrics` da Binance | OI, rácios long/short, rácio taker, a 5 min | 2020-09 → (usado sobretudo desde 2022) |
| `bookDepth` da Binance | Profundidade acumulada a ±1–5% do preço, a cada ~30 s | 2023 → |
| Spot da Binance | Velas; BTC com volume agressor | 2018 → |
| Coinbase BTC-USD | Velas de 1 min | 2023 → |
| Índice de prémio do perpétuo | 1 min | 2023 → |
| PAXG (proxy do ouro; correlação horária de 0,988 com o perpétuo XAU) | Velas | 2021 → |
| Macro: Fed, Tesouro dos EUA, CBOE, Fear & Greed | Com o atraso de publicação aplicado | 2020 → |
| Wikipedia, LunarCrush | Atenção do público | 2015 → / cerca de 2 anos |

A Binance serve de proxy da Bybit. A API da Bybit não está acessível no ambiente de investigação.

### 3.2 Regras do laboratório

- Decisão só com velas fechadas; entrada na abertura da vela seguinte. Testes automáticos alteram o futuro e confirmam que o passado não muda.
- Na mesma vela, o stop conta antes do alvo. Uma ordem limite só executa se o preço **passar** o limite.
- Funding real liquidado, quando disponível.
- Pré-registo em commit antes de correr, com uma configuração principal.
- Aprendizagem automática com validação progressiva trimestral: treino só com o passado.
- **Controlos acrescentados ao longo do trabalho, hoje obrigatórios:**
  - o mesmo trade (lado, stop e alvo) numa hora ao acaso da mesma moeda, ±15 dias;
  - 100 carteiras aleatórias com a mesma construção, nunca uma só semente;
  - resultados separados por regime;
  - poder estatístico calculado antes de fixar o critério. Abaixo de ~40%, o teste não decide.

### 3.3 Custos, sempre sobre o valor total da posição

| Cenário | Maker | Taker | Slippage a mercado |
|---|---:|---:|---:|
| Otimista | 0 | 0,04% | 0,01% |
| Base | 0,02% | 0,055% | 0,03% |
| Conservador | 0,02% | 0,055% | 0,08% |

- Valores por lado, nos motores intradiários. Alguns estudos no BTC usam derrapagens de 0,01–0,02%.
- Carteiras: 0,08 / **0,17** / 0,30% por ida e volta. Spot 2018–2020: 0,30%.
- **Custo de equilíbrio** = custo por ida e volta com que o líquido fica a zero.

### 3.4 Universos

- **Núcleo, 20 moedas fixas (viés de sobrevivência conhecido):** BTC, ETH, SOL, ZEC, XRP, HYPE, NEAR, DOGE, 1000PEPE, ENA, ADA, SUI, AAVE, LINK, WLD, BNB, XMR, AVAX, APT, TRX.
- **Dinâmico, sem olhar para o futuro:** top 50 da Binance por mediana do volume a 30 dias, ≥ 20 M$/dia, idade ≥ 60 dias, revisto à segunda-feira. Inclui moedas retiradas. Foram 328 moedas diferentes em 2020–2026.
- **Spot 2018–2020:** a mesma regra com ≥ 2 M$/dia. Mediana de 15 moedas por semana, 49 no total.

### 3.5 Que períodos já foram vistos

| Período | Usado por | Estado |
|---|---|---|
| 2018-01 → 2020-06 (spot) | Confirmação do `xsm-w` e reteste de 9 carteiras | Gasto para carteiras de tendência e momentum |
| 2020-01 → 2022-11 (BTC) | Teste da sazonalidade horária | Gasto para sazonalidade do BTC |
| 2020-07 → 2026-05 | Descoberta das carteiras | Gasto |
| 2022 ou 2023 → 2026-05 | Todos os estudos intradiários | Gasto |
| 2026-06 → 2026-11 | `xsm-w` (trancado), motor f2c, varrimento do intervalo | **Parcialmente gasto** |
| A partir de 21/12/2026 | Paper trading | Única fonte nova e limpa |

**[Nota de compilação]** Alguns relatórios dizem que jun–nov/2026 está "intacto". Só é verdade para as famílias que nunca o usaram: eventos, aprendizagem automática, níveis, zonas v6 e divergências. O f2c (20 moedas) e o varrimento (30 moedas) correram até 30/11/2026.

## 4. Factos de mercado medidos

**Custo face ao movimento** (20 moedas, dez/2025–mai/2026)

| Horizonte | Movimento mediano | Taker, ida e volta (~0,17%) | Maker (~0,04%) |
|---|---:|---:|---:|
| 15 min | 0,19% | 90% do movimento | 21% |
| 1 h | 0,37% | 46% | 11% |
| 4 h | 0,78% | 22% | 5% |
| Amplitude do dia | 5,4% | 3% | 1% |

- **Liquidez na Bybit (20/12/2026):**
  - moedas 1–20: spread mediano de 2,1 pb e 458 mil $ de profundidade a ±0,5%;
  - moedas 21–50: 1,9 pb e 106 mil $;
  - a partir da 101.ª: o spread passa de 7 pb.
- **Largura de um nível no BTC:** a penetração mediana para lá de um suporte ou resistência é 0,54%, contra 0,42% em níveis falsos. Um nível é uma zona com ~0,5% de largura.
- **Chegar a +1% antes do stop, no BTC** (1 min, mar–mai/2026): 9,5% das vezes com stop de 0,1%; 16% com 0,2%; 22% com 0,3%.
- **Cenários a 4 h** (30 moedas, 2021–mai/2026, ±0,6 ATR de 1 h): alta 28%, lateral 44%, baixa 28%. A 12 h (±1 ATR): 29 / 41 / 30.
- **Deriva:** um short em altcoins numa hora ao acaso, com a geometria das zonas v6, rendeu +0,23 R em 2022–26. Uma estratégia que shorte mais parece boa sem o ser.

### 4.1 Informação de cada variável, entre moedas

IC ×100 com o retorno das 24 h seguintes, ajustado à volatilidade; jan/2023–mai/2026. ★ = resiste à correção para testes múltiplos. "Recente" = média de 2026-T1 e T2 no top 50.

| Variável | Top 50 dinâmico | Trimestres com o mesmo sinal | Recente | 20 moedas fixas |
|---|---:|---:|---:|---:|
| ATR% (volatilidade) | −5,0 ★ | 100% | −1,6 | −4,9 ★ |
| Volatilidade realizada 24 h | −4,7 ★ | 100% | −1,7 | −4,8 ★ |
| Correlação com o BTC, 7 dias | +3,8 ★ | 86% | +0,2 | +0,5 |
| RSI 14 (1 h) | −3,3 ★ | 86% | −2,8 | −1,2 |
| Retorno 24 h | −3,2 ★ | 79% | −2,2 | −1,5 ★ |
| Distância à EMA20 | −3,0 ★ | 86% | −3,2 | −1,3 |
| Momentum 7 dias | −2,2 ★ | 79% | **+1,8** | +0,2 |
| Volume face à média (z de 7 dias) | −1,9 ★ | 93% | +0,4 | −0,6 |
| Retorno 4 h | −1,8 ★ | 86% | −2,7 | −1,2 ★ |
| Desequilíbrio agressor 4 h | −1,0 ★ | 86% | −0,5 | +0,4 |
| Funding | +0,7 | 57% | +1,1 | −0,8 |
| ADX | +0,3 | 50% | −2,3 | −0,1 |
| Variação do OI a 24 h | não medido | — | — | −0,8 |

- A 1 h o IC chega a −3,2, mas o movimento esperado é de 1–3 pb. O custo é 17 pb.
- A informação ordena moedas entre si. Não serve para escolher o momento numa moeda isolada.
- **Preço e OI a 4 h** (20 moedas, desvio face à média nas 24 h seguintes): preço a cair com OI a subir, −9,5 pb; preço a cair com OI a cair, +7,8 pb; preço a subir, ~0. É menos do que o custo.

### 4.2 Correlações no BTC (2023–mai/2026, estáveis nos 7 semestres)

| Variável | 1 h | 4 h |
|---|---:|---:|
| Distância à média de 4 h | −0,06 | −0,05 |
| Retorno a 24 h | −0,04 | −0,05 |
| Fluxo agressor no spot, 1 h | −0,04 | −0,03 |
| Variação do OI a 24 h | −0,02 | −0,04 |
| Desequilíbrio do livro a ±1% | **+0,05** | +0,035 |

A diferença entre extremos é de 2–10 pb a 4 h, contra 13 pb de custo. O prémio da Coinbase é fraco e trocou de sinal em 2025. O "spot a liderar" reverte em vez de persistir.

## 5. O que resistiu

### 5.1 `xsm-w`: momentum entre moedas, semanal

**Regra exata:**
1. Universo dinâmico, top 50.
2. Sinal: média de três retornos logarítmicos (168, 336 e 672 h), cada um dividido por `σ672 × √horas`. `σ672` é o desvio-padrão dos retornos de 1 h nas últimas 672 h.
3. Long nos 20% mais fortes, short nos 20% mais fracos.
4. Pesos proporcionais a 1/σ (σ dos retornos de 1 h em 168 h), com o mesmo risco nas duas pernas e exposição bruta de 1×.
5. Rebalanceamento a cada 7 dias às 00:00 UTC; marcação diária.

| Amostra | Duração | Líquido/ano | Sharpe líquido | Percentil |
|---|---|---:|---:|---:|
| Spot 2018-01 → 2020-06, independente (0,30%) | 2,5 anos, ~2 efetivos | +29,0% | +1,00 [−0,47; +2,38] | 97 |
| Descoberta 2020-07 → 2026-05 (0,17%) | 5,9 anos | +33,6% | +1,09 [+0,32; +1,82] | 100 |
| Trancado 2026-06 → 2026-11 (0,17%) | 6 meses | +2,9% | +0,13 [−2,05; +2,29] | 66 |

**Na descoberta:**
- Bruto +33,7%, custos −5,5%, funding recebido +5,4% ao ano. Rotação de 64×/ano; custo de equilíbrio de 1,22%; volatilidade de 30,7%/ano.
- Por ano: 2020 +61%, 2021 +66%, 2022 +22%, 2023 −22%, 2024 +26%, 2025 +33%, 2026 (até maio) +13%.
- 75% dos trimestres positivos. Pior queda de 16% com volatilidade de 15%. β ao BTC de −0,12.
- Com custos de 0,30%: Sharpe 0,96.
- 100 carteiras aleatórias: mediana −0,30, percentil 95 +0,43, máximo +0,72.

**Pernas:**
- Na descoberta, o bruto veio da perna long (+38%/ano) e a short perdeu 4%/ano.
- Isolada a 1×, a short perde 5% de preço e recebe 11,6%/ano de funding: não seleciona, vive do funding. A long isolada tem Sharpe 0,92, acima das 100 aleatórias só long (máximo 0,59).
- No período trancado inverteu-se: long −9%, short +15%.

**Sensibilidade na descoberta (Sharpe líquido):**
- rebalanceamento: diário 0,87 · 3 dias 1,10 · 7 dias 1,09 · 14 dias 1,19 · 28 dias 0,27;
- fração por perna: 10% 0,88 · 20% 1,09 · 30% 0,84.
- No spot, todos os horizontes de 1 a 28 dias deram positivo (0,81 a 1,38).

**O período trancado.** O bruto caiu de +34% para +6%/ano e o custo de equilíbrio de 1,22% para 0,25%, com o mercado a −37%/ano. Falhou o critério escrito antes (líquido > 0 com custos de 0,30%: deu −1,6%). Com um Sharpe verdadeiro de 1,09, seis meses saem negativos ~22% das vezes, por isso o teste não confirma nem desmente.

**Razões para duvidar:**
- Foi escolhida como a melhor de 8 configurações; a principal era outra (`tsm-w`).
- O Deflated Sharpe da descoberta é 0,88 com 8 tentativas e 0,80 com 17. Fica abaixo de 0,95.
- No spot, o percentil do **bruto** é 91; o líquido chega a 97 em parte por rodar menos do que as aleatórias.
- No spot havia ~3 moedas por perna, e a perna short não era executável em 2018.
- **[Nota de compilação]** Juntando só as amostras fora da descoberta (spot e trancado), o Sharpe ponderado é ~0,85, com erro-padrão ~0,59 (t ≈ 1,45). Com as três, ~1,0 (t ≈ 3), mas aí entra o enviesamento de escolha. É uma conta aproximada, com retornos independentes e custos diferentes entre amostras.

### 5.2 `tsm-3d` e `tsm-w`: tendência de cada moeda

**Regra:** o mesmo sinal; long se for positivo, short se for negativo; pesos 1/σ; exposição bruta de 1×. Rebalanceamento a 3 dias ou semanal.

| | `tsm-3d` | `tsm-w` |
|---|---:|---:|
| Líquido/ano, descoberta | +35,9% | +33,4% |
| Sharpe, descoberta | +0,57 [−0,18; +1,30] | +0,56 [−0,18; +1,33] |
| Sharpe, spot 2018–2020 | +0,95 | +0,47 |
| Percentil do bruto, descoberta / spot | 99 / 98 | 99 / 83 |
| Rotação/ano | 66× | 44× |

- Não batem comprar e segurar BTC na descoberta (Sharpe 0,69). Batem o top 50 sem fazer nada (0,42).
- A `tsm-w` ganhou 47% em 2022 e perdeu 40% em 2024. A perna short quase não rende (+0,9%/ano bruto).
- Com 9 configurações vistas no spot, a probabilidade de uma chegar ao percentil 98 por acaso é ~17%.

**Juntas:** `xsm-w` e `tsm-3d` têm correlação diária de 0,19 (descoberta) e 0,24 (spot). Com o mesmo risco, o Sharpe é 1,08 e 1,30: suaviza os anos maus, como 2023, sem melhorar o Sharpe da descoberta. É um resultado exploratório.

### 5.3 Variantes do `xsm-w` testadas e não adotadas

Regra para adotar: +0,15 de Sharpe na descoberta, sem piorar mais de 0,10 no spot.

| Variante | Descoberta | Spot | Rotação | Motivo |
|---|---:|---:|---:|---|
| Zona de tolerância de 30% | 1,10 | 1,06 | 54× | Ganho pequeno; útil para baixar custos |
| Zona de tolerância de 40% | 1,04 | 1,11 | 46× | Idem |
| Só long | 0,92 | 0,53 | 62× | Tem o risco do mercado |
| Só long, em dinheiro se menos de 50% das moedas têm tendência positiva | 1,13 | 0,34 | 34× | Piora no spot |
| Carry de funding sozinho | 0,36 | — | 57× | Bruto zero: só recebe o funding |
| Momentum + carry | 0,57 | — | 61× | Dilui |

### 5.4 Paper trading até 1/1/2027

| Carteira | Desde | Marcações | Resultado líquido |
|---|---|---:|---:|
| `xsm-w` | 21/12 | 12 | +5,0% |
| `tsm-w` | 21/12 | 12 | +2,0% |
| `tsm-3d` | 25/12 | 8 | +0,9% |

- Preços e funding da Bybit, ≥ 10 M$/dia, ~41 moedas, custo de 0,17%, sem alavancagem.
- **São 11 dias: é ruído.** O `xsm-w` oscilou entre −2,7% e +1,9% num só dia.

**Quanto tempo é preciso para concluir** (retornos semanais, teste unilateral a 5%):

| Sharpe verdadeiro | Poder em 6 meses | Anos para 80% de poder |
|---:|---:|---:|
| 0,5 | 10% | 24,8 |
| 1,09 | 19% | 5,2 (7,5 com correção para 3 carteiras) |
| 1,5 | 27% | 2,8 |

- A regra em vigor para dinheiro real, "6 meses de paper positivos" (revisão a 21/06/2027), separa mal. Passa em 78% dos casos com Sharpe de 1,09 e em 50% sem vantagem nenhuma.
- Com três carteiras sem vantagem e independentes, pelo menos uma dá positivo em ~87,5% dos casos.
- **Escala:** Sharpe ~1 com volatilidade de 15% dá ~15%/ano. Em 1 000 € são ~150 €/ano, com quedas históricas de 16–18%.

## 6. O que foi testado e rejeitado

### 6.1 Motor de 6 sinais (f2c), 15 min
- **Regra:** voto ponderado de funding, OI, cascata, impulso de volume, rutura de 48 velas e estrutura de 24 h, com regime de 1 h. Stop de 1,2–2,5 ATR; conta o primeiro toque entre stop e ~1 R; máximo de 24 h.
- **Dados:** 20 moedas, dez/2025–nov/2026, 3 186 sinais (1 524 eventos independentes).
- **Resultado:** −0,081 R [−0,128; −0,033]. Bruto de ~+0,06 R; custos de 0,14 R. Com custos maker, −0,006 R. Direção ao calhas: −0,200 R.
- **Por setup:** rutura −0,08 (84% dos sinais); funding squeeze −0,27; cascata +0,12 com n = 142, desmentida a seguir.
- **Ao vivo, 20/12–1/1:** 77 sinais, −0,32 R de média. Muito correlacionados; não são prova.
- **Defeitos:** mistura reversão com continuação; pesos à mão; a "confiança" é o score ÷ 10; ao vivo decide com a vela aberta.

### 6.2 Carteiras de baixa volatilidade e de reversão
- **Regra:** long/short 20%/20% no top 50, rebalanceamento diário ou semanal, 8 configurações, 2023–mai/2026.

| Configuração | Bruto | Líquido | Sharpe | Rotação | Custo de equilíbrio |
|---|---:|---:|---:|---:|---:|
| Combinada, diária (principal) | +15% | −30% | −1,41 | 493× | 0,05% |
| Baixa volatilidade, diária | +24% | +1% | +0,06 | 203× | 0,18% |
| Baixa volatilidade, semanal | +13% | −2% | −0,07 | 42× | 0,08% |
| Reversão 24 h, diária | +12% | −37% | −1,71 | 579× | 0,04% |
| Combinada, semanal | +13% | −3% | −0,13 | 75× | 0,08% |
| Aleatória (controlo) | +12% | −38% | −2,64 | 591× | 0,04% |

- A baixa volatilidade semanal bate 98% das aleatórias em 2020–2026, mas em 2018–2020 é negativa (percentil 11). Não se repete.
- A perna long (moedas calmas, com mais nocional) paga ~10%/ano de funding na versão semanal.
- A reversão nem antes de custos bate o acaso (percentis 39 e 14).

### 6.3 Range trading 15 min / 3 min
- **Regra:** níveis por pivôs de 15 min com 2 ou mais toques; entrada em 3 min por toque (limite), rejeição, ou furo e recuperação; stop de 0,4–1,5%; ganho/risco ≥ 2; máximo de 6 h. 12 variantes, mais 2 de rutura.
- **Dados:** 20 moedas, 2023–mai/2026, ~190 mil trades.
- **Resultado:** bruto de −0,11 a +0,02 R; líquido de −0,24 a −0,38 R. Principal −0,356 R, igual à direção sorteada (−0,347). Negativa em todos os anos e moedas.
- **Lições:** a ordem limite no nível sofre seleção adversa; o filtro de tendência não muda nada; a rutura também dá zero.

### 6.4 Cascade Fade
- **Regra:** vela de 15 min com amplitude > 1,8 ATR, volume > 2,2× e OI a cair > 1% em 2 h. Ordem limite contra a vela, a 0,25 ATR do fecho, ativa a partir de 3 min depois; alvo de 1,5 R; máximo de 4 h. 7 variantes.
- **Dados:** 20 moedas, 2022–nov/2025, ~114 mil trades (11 674 na principal).
- **Resultado:** bruto de −0,015 a 0,000 R. Principal −0,149 R [−0,178; −0,123]; 0 de 16 trimestres positivos. O filtro de OI não acrescenta nada.

### 6.5 Estudo de eventos: 25 gatilhos da literatura
- **Regra:** 25 gatilhos × 13 cenários × 30 saídas, 9 630 combinações com validação mensal e controlo de falsas descobertas.
- **Dados:** 20 moedas, 2023–mai/2026, 1,6 milhões de eventos.
- **Resultado:** nenhuma combinação foi selecionada em nenhum dos 29 meses.

R líquido (alvo 1,5 ATR, stop 1 ATR, 240 min) e diferença para o acaso no mesmo cenário, na descoberta:

| Gatilho | R | Face ao acaso | | Gatilho | R | Face ao acaso |
|---|---:|---:|---|---|---:|---:|
| Rutura de 24 h | −0,25 | −0,12 | | Divergência RSI em extremo de 24 h | −0,13 | **+0,09** |
| Rutura falhada (sweep) | −0,15 | **+0,07** | | Topo/fundo duplo | −0,23 | −0,09 |
| Rejeição no extremo do dia anterior | −0,17 | +0,02 | | Ombro-cabeça-ombro | −0,21 | −0,08 |
| Número redondo | −0,16 | −0,03 | | Triângulo | −0,21 | −0,07 |
| Rutura e reteste | −0,21 | −0,08 | | Desequilíbrio agressor 15 min | −0,20 | −0,03 |
| Squeeze de Bollinger | −0,24 | −0,07 | | Absorção | −0,17 | +0,02 |
| NR7 | −0,21 | −0,05 | | Rutura com OI a subir | −0,18 | −0,08 |
| Salto de 3 min, a favor | −0,30 | −0,15 | | Funding extremo | −0,17 | +0,01 |
| Salto de 3 min, contra | −0,17 | **+0,06** | | Início do quarto de hora | −0,18 | 0,00 |
| Rutura da 1.ª hora da sessão | −0,21 | −0,07 | | 1.ª meia hora da sessão | −0,19 | −0,02 |
| RSI 20/80 | −0,22 | −0,01 | | Hora de funding | −0,19 | 0,00 |
| Afastamento da VWAP, 2,5 σ | −0,16 | **+0,08** | | Pavio / engolfo em extremo | −0,19 / −0,21 | +0,01 / −0,01 |

**Padrão:** seguir movimentos fica abaixo do acaso; ir contra extremos fica ligeiramente acima. É real, e não chega para os custos com estas saídas.

### 6.6 Aprendizagem automática v1
- **Regra:** LightGBM, 55 variáveis, retreino trimestral, saída por tempo a 1, 4 ou 24 h.
- **Dados:** 20 moedas, a cada 15 min, 2,2 milhões de linhas, fora da amostra 2024–mai/2026.

| Horizonte, entradas | Trades | Bruto | Líquido | R líquido [99,4%] | Trimestres + |
|---|---:|---:|---:|---|---:|
| 1 h, 2% mais extremas | 12 368 | +0,054% | −0,116% | −0,194 [−0,285; −0,099] | 0% |
| 4 h, 5% | 9 043 | +0,057% | −0,113% | −0,104 [−0,198; +0,005] | 22% |
| 24 h, 2% | 384 | +0,494% | +0,324% | +0,004 [−0,743; +0,322] | 50% |
| 24 h, 5% | 1 375 | +0,325% | +0,155% | −0,049 [−0,389; +0,229] | 71% |
| 24 h, 10% | 2 889 | +0,215% | +0,045% | −0,042 [−0,273; +0,155] | 44% |

- IC de 0,048 (1 h), 0,056 (4 h) e 0,057 (24 h), com t de 10,7, 6,8 e 6,8.
- O modelo usa sobretudo Fear & Greed, VIX e volatilidade do BTC (mais de 55% do peso). São variáveis de mercado com poucas observações independentes, e o risco de sobreajuste é alto.
- **Verificação:** variáveis falsas com IC conhecido são recuperadas (0,093 → 0,090; 0,181 → 0,184). O processo funciona.

### 6.7 Níveis no BTC com stop colado (v2) e com confirmação (v3)
- **v2:** ordem limite no nível, stop a 0,05–0,20% dele, duas parciais, stop para a entrada, sem reentrada. Velas de 1 min, 8 805 trades. Resultado: −0,36 a −0,65 R. **Os níveis falsos foram melhores** (−0,27 a −0,56).
- **v3:** varridela do nível, fecho de 5 min de volta, stop atrás do pavio. 8 075 trades. Bruto −0,07 R; líquido −0,29 a −0,36 R; igual com níveis falsos. Com modelo: 173 trades, −0,33 R.

### 6.8 Reação ao nível com OI, fluxo e livro, a 3/5 min (v4)
- **Regra:** 21 237 toques em níveis de 1 h a semanais; LightGBM com sítio, contexto, fluxo, OI e livro; stop estrutural; 8 políticas de saída (2 R, parciais, nível oposto, trailing).
- **Resultado:** −0,144 R a 3 min e −0,130 R a 5 min. Com níveis falsos, −0,123 R. OI, fluxo e livro juntam ~0,05 R ao melhor décimo, que continua negativo.
- **Autópsia das entradas escolhidas:** 56% bateram no stop, e 38% dessas chegaram depois a +2 R.
- **Alargar o stop com o mesmo risco:**

| Stop | Bruto | Líquido |
|---|---:|---:|
| ×1 | +0,04 R | −0,13 R |
| ×1,5 | +0,04 R | −0,08 R |
| ×2 | +0,05 R | −0,05 R |
| ×3 (~2%) | +0,05 R | −0,02 R |

O bruto é constante: o stop apertado não capta vantagem nenhuma, só aumenta o peso dos custos.

### 6.9 Quem está a comprar: spot, Coinbase, basis, funding (v5)
- **Regra:** BTC a cada 15 min, 110 mil decisões, LightGBM, 16 combinações de lado, stop e saída.
- **Resultado:** −0,06 a −0,09 R. As variáveis novas pioram o modelo face a usar só o preço. Só preço, com limiar alto: +0,014 R [−0,17; +0,20] em 258 trades, compatível com zero.

### 6.10 Zonas e liquidez em 167 moedas (v6) e no ouro
- **Regra:** zonas de pivôs de 4 h, diárias e semanais; varrimento e recuperação, ou quebra e reteste; viés pela média de 50 dias; alvo ≥ 3 R. 3 iterações × 72 variantes, 2022–mai/2026.

| Versão | Principal | Melhor variante | Face à hora ao acaso |
|---|---:|---:|---:|
| v6.0 (1 h) | −0,19 R | +0,01 | — |
| v6.1 (4 h) | −0,09 | −0,01 | — |
| v6.2 (+ confirmação) | +0,02 [−0,15; +0,24] | +0,09 [−0,12; +0,32] | **−0,14 ± 0,09** |
| v6.3 (order flow de 1 min) | −0,06 | regra única | −0,17 ± 0,20 |
| Ouro (PAXG, 15 a 116 trades) | −0,42 a −0,58 | −0,23 | −0,22 ± 0,26 |

- Em 323 mil gatilhos, o preço andou +0,003 ATR em 24 h: as zonas não preveem nada.
- Absorção, CVD, retoma e queda do OI não separam nada: todos os decis ficam entre −0,07 e +0,03 R.
- Os varrimentos contra a tendência batem o acaso em +0,08 ± 0,03 R; a favor, perdem 0,12 ± 0,03. Em valor absoluto, os dois perdem ~0,15 R.

### 6.11 Divergência de RSI com volume a 4 h, long
- **Regra:** fundo mais baixo com RSI mais alto, RSI anterior ≤ 35, volume ≥ 2×, stop 0,1% abaixo do fundo, alvo de 3 R. 168 moedas, 2022–mai/2026, 192 variantes + 48 com entrada de 15 min.

| | Entrada a 5 min | Entrada a 15 min, stop de 15 min |
|---|---:|---:|
| Trades | 877 | 1 673 |
| R líquido | −0,06 [−0,32; +0,27] | +0,03 [−0,19; +0,26] |
| Mesmo long numa hora ao acaso | −0,33 | −0,27 |
| **Sinal − acaso** | **+0,27 [+0,02; +0,57]** | **+0,30 [+0,07; +0,53]** |
| Trimestres positivos | 39% | 33% |

- Nenhuma das 240 variantes tem intervalo acima de zero. Melhor: +0,22 R [−0,34; +0,99] a 99,5%.
- **Quanto mais curto o stop, pior** (entrada a 15 min): ≤ 0,5% −0,41 R; 0,5–1% −0,24; 1–2% +0,08; 2–4% +0,57 [−0,12; +1,08], exploratório.
- Por ano, alterna: 2022 +0,45; 2023 −0,27; 2024 +0,30; 2025 −0,24; 2026 −0,49.

### 6.12 Varrimento do intervalo a 1 h
- **Regra:** furo do extremo de 3 dias e regresso em ≤ 3 velas; entrada contra o furo; stop de 0,8–4%; metade a meio do intervalo, resto do outro lado. 30 moedas, 2023–nov/2026.
- **Resultado:** −0,139 R [−0,177; −0,101] em 6 664 trades; 0 de 16 trimestres positivos. O acaso com a mesma geometria dá −0,070: é **pior** do que o acaso, por −0,069 [−0,113; −0,025].
- **Leitura:** com stop médio de 1,84%, os custos já não explicam a perda. Um furo de 3 dias é mais vezes início de movimento do que armadilha. O sentido inverso não foi testado.

### 6.13 Sazonalidade horária no BTC
- **22–23 h UTC:** +4,9 pb e t = 3,3 em 2023–26, positiva nos 7 semestres. No teste independente (2020–nov/2022): +2,2 pb, t = 0,96. Rejeitada.
- **21–23 h UTC (secundária):** +7,6 pb (t = 3,9) na descoberta e +8,4 pb (t = 2,65) no período independente: 2020 +15, 2021 +12, 2022 −3,5. Ficou proposta para paper, mas **não está a correr**. Custo maker: ~4 pb.

### 6.14 Regime macro
- Sete variáveis em 2020–26. Só o **medo extremo** (Fear & Greed < 25) se distingue: na semana seguinte, BTC −1,3% e altcoins −2,6% (t de −2,5 e −2,2), em apenas 8 episódios e 15 comparações.
- Juros a subir e liquidez a encolher vão no sentido esperado, sem prova. Dólar e VIX: nada.

### 6.15 Situações parecidas
- Os 200 momentos mais semelhantes, entre ~120 mil, por 8 características do gráfico. O ganho aparente de +2,1% (Brier) desaparece quando se excluem todas as moedas a menos de 48 h: +0,07% ± 0,7% a 12 h e −0,6% ± 0,6% a 4 h.
- **Lição:** um vizinho de outra moeda no mesmo dia já "sabe" o resultado.

### 6.16 Leitura de gráficos por modelos de IA
- Modelos de linguagem com visão recebem 5 tempos gráficos, às cegas, e dão probabilidades a 4 h. Erro de Brier: 0,633 (21 leituras) e 0,645 (17). Repetir sempre 28/44/28 dá ~0,65. **Sem diferença visível, com amostra muito pequena.**
- Há risco de o modelo reconhecer o passado. Só o modo ao vivo conta.

### 6.17 Atenção do público
- Índice com a Wikipedia em 9 línguas, 2015–2026. Falhou os 4 critérios como alerta: 2 de 5 topos reconhecidos; 40% de acerto, contra 59% num dia qualquer.
- É usado **só como relatório descritivo** do interesse. Não é um sinal nem se pretende que seja.

## 7. Por testar

| Ideia | Situação |
|---|---|
| Saída por **exaustão** como regra própria | Pedida no desenho, nunca testada. Testaram-se alvos fixos, parciais, trailing e tempo |
| Negócio a negócio (`aggTrades`) e livro tick a tick | Só se usaram agregados de 1 min e de ~30 s |
| Liquidações reais | Usou-se só a queda do OI como substituto |
| Opções (gamma, skew, volatilidade implícita) | Nunca |
| On-chain e fluxos de ETF | Nunca como sinal |
| BTC isolado a 1–5 dias com níveis e stops largos | Só tendência semanal: Sharpe 0,12 |
| Aprendizagem automática entre moedas com horizonte de 3–14 dias | O modelo v1 parou nas 24 h |
| Execução maker das carteiras semanais | Proposta, não testada |
| Pares, cointegração, arbitragem spot–perpétuo ou entre exchanges | Nunca |
| Funding extremo por regime | Rascunho; o scan de funding a 1–24 h deu zero |
| Perpétuos de ouro, índices e ações ao fim de semana | Rascunho; falta histórico |
| Novas listagens, desbloqueios de tokens, retiradas de bolsa | Nunca |

## 8. Erros cometidos e o que ensinaram

| Erro | Efeito | Correção |
|---|---|---|
| Uma só semente como controlo aleatório | A semente usada era a melhor de 100 (Sharpe 0,91) e fez o acaso parecer bom | 100 carteiras da mesma construção |
| Período trancado de 6 meses sem calcular o poder | Um Sharpe verdadeiro de 1,09 passaria "IC acima de zero" em 12% dos casos | Calcular o poder antes |
| Direção sorteada como único controlo | Favorece quem shorta num mercado em queda | O mesmo trade numa hora ao acaso |
| Alvo lido no estado final da zona | Pequeno olhar para o futuro | Fotografado no gatilho; conclusões iguais |
| Datas em microssegundos lidas como nanossegundos | Invalidou uma simulação de carteira | Corrigido e repetido |
| Ações e ETFs tokenizados no universo | Até 20 dos 50 membros em jun–nov/2026 | Excluídos antes de abrir o período trancado |
| Fórmula do Deflated Sharpe sem conversão de escala | Exigia um Sharpe anual de 27,9 em vez de 0,60 | Corrigida; nunca tinha sido usada num veredicto |
| Decisão ao vivo com a vela ainda aberta | Sinais de volume mais fracos do que no backtest | Decidir só no fecho |
| Setup escolhido depois de ver (cascata, +0,12 R) | Desapareceu com 80 vezes mais trades | Pré-registo e dados novos |

**Verificado, sem efeito nas conclusões:** contar o stop antes do alvo só afeta 0,54% dos stops a 1 h e 0,16% a 4 h. Simular em 15 min ou em 1 min deu o mesmo resultado (−0,020 contra −0,021 R).

**Lições gerais:**
1. Stops curtos foram piores ou, na melhor hipótese, neutros. Com 0,4–0,5% de stop, os custos valem 0,23–0,38 R por trade.
2. Ordens limite em níveis enchem quando o preço os atravessa. O custo baixa e a seleção piora.
3. Variável com informação não é estratégia: um IC de 3–5 não paga rotações de 500× por ano.
4. Os pequenos sinais intradiários apontam para **reversão**; a 3–28 dias, entre moedas, apontam para **continuação**.
5. Um sistema "quase zero" com muitos trades é ruína: −0,03 R por trade, com 0,75% de risco e ~200 trades por mês, deu −48% em 6 meses.

## 9. Pontos onde a análise pode estar errada

Todos são **[Nota de compilação]**: dúvidas abertas para quem lê, sem teste feito.

1. **Salto de 3 min, contra o movimento.** O retorno médio aos 60 min foi +0,18%, em 11 944 eventos (3 643 horas distintas), igual ao custo taker. Com stop e alvo em ATR perde −0,17 R. É a maior média bruta da tabela de gatilhos. Falta saber:
   - se vem de poucos dias de pânico;
   - se sobrevive com saída por tempo e sem stop;
   - que parte é executável.

   Contra: o Cascade Fade, parecido mas em velas de 15 min, deu zero.
2. **Aprendizagem automática a 24 h.** Foi rejeitada com poucos trades e intervalos enormes. É inconclusiva, não negativa. O R médio e o líquido em % contam histórias diferentes (+0,32% por trade contra +0,004 R), provavelmente porque o R dá mais peso às moedas calmas.
3. **Divergência a 4 h.** Bate a hora ao acaso em ~0,3 R nas duas versões, que partilham quase os mesmos sinais. Pode servir de filtro ou com stop de 2–4%, mas exige dados novos.
4. **Dia do rebalanceamento.** Não há registo de o `xsm-w` ter sido testado com outros dias ou horas de início. O Sharpe de 1,09 pode depender do dia. Dividir a carteira por 7 dias desfasados seria um teste barato.
5. **Janelas do sinal.** As de 7, 14 e 28 dias foram fixadas à partida. Não há registo de sensibilidade a outras.
6. **Moedas retiradas de bolsa.** Ficam ao último preço e saem no rebalanceamento seguinte. Em colapsos, isto pode favorecer ou prejudicar o resultado. Não foi medido quanto do `xsm-w` vem destes casos.
7. **Concentração.** Não se mediu quanto do resultado vem de poucas moedas ou semanas.
8. **Controlo de risco da carteira.** Não há registo de teste a volatilidade-alvo dinâmica, limites por moeda ou redução em quedas.
9. **Multiplicidade global.** Cada estudo corrige os seus próprios testes. Nunca se corrigiu o conjunto.
10. **Enfraquecimento.** Várias variáveis perderam força em 2026 (volatilidade, correlação com o BTC), e o momentum de 7 dias mudou de sinal a favor da continuação. Não se sabe se é regime ou arbitragem.
11. **Proxy.** Tudo foi medido na Binance. Spread, funding e execução na Bybit só começaram a ser observados em dezembro de 2026.

## 10. Perguntas concretas

1. Que evidência publicada há de momentum entre criptomoedas **depois de 2024**, líquido de custos? A queda de +34% para +6%/ano é compatível com arbitragem?
2. Como melhorar o `xsm-w` sem gastar graus de liberdade: carteiras desfasadas, combinação de horizontes, volatilidade-alvo, neutralização do beta?
3. Que regra de decisão para junho de 2027 usa as quatro fontes (2018–2020, descoberta, semestre trancado, paper) melhor do que "6 meses positivos"? Um critério bayesiano ou sequencial ajuda?
4. Que outros prémios estruturais, com pouca rotação, têm baixa correlação com momentum e tendência e são acessíveis a retalho?
5. Com informação intradiária de reversão no valor de 2–18 pb, existe uma forma de execução realista que a capte, ou pertence a quem faz mercado?
6. A saída por exaustão pode criar vantagem em entradas sem ela, ou só muda a distribuição dos resultados?
7. Que erro das secções 3, 8 e 9 mudaria uma conclusão, se estivermos errados?
8. Com capital pequeno e uma regra "nada vai a real sem prova", quais seriam os três testes seguintes, por ordem?

## 11. Literatura já usada

- Brock, Lakonishok e LeBaron (1992), regras técnicas simples. Lo, Mamaysky e Wang (2000), deteção algorítmica de padrões.
- Osler (2003), ordens de stop e cascatas. Crabel (1990), rutura do intervalo de abertura.
- Hudson e Urquhart (2019), análise técnica em cripto. Urquhart (2017), concentração em números redondos.
- Shen, Urquhart e Wang (2022), momentum intradiário no BTC. Wen, Bouri, Xu e Zhao (2022), momentum e reversão intradiários.
- Hansen, Kim e Kimbrough (2024), periodicidade da volatilidade e da liquidez.
- Cont, Kukanov e Stoikov (2014), desequilíbrio do fluxo de ordens.
