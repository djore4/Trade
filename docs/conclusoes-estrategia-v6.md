# Conclusões — Estratégia v6 «Zonas e liquidez» (24/12/2026)

**Veredicto: sem edge, rejeitada.** Com regras fixas, as zonas não escolhem um momento de entrada melhor do que o acaso:
- em 167 moedas de cripto e no ouro;
- com e sem order flow;
- com o mercado a subir e a descer.

Seis estudos de reação a níveis (v2 a v6) dão o mesmo resultado. Considero a família fechada.

Pormenores e diário completo: `docs/estrategia-zonas-v6.md`. Código: `backtest/zones/`.

---

## 1. O que foi testado

As regras vêm do conhecimento recolhido (Litterio), aplicadas de forma automática:

| Passo | Regra |
|---|---|
| Viés | Tendência diária: fecho acima ou abaixo da média de 50 dias |
| Zonas | Pivots semanais, diários e 4H; retângulo do pavio ao corpo; duram 60 dias |
| Gatilho | Sweep e recuperação, ou quebra e reteste, sempre com fecho de vela |
| Order flow | Absorção como confirmação, nunca sozinha |
| Stop | Atrás do extremo, com folga de 0, 0,25 ou 0,5 ATR |
| Alvo | A zona oposta; só há trade se pagar pelo menos 3R já com custos |
| Risco | 1% por trade, 2 entradas por dia, 3 posições, uma zona morre com 2 perdas |

- **Período e universo:** 2022-01 a 2026-05, com todos os perpétuos USDT da Binance com liquidez (167 moedas).
- **Custos reais:** comissões, derrapagem e funding.
- **Período trancado:** junho a novembro de 2026, por usar.

## 2. Como se mediu (teste fidedigno)

1. **Contra o acaso:** cada trade é comparado com **o mesmo trade** (lado, stop e alvo) feito numa hora ao acaso da mesma moeda, ±15 dias. Assim, o mercado a cair ou a subir deixa de contar como mérito da estratégia.
2. **Por regime:** os resultados separam-se em altcoins a subir ou a descer (% das moedas acima da EMA de 50 dias) e em BTC acima ou abaixo da média de 200 dias. Uma estratégia válida tem de funcionar nos dois sentidos do mercado.
3. **Gates fixados antes de correr:**
   - pelo menos 300 trades;
   - limite inferior do intervalo de confiança acima de 0;
   - pelo menos 60% dos trimestres positivos;
   - melhor do que o acaso nos dois regimes.

## 3. Resultados

| Teste | O que mudou | R por trade (principal) | Melhor variante | Face à hora ao acaso |
|---|---|---|---|---|
| v6.0 | Regras do documento em velas de 1 h | −0,19 | +0,01 | — |
| v6.1 | Gatilho em 4H, zonas D/W, viés obrigatório | −0,09 | −0,01 | — |
| v6.2 | Mais vela de confirmação | +0,02 | +0,09 (IC −0,12 a +0,32) | **−0,14 ± 0,09** |
| Ouro | Regras v6.0–6.2 no PAXG (validado contra o XAU) | −0,42 | −0,23 | −0,22 ± 0,26 |
| v6.3 | Cripto com order flow real (1 min) | −0,06 | — (regra única) | −0,17 ± 0,20 |

**R** é o ganho ou a perda por trade em múltiplos do risco, depois de custos. Nenhum teste passa os gates.

## 4. O que se aprendeu, teste a teste

- **v6.0:** as zonas não preveem a direção.
  - Sem stops nem alvos, 24 h depois do gatilho o preço andou zero (+0,003 ATR em 323 mil gatilhos).
  - O único efeito é o viés de tendência, e é pequeno demais para pagar custos.
  - 52% dos stops são atingidos na primeira hora; os custos comem 0,16 R por trade.
- **v6.1:** subir para 4H reduziu os custos, mas o resultado antes de custos continua ≈ 0.
- **v6.2:**
  - A melhor variante parece positiva, mas é ruído: o intervalo cruza zero, e com 216 variantes testadas era de esperar uma assim.
  - Contra a hora ao acaso, a variante principal perde 0,14 R.
  - O ganho dos shorts é só a queda das altcoins em 2022–26: um short numa hora qualquer ganha o mesmo.
- **Ouro, o mercado de origem do método:**
  - Todas as versões perdem, entre −0,4 e −0,6 R por trade, tanto em longs como em shorts.
  - O PAXG segue o ouro quase na perfeição: correlação de 0,988 hora a hora com o perpétuo XAU, e amplitude e pavios iguais.
- **v6.3, adaptação a cripto:**
  - O order flow real não separa nada. Os 10 decis de absorção dão todos o mesmo, tal como o CVD divergente e a entrada de compradores depois do extremo.
  - A queda do OI durante o sweep (liquidações, em 23 moedas) também não.
  - O order flow vem das velas de 1 minuto com volume agressor, ou seja, CVD exato por minuto (4,1 GB de dados).
- **Regimes:** com as altcoins a subir, os longs da estratégia perdem 0,30 R face ao acaso. As zonas falham nos dois sentidos do mercado; não é uma estratégia à espera do mercado certo.

## 5. Estratégia dinâmica: o que já existe

O momentum entre moedas (`xsm-w`) já está em paper trading:
- Compra as 20% mais fortes e vende as 20% mais fracas, neutro ao mercado.
- Na descoberta (2020-07 a 2026-05), o ganho vem sobretudo da **perna long**: +38%/ano bruto, contra −4%/ano dos shorts.
- Foi positivo em 2021 (+66%, mercado em alta), 2022 (+22%, em queda), 2024 (+26%), 2025 (+33%) e 2026 até maio (+13%). Perdeu em 2023 (−22%).
- Muda de lado sozinho conforme o mercado. O «edge no short» que apareceu na v6 é a deriva do mercado, não a estratégia.

> **Correção (24/12/2026, `docs/auditoria-xsm.md`):** no período trancado (jun–nov/2026) a perna long **perdeu** (−9,4%) e a short ganhou (+15%). A frase «o ganho vem da perna long» vale para a descoberta, não para o semestre mais recente. A auditoria mostrou depois que o efeito se confirma num teste independente em 2018–2020 (Sharpe +1,00, percentil 97 face ao acaso), e que o semestre trancado era curto demais para decidir.

## 6. Limitações

- **O que não foi testado:** forex e ouro com ticks reais (a Dukascopy recusa a ligação a partir deste ambiente; não foi contornado).
- **A parte discricionária do método não é testável com regras fixas:** o viés macro e os cenários escritos antes do trade.
- **Ouro:** amostra pequena, entre 15 e 116 trades conforme a versão.
- **Defeito corrigido durante o trabalho:** o alvo usava os limites finais da zona, um pequeno olhar para o futuro. Corrigido e tudo corrido de novo; nenhuma conclusão mudou.

## 7. Decisões e próximos passos

1. **Fechar a família «reação a níveis»** (v2 a v6). Mais iterações seriam ajustar ao ruído.
2. **Comparar sempre com a hora ao acaso e separar por regime**, obrigatório em todos os testes futuros.
3. **Proposta:** concentrar o esforço em tornar operável o que está em paper (momentum entre moedas): alavancagem, tamanho de posição e execução na Bybit.
4. **Pista residual, não recomendada:** os sweeps contra a tendência batem o acaso (+0,08 R ± 0,03), mas perdem em valor absoluto (−0,15 R por trade).
