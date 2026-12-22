# Estudo de eventos intradiário: catálogo e protocolo (pré-registo v1)

Fixado a 22/12/2026, **antes** de correr qualquer gatilho. Uma alteração a este ficheiro depois de haver resultados cria
uma v2 com data e motivo. A v1 não é reescrita.

> Correção antes de qualquer corrida (22/12/2026): no B3, "≥ 3 ATR" passou a "≥ 1 ATR". Três ATR de 1 h em 3 minutos
> quase nunca acontece, o que deixaria o gatilho sem eventos. Nenhum resultado tinha sido visto.

## Ideia

Um gatilho é sempre "o preço alcançou um determinado valor, em determinadas condições, num determinado cenário". Para
cada vez que isso aconteceu no histórico, regista-se o que se esperaria (a direção que a literatura atribui ao padrão)
e o que realmente aconteceu a seguir. A soma desses resultados diz se há edge. O sistema afina-se com essa soma, mas
só com dados anteriores ao mês que está a ser avaliado (validação progressiva, abaixo).

O utilizador não é trader e pediu que a base seja a literatura. As fontes de cada família estão indicadas.

## Dados

- Arquivo público da Binance, futuros USDT-M: velas de 3 min (com volume comprador agressor), funding e OI a 5 min.
- As 20 moedas da lista fixa `core-2026-12`.
- **Descoberta e validação progressiva:** jan/2023 – mai/2026 (2022 só serve para aquecer indicadores).
- **Período final intocado:** jun – nov/2026. Só é descarregado e corrido uma vez, no fim, com as regras já escolhidas.

## Unidades

- Tudo em múltiplos do **ATR de 1 h (14 períodos)** no momento do gatilho, para que BTC e alts sejam comparáveis.
- Entrada na abertura da vela de 3 min seguinte ao gatilho. Não há entrada no próprio preço do gatilho.

## Cenário (contexto) registado em cada evento

| Variável | Valores |
|---|---|
| Tendência 4 h | alta / baixa / lateral: preço face à EMA 50 de 4 h e inclinação da EMA (±0,5 ATR de 4 h em 24 h) |
| Volatilidade | baixa / média / alta: tercil do ATR de 1 h face aos últimos 30 dias da mesma moeda |
| Sessão (UTC) | Ásia 00–07, Europa 07–13, EUA 13–21, fim de dia 21–24 |
| BTC 1 h | a favor / contra a direção do evento (só nas alts) |

Cada gatilho é avaliado no total e em cada valor de cada variável, um de cada vez (não em cruzamentos), para limitar o
número de testes.

## Catálogo de gatilhos

A direção indicada é a da literatura ou da prática corrente. O teste mede-a, não a assume.

### A. Níveis e ruturas
Fontes: Brock, Lakonishok e LeBaron (1992), regra *trading range break*; Osler (2003) e NY Fed SR 150, ordens de stop
concentradas logo para lá de níveis e números redondos, que provocam cascatas; Hudson e Urquhart (2019).

| Id | Gatilho | Direção |
|---|---|---|
| A1 | Fecho de 15 m acima do máximo (abaixo do mínimo) das últimas 24 h | continuação |
| A2 | Ultrapassa o máximo (mínimo) de 24 h em ≥ 0,1 ATR e volta a fechar para dentro em ≤ 3 velas de 3 min (rutura falhada / *sweep*) | reversão |
| A3 | Toca o máximo (mínimo) do dia UTC anterior vindo de dentro e a vela de 15 m fecha a rejeitar (≥ 0,3 ATR do extremo) | reversão |
| A4 | Atravessa um número redondo (o múltiplo "redondo" mais próximo a ~1% do preço: 1000 no BTC, etc.) e fecha 0,2 ATR para lá | continuação |
| A5 | Rutura de A1 seguida de reteste do nível em ≤ 2 h sem fechar do outro lado | continuação |

### B. Compressão e expansão da volatilidade
Fontes: Crabel (1990), NR4/NR7 e *opening range breakout*; Bollinger, *squeeze*; Wen et al. (2022), o comportamento
muda depois de saltos de preço.

| Id | Gatilho | Direção |
|---|---|---|
| B1 | Largura das Bandas de Bollinger (20, 2) de 15 m no mínimo de 5 dias, depois fecho fora da banda | continuação |
| B2 | Vela de 1 h mais estreita das últimas 7 (NR7), depois rutura do seu máximo ou mínimo | continuação |
| B3 | Movimento de 3 min ≥ 1 ATR (de 1 h) com volume ≥ 5× a mediana dos 3 min das últimas 24 h: salto | as duas: continuação e reversão |
| B4 | Intervalo da primeira hora de cada sessão (Ásia, Europa, EUA), depois rutura do seu máximo ou mínimo | continuação |

