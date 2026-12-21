# Range trading 15 min / 3 min — backtest pré-registado

Período 2023-01-01 → 2026-05-31 · 20 moedas · velas de 3 min da Binance · commit 8513e66 · 48 s

Pré-registo: docs/preregisto-range-3m.md. Principal: **C-far-b** (Furo e recuperação, alvo longe, nunca contra a tendência) → **rejeitada**.

## Todas as variantes (custos base)

| Variante | Trades | Por semana | Acerto | Ganho/perda médios (R) | Bruto | Custos | Funding | Líquido | IC 95% | Conservador | Aleatório (média / máx.) | Conta: total | Pior queda | Veredicto |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---|
| A-mid-a | 20455 | 114,8 | 22% | +3,04 / -1,25 | -0,096 | -0,232 | +0,000 | **-0,327** | [-0,357; -0,300] | -0,429 | -0,445 / -0,416 | -100% | 100% | rejeitada |
| A-mid-b | 8604 | 48,3 | 22% | +3,03 / -1,26 | -0,076 | -0,229 | -0,001 | **-0,306** | [-0,348; -0,262] | -0,406 | -0,479 / -0,427 | -100% | 100% | rejeitada |
| A-far-a | 23574 | 132,3 | 19% | +3,53 / -1,25 | -0,106 | -0,247 | +0,000 | **-0,353** | [-0,386; -0,322] | -0,466 | -0,426 / -0,404 | -100% | 100% | rejeitada |
| A-far-b | 10411 | 58,4 | 19% | +3,58 / -1,25 | -0,078 | -0,244 | -0,001 | **-0,323** | [-0,367; -0,278] | -0,434 | -0,449 / -0,407 | -100% | 100% | rejeitada |
| B-mid-a | 14334 | 80,5 | 26% | +2,60 / -1,39 | +0,002 | -0,370 | +0,000 | **-0,368** | [-0,402; -0,335] | -0,580 | -0,355 / -0,326 | -100% | 100% | rejeitada |
| B-mid-b | 5716 | 32,1 | 26% | +2,59 / -1,39 | +0,012 | -0,366 | -0,001 | **-0,355** | [-0,402; -0,305] | -0,564 | -0,342 / -0,298 | -100% | 100% | rejeitada |
| B-far-a | 20790 | 116,7 | 22% | +3,09 / -1,37 | -0,004 | -0,380 | +0,000 | **-0,383** | [-0,415; -0,354] | -0,603 | -0,364 / -0,346 | -100% | 100% | rejeitada |
| B-far-b | 9092 | 51,0 | 22% | +3,13 / -1,37 | +0,016 | -0,376 | -0,001 | **-0,361** | [-0,401; -0,317] | -0,578 | -0,346 / -0,305 | -100% | 100% | rejeitada |
| C-mid-a | 8060 | 45,2 | 26% | +2,38 / -1,35 | -0,028 | -0,339 | +0,000 | **-0,367** | [-0,405; -0,329] | -0,562 | -0,337 / -0,313 | -100% | 100% | rejeitada |
| C-mid-b | 2966 | 16,6 | 27% | +2,36 / -1,36 | -0,021 | -0,334 | -0,000 | **-0,356** | [-0,420; -0,289] | -0,547 | -0,327 / -0,293 | -100% | 100% | rejeitada |
| C-far-a | 12742 | 71,5 | 25% | +2,57 / -1,32 | -0,024 | -0,335 | +0,001 | **-0,359** | [-0,396; -0,323] | -0,553 | -0,331 / -0,285 | -100% | 100% | rejeitada |
| **C-far-b** | 5159 | 29,0 | 25% | +2,59 / -1,32 | -0,025 | -0,331 | -0,001 | **-0,356** | [-0,412; -0,304] | -0,548 | -0,347 / -0,314 | -100% | 100% | rejeitada |
| brk-a | 26614 | 149,4 | 34% | +1,64 / -1,22 | +0,002 | -0,250 | -0,001 | **-0,249** | [-0,273; -0,225] | -0,391 | -0,249 / -0,232 | -100% | 100% | rejeitada |
| brk-b | 19934 | 111,9 | 34% | +1,66 / -1,22 | +0,007 | -0,248 | -0,001 | **-0,242** | [-0,268; -0,214] | -0,382 | -0,247 / -0,237 | -100% | 100% | rejeitada |

