# Pré-registo: índice de atenção do público (hipótese `atencao-v1`)

Escrito a 01/01/2027, **antes** de calcular o índice. O que está aqui não se muda depois de ver resultados; uma alteração fica escrita, com data e motivo.

**O que já tinha sido visto (o teste não é cego):** médias anuais e picos dos artigos "Bitcoin", "Cryptocurrency" e "Coinbase" na Wikipedia inglesa (picos em dez/2017 e mai/2021; 2026 em mínimos), correlações semanais com o BTC (seguem o preço, não o antecipam) e a mediana do retorno a 91 dias por percentil. Passar o gate 1 em 2017 e 2021 é, por isso, prova fraca.

## Pergunta

Um índice da atenção do público geral distingue as fases do mercado, avisa cedo de um boom e avisa perto do topo? E acrescenta alguma coisa ao preço?

## Dados

- Wikipedia, leituras diárias de utilizadores, 01/07/2015 a 30/12/2026.
  - **Bitcoin** em 9 línguas: en, es, pt, de, fr, it, tr, ru, ja.
  - **Tema** em inglês: Cryptocurrency, Coinbase, Blockchain, Ethereum.
  - **Controlo** em inglês: Stock market, Inflation, S&P 500, Gold, Interest rate.
- BTC e ETH: fecho diário da Coinbase (ETH desde mai/2016).
- **Fora do índice:** Google Trends (bloqueado neste ambiente, sem histórico oficial acessível), App Store (sem histórico grátis) e LunarCrush (a cobertura muda em 2023).

## Construção

1. Série = log da média de 28 dias. Atraso de 2 dias: em t só se usa o que existia em t−2.
2. Cada série menos a média das séries de controlo. Desconta a queda geral da Wikipedia.
3. Índice bruto = ½ mediana das 9 línguas de Bitcoin + ½ média do Tema, cada série centrada na sua média expansiva (mínimo 180 dias).
4. **P** = percentil do índice bruto nos 730 dias anteriores (mínimo 365). Primeira leitura: início de 2017.

## Estados

- **Euforia:** P ≥ 90 e BTC a 28 dias > 0.
- **Pânico:** média de 7 dias ≥ 1,5× a média dos 28 dias anteriores a esses 7 (artigo Bitcoin, mediana das línguas) e BTC a 28 dias ≤ −15%.
- **Adormecido:** P ≤ 20.
- **Despertar (alerta):** índice ≥ 1,5× a sua mediana de 180 dias durante 21 dias seguidos, com BTC a 28 dias > 0. Depois de tocar, fica calado 180 dias.

## Topos e fundos

Definidos por regra, só com o preço: topo = máximo histórico (ou máximo desde o último fundo) seguido de queda ≥ 50%; fundo = mínimo até o preço duplicar.

## Gates

1. **Distingue fases:** P médio nos 90 dias até ao topo ≥ 80 em pelo menos metade dos topos, e P médio nos 90 dias à volta dos fundos ≤ 50 em pelo menos metade dos fundos. **Se falhar, o projeto pára.**
2. **Despertar útil:** pelo menos 60% dos alertas seguidos de BTC +25% (máximo em 180 dias), e pelo menos 15 pontos acima da frequência num dia qualquer.
3. **Acrescenta ao preço:** o despertar bate um alerta só de preço (BTC cruza para cima a média de 200 dias, mesmo silêncio de 180 dias) na percentagem de acerto ou no ganho mediano a 180 dias.
4. **Serve para sair:** retorno mediano a 180 dias depois de cada episódio de euforia (episódios separados por 90 dias) abaixo da mediana de todos os dias.

**Hipótese do Into the Cryptoverse:** o autor diz que a atenção segue as altcoins e não o BTC. Teste: correlação de Spearman da variação a 28 dias do índice com a de ETH/BTC e com a do BTC, em meses não sobrepostos.

Sensibilidade (só informativa, toda reportada): multiplicador do despertar 1,25 / 1,5 / 2; euforia 80 / 90 / 95; com e sem controlo.

Com 3 a 5 ciclos nada disto prova edge. O índice não entra no bot, seja qual for o resultado.
