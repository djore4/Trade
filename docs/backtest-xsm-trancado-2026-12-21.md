# Período trancado do `xsm-w` (momentum entre moedas, semanal) — 21/12/2026

Corrida única, com o critério escrito antes (`docs/preregisto-tendencia-regime.md`, secção "Período trancado",
commit a5a2159).
- Período: 01/06/2026 → 30/11/2026.
- Universo dinâmico top 50, sem os perpétuos TradFi (correção b2ab56f, feita antes de abrir).
- Custos e mecânica iguais à descoberta.

> **Errata (2027-01-01):** os números abaixo sofrem de um erro no carregamento de preços. Corrigido, o líquido é +15,0%/ano (custos base) e +10,6%/ano (conservadores), com Sharpe 0,62, e o critério T2 passa. Ver `docs/resultado-autopsia-xsm.md`, secção 4.

## Resultado

| | Descoberta (jul/2020 → mai/2026) | **Período trancado (jun → nov/2026)** |
|---|---:|---:|
| Bruto/ano | +33,7% | +5,6% |
| Custos/ano | −5,5% | −5,8% |
| Funding/ano (recebido) | +5,4% | +3,1% |
| **Líquido/ano, custos base (0,17%)** | +33,6% | **+2,9%** (+1,4% nos 6 meses) |
| Líquido/ano, custos conservadores (0,30%) | +29,5% | **−1,6%** |
| Sharpe líquido [IC 95%] | +1,09 [+0,32; +1,82] | +0,13 [−2,05; +2,29] |
| Pior queda a 15% de vol | 16% | 7% |
| Trimestres positivos | 75% | 2 de 3 (+4,3%, −3,9%, +1,0%) |
| Mercado (`hold-w`) no mesmo período | Sharpe +0,42 | −37%/ano, Sharpe −0,73 |

| Critério (escrito antes) | Valor | |
|---|---:|:---:|
| T1. Líquido > 0 com custos base | +2,9%/ano | ✅ |
| T2. Líquido > 0 com custos conservadores | −1,6%/ano | ❌ |
| T3. Pior queda ≤ 20% a 15% de vol | 7% | ✅ |

**Veredicto: falha (T2).**

## Leitura

1. **A vantagem desapareceu.** O bruto caiu de +34%/ano para +6%/ano, e os custos comem-no inteiro. O custo de
   equilíbrio passou de 1,22% para 0,25% ida e volta. Um Sharpe de 0,13 em 6 meses é compatível com zero.
2. **Fez o que uma carteira neutra deve fazer, e só isso.** O mercado caiu 37%/ano e o `xsm-w` ficou plano
   (β −0,17). A perna short ganhou (+15% bruto/ano), a long perdeu (−9%). Proteger numa queda não é edge: é
   ter exposição zero.
3. **Era o risco conhecido.** O `xsm-w` foi a melhor de 8 configurações. É exatamente o padrão do
   enviesamento de escolha: forte na amostra onde foi escolhida, fraca fora dela.
4. **Seis meses não provam o contrário.** Com um Sharpe verdadeiro de 1,09, há ~22% de probabilidade de 6
   meses saírem negativos. O teste não diz que a estratégia não funciona. Diz que não há confirmação, e o
   pré-registo manda tratar isso como falha.

## Consequências (fixadas antes)

- `xsm-w` vai para **paper com registo ao vivo**: o paper também é fora da amostra.
- **O caminho para dinheiro real fica fechado** até 6 meses de paper com retorno positivo.
- `tsm-w` (principal, nível intermédio) vai para paper sem este teste, como estava previsto.
- **Alavancagem: nenhuma.** A proposta de alavancagem moderada dependia de confirmação, e não houve.

## Notas

- Antes desta corrida houve uma tentativa parada sem resultados. A Marvell estava no universo, e afinal até
  20 dos 50 membros entre jun e nov/2026 eram ações e ETFs tokenizados. O universo da descoberta não muda
  com a correção.
- Relatório completo gerado: `backtest/out/tendencia-dyn-TRANCADO-2026-06-01_2026-11-30.md`. Está fora do
  git, como os outros.
