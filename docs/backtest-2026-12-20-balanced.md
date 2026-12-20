# Backtest CryptoScan — motor balanced

Período **2025-12-01 → 2026-11-30** · 20 símbolos · dados Binance (arquivo público, proxy da Bybit) · 700 800 decisões de 15 min · 406 199 leituras com direção.
Limites: score ≥ 22, confiança ≥ 3.5, stop ≤ 4%. Fecho igual ao cs-settle: 1.º toque stop/TP1, custos 0,17% ida e volta, máx. 24 h.
Cobertura de dados nas leituras: open interest 100%, rácio long/short 100%.

## Veredicto

**Sem edge**: intervalo de 95% todo abaixo de zero (−0,128 R a −0,033 R). Depois de custos, o motor perde dinheiro.

| | Sinais | Eventos | R médio | IC 95% (por evento) | Acerto | Soma R | Pior queda R |
|---|---|---|---|---|---|---|---|
| Motor (limites atuais) | 3186 | 1524 | −0,081 R | −0,128 R a −0,033 R | 53% | -257,4 | 374,9 |
| Baseline A: sem filtro de score/confiança | 15927 | 8572 | −0,244 R | −0,263 R a −0,225 R | 48% | -3888,6 | 3901,5 |
| Baseline B: direção ao calhas | 15927 | 9959 | −0,200 R | −0,218 R a −0,182 R | 50% | -3182,7 | 3190,2 |

- "Eventos" = sinais agrupados por hora e direção (cripto mexe em bloco: sinais simultâneos são uma só aposta). O intervalo de confiança usa os eventos.
- Custo médio por trade: +0,141 R. Com TP1 ≈ 1 R, o acerto de empate é cerca de 57%; o motor acertou 53%.
- Saídas: tp1 1672 (52%) · stop 1474 (46%) · timeout 40 (1%).

## Robustez (score × confiança)

Um edge real não desaparece com pequenas mudanças de limites. Se só uma célula é positiva, é sorte.

| Score \ Confiança | 3,0 | 3,5 | 4,0 |
|---|---|---|---|
| 16 | −0,086 R (n=6421) | −0,081 R (n=3186) | −0,062 R (n=1478) |
| 22 | −0,090 R (n=5647) | −0,081 R (n=3186) | −0,062 R (n=1478) |
| 30 | −0,089 R (n=2880) | −0,074 R (n=1963) | −0,058 R (n=1338) |

## Estabilidade no tempo (por trimestre)

| | Sinais | Eventos | R médio | IC 95% (por evento) | Acerto | Soma R | Pior queda R |
|---|---|---|---|---|---|---|---|
| 2025-T4 | 250 | 112 | −0,136 R | −0,312 R a +0,040 R | 49% | -34,0 | 61,8 |
| 2026-T1 | 813 | 341 | +0,091 R | −0,007 R a +0,190 R | 61% | 74,4 | 51,9 |
| 2026-T2 | 754 | 379 | −0,219 R | −0,313 R a −0,126 R | 46% | -165,5 | 170,7 |
| 2026-T3 | 728 | 441 | −0,188 R | −0,277 R a −0,098 R | 48% | -136,7 | 136,7 |
| 2026-T4 | 641 | 251 | +0,007 R | −0,108 R a +0,122 R | 56% | 4,3 | 61,7 |

## Por tipo de setup

| | Sinais | Eventos | R médio | IC 95% (por evento) | Acerto | Soma R | Pior queda R |
|---|---|---|---|---|---|---|---|
| Breakout · Continuation | 2683 | 1254 | −0,081 R | −0,132 R a −0,029 R | 53% | -216,1 | 312,9 |
| Cascade Fade · Reversal | 231 | 142 | +0,117 R | −0,044 R a +0,277 R | 62% | 26,9 | 14,3 |
| Funding Squeeze · Reversal | 175 | 172 | −0,274 R | −0,423 R a −0,125 R | 42% | -48,0 | 55,4 |
| Volume Thrust · Momentum | 96 | 94 | −0,200 R | −0,399 R a −0,002 R | 47% | -19,2 | 27,3 |
| OI Flush · Fade | 1 | 1 | −1,083 R | — a — | 0% | -1,1 | 1,1 |

## Por regime de mercado

