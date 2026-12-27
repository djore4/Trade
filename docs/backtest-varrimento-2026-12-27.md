# Varrimento do intervalo v1 — resultado do teste pré-registado

Pré-registo: `docs/preregisto-varrimento.md` (commit 04c59b1, antes de correr). Código: `lib/strategies.js` · corrida: `backtest/strategies/run.js`.
Dados: 30 moedas do Lab, velas de 1h do arquivo público da Binance (futuros USDT-M). Decisões de 2023-01-01 a 2026-11-30.

**Veredicto: rejeitada.** Passa 1 dos 4 critérios.

| Critério | Resultado |
|---|---|
| R médio > 0 com IC 95% acima de 0 | ❌ −0,139 R [−0,177; −0,101] |
| Acima do acaso com a mesma geometria | ❌ diferença −0,069 R [−0,113; −0,025] (o acaso dá −0,070) |
| ≥ 60% dos trimestres positivos | ❌ 0 de 16 |
| ≥ 300 trades | ✅ 6664 |

## Números
- 6664 trades:
  - acerto 28%;
  - fator de lucro 0,80;
  - −925 R no total;
  - pior queda 940 R.
- Saídas: stop 4713 · alvo parcial 1078 · alvo 565 · tempo 308.
- Stop médio 1,84% do preço: os custos já não são o problema, como eram no range 15m/3m. 49% dos trades chegaram a +1R antes de fechar.
- Por ano: 2023 −0,07 · 2024 −0,25 · 2025 −0,15 · 2026 −0,07.
- Por lado: short −0,06 (3050) · long −0,21 (3614).
- Por moeda: só TON (+0,11, 119 trades) e WIF (+0,06, 198) ficam positivas. Com 30 moedas, 2 positivas é o que o acaso dá; não é razão para ficar com elas.

## Leitura
- **Pior do que o acaso.** Entrar contra o furo de um extremo de 3 dias perde mais do que entrar ao calhas com o mesmo stop e os mesmos alvos. Em média, o furo é mais vezes o início de um movimento do que uma armadilha.
- **O que muda face ao range 15m/3m (−0,36 R):** stops 3,5× maiores tiraram a maior parte dos custos. Mas o bruto continua negativo. O problema é a direção, não o custo.
- **A parcial no meio com o stop à entrada** não salva uma entrada sem vantagem: só troca perdas grandes por mais saídas a zero.
- **O que fica por testar** (exploratório, não pré-registado): a direção oposta, a favor do furo (rutura). A diferença para o acaso é negativa, por isso a rutura pode ter alguma coisa. Teria de ter o seu próprio pré-registo e passar no período trancado; o range 15m/3m já mostrou ruturas a −0,24 R com stops curtos.