R por trade: 1 R = distância do stop. Bruto − custos − funding = líquido. "Conta" = 1000 de capital, risco de 1% por trade, máx. 3 posições (2 no mesmo sentido), travão de −3 R por dia.

## Principal: C-far-b — Furo e recuperação, alvo longe, nunca contra a tendência

| Gate | Critério | Resultado |
|---|---|---|
| I1 | R médio líquido > 0 com IC 95% acima de 0 | ❌ |
| I2 | R médio líquido > 0 no cenário conservador | ❌ |
| I3 | acima do máximo das sementes de direção aleatória | ❌ |
| I4 | ≥ 60% dos trimestres positivos e nenhum pior que −15% | ❌ |
| I5 | pior queda ≤ 25% e zero liquidações | ❌ |
| I6 | ≥ 300 trades em ≥ 100 dias | ✅ |

- Trades: 5159 em 1129 dias; stop médio 0,54%; saídas: stop 3758, tp 701, time 700.
- Long: 2505 trades, -0,379 R · Short: 2654 trades, -0,335 R.
- Custo de equilíbrio (ida e volta, % do nocional): nenhum (o bruto já é negativo) · cenário otimista: -0,217 R.
- Conta: -100% no total (-99%/ano), pior queda 100%, 0/14 trimestres positivos (pior -78%), 3871 trades feitos, 1288 recusados (1068 pelo travão), 0 liquidações.
- Por ano: 2023 -0,332 (1541) · 2024 -0,345 (1428) · 2025 -0,420 (1503) · 2026 -0,296 (687)
- Por moeda: SUI -0,18 (253) · WLD -0,20 (254) · XMR -0,24 (297) · ETH -0,25 (267) · APT -0,25 (374) · SOL -0,31 (306) · DOGE -0,32 (333) · 1000PEPE -0,32 (258) · ENA -0,37 (158) · TRX -0,39 (143) · NEAR -0,39 (324) · XRP -0,40 (283) · LINK -0,40 (281) · HYPE -0,42 (78) · ADA -0,42 (284) · AVAX -0,45 (294) · ZEC -0,46 (303) · AAVE -0,47 (311) · BTC -0,53 (176) · BNB -0,55 (182)

## Melhor das 12 (escolhida depois de ver — suspeita): A-mid-b — Toque (limite), alvo meio, nunca contra a tendência

| Gate | Critério | Resultado |
|---|---|---|
| I1 | R médio líquido > 0 com IC 95% acima de 0 | ❌ |
| I2 | R médio líquido > 0 no cenário conservador | ❌ |
| I3 | acima do máximo das sementes de direção aleatória | ✅ |
| I4 | ≥ 60% dos trimestres positivos e nenhum pior que −15% | ❌ |
| I5 | pior queda ≤ 25% e zero liquidações | ❌ |
| I6 | ≥ 300 trades em ≥ 100 dias | ✅ |

- Trades: 8604 em 1190 dias; stop médio 0,40%; saídas: stop 6665, time 263, tp 1676.
- Long: 4204 trades, -0,333 R · Short: 4400 trades, -0,280 R.
- Custo de equilíbrio (ida e volta, % do nocional): nenhum (o bruto já é negativo) · cenário otimista: -0,177 R.
- Conta: -100% no total (-100%/ano), pior queda 100%, 0/14 trimestres positivos (pior -82%), 5494 trades feitos, 3110 recusados (2590 pelo travão), 0 liquidações.
- Por ano: 2023 -0,332 (2167) · 2024 -0,291 (2553) · 2025 -0,325 (2731) · 2026 -0,248 (1153)
- Por moeda: XMR -0,04 (507) · APT -0,15 (717) · DOGE -0,18 (490) · ZEC -0,24 (538) · ETH -0,25 (343) · HYPE -0,28 (156) · SUI -0,29 (480) · AVAX -0,30 (508) · NEAR -0,31 (584) · SOL -0,33 (492) · XRP -0,33 (388) · ENA -0,36 (348) · BNB -0,37 (222) · 1000PEPE -0,39 (511) · ADA -0,39 (463) · AAVE -0,40 (568) · WLD -0,42 (508) · LINK -0,45 (495) · TRX -0,52 (115) · BTC -0,53 (171)

