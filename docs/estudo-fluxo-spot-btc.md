# Estudo v5 — quem está a comprar: spot face ao perpétuo, prémio da Coinbase, basis, funding, OI e livro (BTC, 15 min)

Registado a 23/12/2026.

**Transparência:** o varrimento de correlações (secção 2) foi feito **antes** de fixar o modelo, por isso é exploratório. O teste que conta é:
- a validação progressiva trimestral (cada trimestre previsto só com o passado);
- depois, o período trancado jun–nov/2026, que nenhum estudo do BTC usou. Corre uma vez, se a descoberta passar.

## 1. Porquê

Os estudos v2 a v4 (níveis, confirmação, reação no nível com OI, fluxo e livro) deram **bruto ≈ 0**: os níveis reais não batem os falsos.

Há informação que nunca entrou: **quem** move o preço.
- **Compra no spot** (dinheiro real; a Coinbase como proxy da procura dos EUA e dos ETF).
- **Alavancagem no perpétuo:** OI, basis e funding.

A leitura clássica diz que movimentos puxados pelo spot persistem e os puxados pela alavancagem revertem.

## 2. Dados novos e o que o varrimento mostrou (correlação de ordem com o retorno futuro, 2023-01 a 2026-05)

**Dados:**
- spot BTCUSDT da Binance, 1 min, com volume comprador agressor;
- Coinbase BTC-USD, 1 min;
- índice de prémio do perpétuo, 1 min (basis em tempo real);
- funding a 8 h.

**Sinais estáveis nos 7 semestres** (o mesmo sinal em todos):

| Variável | 1 h | 4 h | Leitura |
|---|---|---|---|
| Distância à média de 4 h | −0,06 (−0,02 a −0,10) | −0,05 | Reversão de esticões de 1–4 h |
| Retorno a 24 h | −0,04 | −0,05 | Reversão |
| Posição no intervalo de 24 h | −0,04 | −0,05 | Reversão |
| Fluxo agressor spot a 1 h | −0,04 | −0,03 | Compra agressora esgota-se |
| Variação do OI a 24 h | −0,02 | −0,04 | Alavancagem a crescer antecede queda |
| Desequilíbrio do livro a ±1% | **+0,05** | +0,035 | Mais compras no livro, preço sobe |

**Contra a hipótese:**
- **O prémio da Coinbase é fraco e instável:** em 2025 trocou de sinal.
- **O "spot a liderar" não persiste:** reverte, como o resto.

**Leitura:** a correlação é estável, mas a diferença média entre extremos é pequena (2–10 bps a 4 h) face a 13 bps de custo de ida e volta. Só uma combinação seletiva, com o stop proporcional à volatilidade, pode dar dinheiro.

## 3. Desenho

- **Grelha:** uma decisão a cada 15 min. Entrada a mercado na abertura do minuto seguinte. Long e short.
- **Políticas:**
  - stop a k × ATR de 1 h (k = 1 ou 2), com mínimo de 0,15%;
  - saídas: alvo 2R; 50% a 1R e resto 3R; trailing 1R (máximo 24 h); só tempo (4 h).
  - São 16 rótulos (2 lados × 8).
- **Custos:**
  - entrada taker 0,055% + 0,01%; stop taker + 0,02%;
  - alvos maker, só com o preço a passar o alvo; tempo taker + 0,01%.
- **Modelo:** LightGBM, um por rótulo. Validação progressiva trimestral 2024-T1 a 2026-T2, com mais peso no último ano.
  - Política: escolher o rótulo com maior R previsto; entrar se ≥ limiar; uma posição de cada vez.
- **Comparação:** o mesmo modelo só com o preço (retornos, médias, posição, volatilidade, hora). Mede se o OI, o fluxo, o spot, a Coinbase, o basis, o funding e o livro acrescentam.

## 4. Critérios (os de sempre)

1. Pelo menos 200 trades fora da amostra.
2. R médio > 0 com o limite inferior do intervalo a 99,5% acima de 0 (bootstrap por semanas). O intervalo é a 99,5% porque escolher o limiar entre 5 conta como comparação múltipla.
3. Pelo menos 60% dos trimestres positivos.
4. Bater o modelo só de preço.
5. Período trancado positivo.

## 5. Resultados

**Grelha:** 110 000 pontos de decisão (15 min, 2023-01 a 2026-05). 16 rótulos: long e short × stop 1 ou 2 ATR × 4 saídas.

**Sem modelo** (entrar sempre): long −0,07 a −0,19 R; short −0,11 a −0,23 R.

| Variante | Décimos do R previsto: pior → melhor | Limiar 0 | Limiar 0,2 | Limiar 0,3 |
|---|---|---|---|---|
| Tudo (spot, Coinbase, basis, funding, OI, livro) | −0,11 … −0,01, sem ordem | −0,078 R, 1 780 trades, IC [−0,15; −0,01], 2/10 | −0,059 R, IC [−0,16; +0,04], 4/10 | −0,085 R |
| Só preço | −0,12 … +0,01 | −0,061 R, 1 200 trades | +0,003 R, 400 trades, IC [−0,16; +0,15], 6/10 | +0,014 R, 258 trades, IC [−0,17; +0,20] |

**Leitura:**
1. A correlação de ordem é estável (reversão de 1–4 h, desequilíbrio do livro, OI a 24 h). **Não se traduz em R**: a diferença média é de poucos bps, e os rótulos com stop e alvo são dominados pelo ruído e pelos custos.
2. **As variáveis novas** (spot, Coinbase, basis, funding) **pioram** o modelo face ao só preço. São ruído a este horizonte.
3. O "só preço" com limiar alto fica em ≈ 0 com intervalo enorme. Não é edge; é o que se espera do acaso depois de escolher o limiar.

**Veredicto:** rejeitado (critérios 2 e 4).

**Teste independente da sazonalidade (secção 6), 2020-01 a 2022-11:**
- **Principal, 22–23 h:** +2,2 bps, t = 0,96 → **rejeitado** (precisava de t > 2 e > 4 bps).
- **Secundário, 21–23 h:** +8,4 bps, t = 2,65 (2020 +15, 2021 +12, 2022 −3,5). Na descoberta deu +7,6 bps, t = 3,9.
  - Era descritivo. Promovê-lo agora seria escolher depois de ver.
  - Fica como **candidato a observar em paper prospetivo**, com regra fixa: long na abertura das 21:00 UTC, saída na abertura das 23:00 UTC.

## 6. Achado lateral: sazonalidade horária (registado antes do teste independente)

O varrimento por hora UTC em 2023-01 a 2026-05 tem 24 horas testadas, portanto é exploratório.
- **22:00–23:00 UTC:** positiva nos 7 semestres, média +4,9 bps, t = 3,3. Sobrevive à correção de Bonferroni para 24 horas (limiar ≈ 2,9).
- É a hora a seguir ao fecho de Wall Street e coincide com a pausa diária dos futuros CME. A explicação é plausível, mas não está provada.

**Teste independente pré-registado:** 2020-01-01 a 2022-11-30, dados que não entraram no varrimento.
- **Regra:** long na abertura das 22:00 UTC, saída na abertura das 23:00 UTC.
- **Passa se:** média bruta > 0 com t > 2 (um teste, unilateral) **e** média > 4 bps (custo de ida e volta com ordens maker).
- **Secundário e descritivo:** a janela 21–23 h e o bloco 20–24 h.

Se passar, segue para paper prospetivo. O período trancado jun–nov/2026 tem pouca potência para isto (t esperado ≈ 1,2 mesmo que o efeito seja real), por isso não é gasto aqui.