### C. Extremos e reversão
Fontes: Wilder, RSI; literatura de velas japonesas testada em cripto intradiário (ScienceDirect 2026: os padrões de baixa
mostram previsibilidade depois de custos, com teste SPA); reversão de curto prazo de Wen et al. (2022).

| Id | Gatilho | Direção |
|---|---|---|
| C1 | RSI(14) de 15 m abaixo de 20 (acima de 80) e depois volta a cruzar 25 (75) | reversão |
| C2 | Distância à VWAP das 24 h ≥ 2,5 desvios | reversão para a VWAP |
| C3 | Engolfo de 15 m no extremo de 24 h (até 0,5 ATR dele) | reversão |
| C4 | Vela de 15 m com pavio ≥ 2/3 da amplitude, no extremo de 24 h | reversão |
| C5 | Divergência: novo máximo (mínimo) de 24 h com RSI de 15 m abaixo (acima) do RSI no máximo anterior | reversão |

### D. Formas gráficas
Fonte: Lo, Mamaysky e Wang (2000), deteção algorítmica sobre os extremos locais de uma série alisada. Os autores notam
que os padrões trazem informação adicional, mas que isso não garante lucro depois de custos.

| Id | Gatilho | Direção |
|---|---|---|
| D1 | Topo (fundo) duplo em 15 m: dois extremos a ≤ 0,3 ATR um do outro, separados por ≥ 2 h; o gatilho é o fecho a romper o vale (pico) do meio | reversão |
| D2 | Ombro-cabeça-ombro (e invertido) em 15 m, pela definição de Lo et al.; o gatilho é o fecho a romper a linha do pescoço | reversão |
| D3 | Triângulo: 4 extremos alternados convergentes (máximos a descer, mínimos a subir), depois rutura | na direção da rutura |

### E. Fluxo e posicionamento
Fontes: literatura de desequilíbrio do fluxo de ordens em futuros cripto (arXiv 2602.00776: efeito monótono do
desequilíbrio no retorno de curto prazo); *quarter-hour effect* (arXiv 2607.09426); Osler, cascatas.

| Id | Gatilho | Direção |
|---|---|---|
| E1 | Desequilíbrio comprador-vendedor agressor de 15 m no 2% superior (inferior) da moeda nos últimos 30 dias | continuação |
| E2 | Absorção: venda (compra) agressiva no 5% extremo com movimento de preço < 0,2 ATR no mesmo período | reversão (a favor de quem absorve) |
| E3 | Rutura A1 com subida de OI ≥ 1% na mesma hora vs. rutura A1 com OI a descer | continuação (só com OI a subir) |
| E4 | Funding no 5% extremo da moeda, nas 2 h antes da liquidação | contra quem paga |

### F. Tempo
Fontes: Hansen, Kim e Kimbrough (2024), periodicidades por hora e dentro da hora ligadas a algoritmos e ao funding;
Shen, Urquhart e Wang (2022), a primeira meia hora prevê a última; arXiv 2607.09426, *quarter-hour effect*.

| Id | Gatilho | Direção |
|---|---|---|
| F1 | Desequilíbrio agressor nos primeiros 3 min de cada quarto de hora no 10% extremo | continuação durante esse quarto de hora e a hora |
| F2 | Movimento da primeira meia hora de cada sessão ≥ 0,5 ATR | continuação até ao fim da sessão |
| F3 | Horas de funding (00, 08, 16 UTC): sinal do retorno da hora anterior | reversão na hora seguinte |

## O que se mede depois de cada evento

Nenhum alvo é fixado à partida. Para cada evento guarda-se o percurso:

- retorno a 15, 60, 240 min e no fim da sessão;
- melhor e pior excursão (MFE e MAE) em ATR, e o minuto em que acontecem;
- resultado numa grelha de saídas: alvo {0,5; 1; 1,5; 2; 3} ATR × stop {0,5; 1; 1,5} ATR × limite de tempo {60; 240} min.
  Stop e alvo na mesma vela contam como stop.

Resultado em R (múltiplos do risco) depois de custos:
- **base:** 0,17% ida e volta, taker;
- **conservador:** 0,25%;
- **otimista:** entrada maker, 0,10%.

## Comparação: contra o quê

