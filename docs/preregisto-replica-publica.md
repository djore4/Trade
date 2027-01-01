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
