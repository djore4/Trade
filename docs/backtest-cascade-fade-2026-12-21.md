# Cascade Fade com entrada maker — resultado (21/12/2026)

- Pré-registo: `docs/preregisto-cascade-fade.md` (commit 105af61, antes de correr). Motor: commit 44a0e18.
- Período: jan/2022 → nov/2025. Nenhuma versão do f2c viu estes dados.
- Dados: 20 moedas do núcleo; velas de 3 min e OI a 5 min da Binance.
- Corrida única, 142 s.

## Veredicto: **rejeitada.** Pela regra escrita antes, a rota intradiária fecha.

| Variante | Eventos | Trades | Acerto | Bruto (R) | Custos | **Líquido (R)** | IC 95% | Conservador |
|---|---:|---:|---:|---:|---:|---:|---|---:|
| **cf-main** (limite a 0,25 ATR, alvo 1,5 R) | 20 675 | 11 674 | 36% | −0,003 | −0,146 | **−0,149** | [−0,178; −0,123] | −0,209 |
| cf-close (limite no fecho) | 20 675 | 13 875 | 33% | −0,011 | −0,139 | −0,151 | [−0,176; −0,125] | −0,209 |
| cf-taker (a mercado) | 20 675 | 16 027 | 41% | −0,011 | −0,219 | −0,231 | [−0,258; −0,204] | −0,354 |
| cf-tp1 (alvo 1 R) | 20 675 | 11 714 | 42% | −0,015 | −0,137 | −0,152 | [−0,176; −0,131] | −0,204 |
| cf-tp25 (alvo 2,5 R) | 20 675 | 11 612 | 29% | +0,000 | −0,159 | −0,159 | [−0,194; −0,123] | −0,228 |
| cf-nooi (sem filtro de OI) | 94 326 | 44 545 | 34% | −0,009 | −0,164 | −0,173 | [−0,190; −0,155] | −0,239 |
| cf-strict (só cascatas grandes) | 4 179 | 2 602 | 37% | −0,009 | −0,115 | −0,125 | [−0,182; −0,068] | −0,173 |

Gates da principal:

| Gate | Resultado | Valor |
|---|---|---|
| I1 Expectativa | ❌ | −0,149 R |
| I2 Custos | ❌ | −0,209 R |
| I3 Contra o acaso | ✅ | o aleatório dá −0,195 R; ver ponto 4 |
| I4 Estabilidade | ❌ | 0/16 trimestres positivos |
| I5 Conta | ❌ | conta a zero, 0 liquidações |
| I6 Amostra | ✅ | 11 674 trades em 1 372 dias |

- Todos os anos são negativos: 2022 −0,17 R, 2023 −0,09, 2024 −0,19, 2025 −0,18.
- 19 das 20 moedas são negativas. A exceção é o ENA, com +0,01 R em 185 trades.

## Leitura

1. **O bruto é zero em todas as variantes.** Varia entre −0,015 R e +0,000 R em 11 a 44 mil trades. Mudar a
   entrada, o alvo ou o filtro não muda nada. Depois de uma vela anormal com OI a cair, o preço das 4 h
   seguintes é um passeio aleatório.
2. **A entrada maker fez o que devia, e não chegou.** Cortou o custo de −0,22 R (taker) para −0,15 R. Não há
   nada para salvar quando o bruto é zero.
3. **O OI não acrescenta informação.** Sem filtro de OI o bruto fica igual (−0,009 R), com quatro vezes mais
   trades. As cascatas grandes também não são diferentes.
4. **I3 passa por um motivo mecânico, não por haver sinal.** A direção aleatória usa as mesmas entradas
   limite. Metade das vezes fica "a favor" de uma vela que já andou, com o stop do lado errado da vela. A
   principal bate esse controlo e mesmo assim perde.
5. **O +0,117 R do f2c (dez/2025–nov/2026) era ruído de escolha a posteriori.** Fora dessa amostra, e com 80
   vezes mais trades, o efeito é zero.
6. **O motor foi verificado à mão.** Dois trades de BTC (mar/2024) foram seguidos vela a vela: latência de
   3 min, enchimento com gap à abertura, stop para lá do pavio, alvo, custos e saída por tempo. Testes
   sintéticos em `backtest/cascade/cascade.test.ts`.

## O que fica fechado

Com esta, as hipóteses intradiárias testadas com sinais de gráfico, volume e OI nas 20 moedas do núcleo são:

| Hipótese | Período | Trades | Bruto | Líquido |
|---|---|---:|---:|---:|
| f2c (motor original) | dez/2025–nov/2026 | 3 186 | — | −0,081 R |
| Range trading 15 min / 3 min (14 variantes) | 2023 → mai/2026 | ~190 000 | −0,11 a +0,02 R | −0,24 a −0,38 R |
| Cascade Fade (7 variantes) | 2022 → nov/2025 | ~114 000 | −0,015 a 0,000 R | −0,13 a −0,23 R |

O padrão repete-se: em 15 min a 4 h, depois de custos, não há direção previsível nestes sinais. O custo de uma
ida e volta (0,04–0,17%) é uma fração grande do movimento típico (0,2–0,8%). Para isso ser lucrativo seria
preciso um bruto que nenhuma destas regras mostrou.

**Regra de paragem aplicada:** não se testam mais hipóteses intradiárias com estes sinais. O trabalho passa
para as carteiras semanais em paper. Reabrir só por decisão explícita, com uma fonte de informação ainda não
usada (por exemplo, livro de ordens) e novo pré-registo.
