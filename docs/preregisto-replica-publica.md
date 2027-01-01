# Pré-registo: porque é que a réplica pública dá 0,22–0,41 e o xsm-w dá 1,09?

Escrito a 2027-01-01, antes de correr. Referência: ayushk2s, «Survivorship Is the Strategy» (out/2026). Diagnóstico: **nenhuma variante é adotada**, seja qual for o resultado.

Todas as contas usam a carteira dividida pelos sete dias e a mesma base de dados. Troca-se uma diferença de cada vez, nesta ordem:

| | xsm-w | Réplica |
|---|---|---|
| Período | 2020-07-01 → 2026-05-31 | 2021-01-01 → 2026-03-28 |
| Custos | 0,17% ida e volta | por lado: 0,05% + meio spread 0,02%·√(100 M$/volume), entre 0,005% e 0,25%, + impacto 0,7·σ diária·√(ordem/volume), 100 mil $ |
| Pernas e pesos | mesmo risco nas duas, σ de 7 dias | 50%/50% em nocional, σ de 20 dias |
| Universo | top 50, ≥ 20 M$, revisão semanal | top 30 (e top 50), sem mínimo, revisão mensal |
| Sinal | média de 7, 14 e 28 dias, dividida por σ | retorno simples de 28 dias |

Também se mede cada troca isolada a partir do xsm-w, e as 16 combinações de sinal × pernas × revisão do universo × top 30/50 no período e com os custos da réplica.

**Leitura fixada antes:**
- O motor é válido se o xsm-w der 1,09 ± 0,05.
- A réplica considera-se reproduzida se der 0,22 ± 0,25 (top 30) e 0,41 ± 0,25 (top 50).
- Se a mediana das 16 combinações for < 0,50, o 1,09 trata-se como uma escolha favorável entre vizinhas equivalentes, e o xsm-w perde o estatuto de candidato sério.
- Se for ≥ 0,70, a diferença atribui-se às escolhas da réplica.
- Entre os dois valores: inconclusivo.

---

# Resultado (2027-01-01)

Código: `backtest/audit/replica-publica.ts`, com motor próprio, independente de `portfolio/core.ts`.

**Verificações:** o xsm-w dá 1,095 no motor novo (1,09 no antigo). A réplica dá 0,24 no top 30 (publicado: 0,22) e 0,23 no top 50 (publicado: 0,41). Ambas ficam dentro da tolerância.

**Veredicto pela regra: INCONCLUSIVO.** A mediana das 16 combinações é 0,67, entre 0,50 e 0,70.

## Passo a passo

| Passo (acumulado) | Sharpe | Mudança |
|---|---:|---:|
| xsm-w, 2020-07 → 2026-05 | 1,09 | |
| Período da réplica | 0,94 | −0,15 |
| Custos da réplica | 0,97 | +0,03 |
| Pernas 50/50, σ de 20 dias | 1,04 | +0,07 |
| Universo mensal sem mínimo | 0,93 | −0,11 |
| Top 30 | 1,15 | +0,22 |
| **Sinal: retorno simples de 28 dias** | **0,24** | **−0,91** |

- As 8 combinações com o nosso sinal dão 0,90 a 1,34; as 8 com o da réplica dão 0,00 a 0,44. Não há sobreposição.
- Diferença entre os extremos no período comum: 0,70, IC 95% [−0,25; 1,71]. Não exclui zero.

## Decomposição do sinal (feita depois de ver o resultado)

Resto igual ao xsm-w, custos da réplica, 2020-07 → 2026-05.

| Prazo | Retorno simples | Dividido pela volatilidade da moeda |
|---|---:|---:|
| 7 dias | −0,04 | 0,50 |
| 14 dias | 0,76 | 1,13 |
| 28 dias | 0,44 | 0,85 |
| Média dos três | 0,73 | 1,11 (xsm-w) |

- Dividir pela volatilidade melhora os quatro casos, também com a regra da réplica (top 50). Sem isso, as pontas da lista enchem-se das moedas mais voláteis, e não das que têm tendência mais clara.
- Os 14 dias sozinhos fazem tanto como os três prazos. Não se troca: seria escolher pelo resultado.
- A média dos oito sinais é ~0,7. É uma expectativa mais prudente do que 1,09, que foi a melhor de 8 configurações.

## Março a outubro de 2026

A réplica publicada perde 7,6% a 16,3%. A nossa versão, sem ações tokenizadas, **ganha** (Sharpe 2,16 no top 30). Com as ações e ETFs tokenizados que a Binance lançou em 2026, passa a **−17,0%** no top 30 e −1,7% no top 50. O texto que lemos não diz se os excluiu; o resultado indica que não. Essa perda não é, portanto, evidência contra momentum em cripto.

## Consequências

- A réplica deixa de ser o maior motivo de dúvida: testou um sinal mais fraco.
- O xsm-w não fica confirmado: depende de um sinal escolhido nestes mesmos dados, 2022 e 2023 são fracos (0,30 e −0,20), e o critério dos 10% de maior impacto continua reprovado.
- Nenhuma variante foi adotada. O paper continua sem alterações.