| | Sinais | Eventos | R médio | IC 95% (por evento) | Acerto | Soma R | Pior queda R |
|---|---|---|---|---|---|---|---|
| ranging | 1325 | 768 | −0,097 R | −0,164 R a −0,029 R | 53% | -128,0 | 183,3 |
| trend_down | 1277 | 553 | −0,081 R | −0,158 R a −0,003 R | 52% | -102,8 | 196,9 |
| trend_up | 488 | 407 | −0,036 R | −0,131 R a +0,059 R | 54% | -17,6 | 39,2 |
| squeeze | 96 | 72 | −0,095 R | −0,319 R a +0,130 R | 54% | -9,1 | 17,2 |

## Por símbolo

| | Sinais | Eventos | R médio | IC 95% (por evento) | Acerto | Soma R | Pior queda R |
|---|---|---|---|---|---|---|---|
| ZECUSDT | 274 | 274 | −0,073 R | −0,191 R a +0,046 R | 50% | -19,9 | 33,4 |
| BTCUSDT | 250 | 250 | −0,111 R | −0,234 R a +0,013 R | 55% | -27,6 | 34,3 |
| BNBUSDT | 203 | 203 | −0,226 R | −0,365 R a −0,087 R | 49% | -45,9 | 55,5 |
| XMRUSDT | 196 | 196 | −0,300 R | −0,437 R a −0,163 R | 41% | -58,8 | 64,4 |
| ETHUSDT | 195 | 195 | −0,105 R | −0,245 R a +0,034 R | 52% | -20,6 | 34,5 |
| SOLUSDT | 176 | 176 | −0,175 R | −0,323 R a −0,028 R | 48% | -30,8 | 36,8 |
| XRPUSDT | 173 | 173 | −0,144 R | −0,293 R a +0,005 R | 50% | -24,9 | 35,3 |
| AVAXUSDT | 164 | 164 | −0,001 R | −0,153 R a +0,151 R | 56% | -0,1 | 23,0 |
| LINKUSDT | 161 | 161 | +0,048 R | −0,105 R a +0,200 R | 59% | 7,7 | 10,5 |
| HYPEUSDT | 155 | 155 | +0,038 R | −0,119 R a +0,195 R | 57% | 5,9 | 12,8 |
| DOGEUSDT | 152 | 152 | −0,052 R | −0,211 R a +0,106 R | 55% | -8,0 | 20,6 |
| AAVEUSDT | 148 | 148 | +0,001 R | −0,158 R a +0,160 R | 56% | 0,1 | 12,9 |
| ADAUSDT | 142 | 142 | −0,045 R | −0,210 R a +0,120 R | 54% | -6,4 | 17,3 |
| SUIUSDT | 138 | 138 | −0,058 R | −0,224 R a +0,107 R | 53% | -8,1 | 15,5 |
| 1000PEPEUSDT | 132 | 132 | −0,019 R | −0,190 R a +0,151 R | 54% | -2,6 | 18,0 |
| WLDUSDT | 122 | 122 | −0,145 R | −0,321 R a +0,032 R | 47% | -17,6 | 21,3 |
| APTUSDT | 112 | 112 | +0,112 R | −0,067 R a +0,292 R | 60% | 12,6 | 9,9 |
| ENAUSDT | 111 | 111 | −0,006 R | −0,191 R a +0,179 R | 54% | -0,7 | 13,1 |
| NEARUSDT | 97 | 97 | +0,019 R | −0,176 R a +0,215 R | 56% | 1,9 | 15,2 |
| TRXUSDT | 85 | 85 | −0,159 R | −0,367 R a +0,048 R | 59% | -13,5 | 22,1 |

## Limitações conhecidas

- Decide no fecho de cada vela de 15 min; o bot ao vivo decide a :05/:20/:35/:50 com a vela aberta.
- O funding "previsto" do ticker é aproximado pelo último funding liquidado.
- A lista de símbolos é a de hoje: em períodos antigos há enviesamento de sobrevivência (moedas que morreram não estão cá).
- O resultado mede só o TP1 (≈1 R), como o cs-settle; os TP2/TP3 do plano não são simulados.
- Sinais simultâneos em moedas diferentes são tratados como trades separados (o intervalo de confiança corrige isso agrupando por evento).