Para cada evento, a mesma regra de saída aplicada a **entradas ao acaso**, na mesma moeda, no mesmo cenário (tendência
e volatilidade) e na mesma sessão, com a mesma direção. Um gatilho só tem valor se bater este acaso. Ganhar dinheiro
num mercado em alta só por estar comprado não conta.

## Avaliação: validação progressiva

1. Para cada mês M de 2024 a mai/2026, com dados de jan/2023 até ao fim de M−1:
   - calcula-se cada combinação gatilho × cenário × saída;
   - fica selecionada se tiver ≥ 100 eventos independentes, se a expectativa depois de custos base for positiva com
     controlo de falsas descobertas (Benjamini-Hochberg, q = 0,10, sobre todas as combinações), e se bater o acaso.
2. As combinações selecionadas são "negociadas" no mês M, e o resultado do mês M vai para o registo fora da amostra.
3. **O registo fora da amostra, somado mês a mês, é a medida honesta do sistema.** É isto que afina o sistema sem o
   enganar: cada mês só usa o passado.
4. Também se mede a perda de força. Uma combinação cuja expectativa dos últimos 3 meses (fora da amostra) fique
   negativa é desligada.

Eventos independentes: os eventos da mesma combinação na mesma hora (em várias moedas) contam como um. Os intervalos de
confiança vêm de bootstrap por blocos de 7 dias.

## Critérios para seguir para paper trading

1. Registo fora da amostra ≥ 300 eventos independentes.
2. R médio por evento, depois de custos base, com intervalo de 95% todo acima de 0.
3. Positivo em ≥ 60% dos trimestres fora da amostra e em ≥ metade das moedas.
4. Melhor do que o acaso no mesmo cenário.
5. Positivo no período final intocado (jun – nov/2026), corrido uma só vez.

Se nada passar, o resultado é "não há edge nestes padrões", e fica registado como tal.

## O que este estudo não faz

- Não escolhe a alavancagem. A alavancagem só muda o tamanho de cada ganho e perda, não a expectativa em R. Escolhe-se
  depois, a partir da pior sequência de perdas.
- Não usa o livro de ordens histórico (bookDepth da Binance, desde 2023). Fica para uma v2, se o fluxo (família E)
  mostrar alguma coisa.
- Não testa cruzamentos de cenários. Com 25 gatilhos × 12 cenários × 30 saídas já há ~9000 combinações. Por acaso,
  centenas pareceriam boas, e por isso há controlo de falsas descobertas e validação fora da amostra.

## Referências

- Brock, Lakonishok e LeBaron (1992), *Simple Technical Trading Rules and the Stochastic Properties of Stock Returns*, Journal of Finance.
- Lo, Mamaysky e Wang (2000), *Foundations of Technical Analysis*, Journal of Finance. https://www.nber.org/papers/w7613
- Osler (2003), *Currency Orders and Exchange Rate Dynamics*, Journal of Finance; Osler, *Stop-Loss Orders and Price Cascades*, NY Fed SR 150. https://www.newyorkfed.org/medialibrary/media/research/staff_reports/sr150.html
- Crabel (1990), *Day Trading with Short Term Price Patterns and Opening Range Breakout*.
- Hudson e Urquhart (2019), *Technical Trading and Cryptocurrencies*. https://centaur.reading.ac.uk/85715/
- Shen, Urquhart e Wang (2022), *Bitcoin Intraday Time Series Momentum*, Financial Review. https://onlinelibrary.wiley.com/doi/abs/10.1111/fire.12290
- Wen, Bouri, Xu e Zhao (2022), *Intraday Return Predictability in the Cryptocurrency Markets: Momentum, Reversal, or Both*. https://ideas.repec.org/a/eee/ecofin/v62y2022ics1062940822000833.html
- Hansen, Kim e Kimbrough (2024), *Periodicity in Cryptocurrency Volatility and Liquidity*, Journal of Financial Econometrics. https://arxiv.org/abs/2109.12142
- *Intraday price forecasts using candlestick patterns in cryptocurrency markets* (2026). https://sciencedirect.com/science/article/pii/S1059056026002716
- *Explainable Patterns in Cryptocurrency Microstructure* (2026). https://arxiv.org/abs/2602.00776
- *The Quarter-Hour Effect: Periodic Algorithmic Trading and Return Predictability in Cryptocurrency Futures* (2026). https://arxiv.org/pdf/2607.09426
- Urquhart (2017), *Price Clustering in Bitcoin*, Economics Letters: concentração em números redondos, sem padrão nos retornos depois deles.