## Cobertura

BTC: desde 2023-01 · ETH: desde 2023-01 · SOL: desde 2023-01 · ZEC: desde 2023-01 · XRP: desde 2023-01 · HYPE: desde 2025-05 · NEAR: desde 2023-01 · DOGE: desde 2023-01 · 1000PEPE: desde 2023-05 · ENA: desde 2024-04 · ADA: desde 2023-01 · SUI: desde 2023-05 · AAVE: desde 2023-01 · LINK: desde 2023-01 · WLD: desde 2023-07 · BNB: desde 2023-01 · XMR: desde 2023-01 · AVAX: desde 2023-01 · APT: desde 2023-01 · TRX: desde 2023-01

## Leitura

1. **Antes de custos não há nada.** O bruto das 14 variantes fica entre −0,11 e +0,02 R por trade. Os suportes e
   resistências de 15 min não dizem para onde o preço vai nas 1–6 h seguintes, nestas moedas, em 2023–2026.
   Com custos a zero continuaria sem ganho.
2. **Os stops curtos tornam os custos enormes.** Com stops de 0,40–0,54%, as comissões e o slippage custam 0,23–0,38 R por
   trade. Mesmo no cenário otimista, o líquido fica entre −0,13 e −0,22 R.
3. **O furo e recuperação (a aposta principal) não é melhor que o acaso.** Fica em −0,36 R; o controlo aleatório dá −0,35.
   O padrão existe, mas não é exclusivo dos suportes: acontece tantas vezes contra como a favor.
4. **O toque com ordem limite é o menos mau, e só em relação ao acaso.** Fica um pouco acima da direção sorteada, mas o
   bruto é negativo (−0,08 a −0,11 R): a ordem enche precisamente quando o preço atravessa o nível (seleção adversa).
5. **O filtro de tendência de 1 h não muda nada.** Corta metade dos trades e deixa o R médio igual.
6. **A rutura (o espelho) também dá zero.** Não é que a reversão esteja errada e a rutura certa: a esta escala, os níveis
   são ruído.
7. **É robusto, no mau sentido.** O resultado é negativo em todos os anos e em todas as moedas.
8. **A conta vai a zero em cerca de 15 meses**, com risco de 1% por trade, máximo de 3 posições e travão diário. O
   travão disparou mais de mil vezes e não salva uma expectativa negativa. Liquidações: zero. Com stops curtos, a
   alavancagem não é o problema; o problema é a expectativa por trade.
9. **O acerto engana.** Acertar 19–27% com ganhos médios de 2,4–3,6 R parece um bom perfil, mas é exatamente o que o
   acaso dá para estas distâncias de stop e alvo.

O período trancado (jun–nov 2026) não foi usado.

## Verificação do motor

Antes de aceitar o resultado, três trades de BTC (fev 2024) foram conferidos à mão, vela a vela: furo, recuperação,
entrada, stop alargado ao mínimo de 0,4%, alvo no lado oposto menos a zona, re-entrada no mesmo nível e morte do nível
depois do 2.º stop. Tudo de acordo com o pré-registo. Os testes sintéticos (`backtest/range/range.test.ts`) cobrem os
níveis sem olhar para o futuro, o furo e recuperação a ir ao alvo, o toque apanhado pelo mesmo furo, os limites do stop
e as regras da carteira.
