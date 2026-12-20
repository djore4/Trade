# Pré-registo — carteira long/short entre moedas (hipóteses `lowvol-xs` e `reversal-xs`)

Escrito a 21/12/2026, **antes** de correr o backtest. O que está aqui não se muda depois de ver resultados.
Se mudar, fica escrito como alteração, com data e motivo.

## Tese

O scan de features (`docs/scan-features-dyn-2026-12-20.md`) mostrou duas informações transversais estáveis:
- moedas menos voláteis rendem mais nas 24 h seguintes (IC ≈ −5);
- moedas que mais subiram em 24 h ficam para trás (IC ≈ −3).

Não dão timing por moeda. A tese é que uma **carteira long/short** (long no melhor score, short no pior), rebalanceada, transforma essa informação em retorno **depois de custos e funding**, sem depender da direção do mercado.

## Dados e período

- Universo: point-in-time da Binance, regra `uv-bn-2026.12.20-v1` (top 50 por mediana do volume a 30 dias, ≥ 20 M$, idade ≥ 60 dias, revisto à segunda-feira, inclui contratos retirados).
- Descoberta: 01/01/2023 → 31/05/2026. **Período trancado: 01/06/2026 → 30/11/2026**, só para o veredicto final de UMA configuração.
- Features: `fs-2026.12.20-v1`, calculadas em t só com velas fechadas até t.

## Mecânica

- Marcação diária às 00:00 UTC; execução e marcação na abertura da vela de 1 h que começa nesse instante.
- Score: `lowvol` = percentil de −ATR%(14 h); `reversal` = percentil de −retorno 24 h; `combo` = média dos dois.
- Pernas: 20% de cima long, 20% de baixo short (≈ 10 + 10 moedas).
- Pesos `ivol`: ∝ 1/σ (σ = desvio-padrão dos retornos de 1 h em 7 dias), pernas com o mesmo risco. `equal`: mesmo nocional.
- Custos: 3 cenários ida e volta (0,08 / 0,17 / 0,30%), cobrados sobre o nocional transacionado. Funding real liquidado.
- Moeda que desaparece: fica ao último preço e sai no rebalanceamento seguinte, pagando custo.

## Configurações (8, todas reportadas)

| id | sinal | rebalanceamento | pesos | buffer | papel |
|---|---|---|---|---|---|
| **combo-d-ivol** | combo | diário | ivol | — | **principal (decidida antes)** |
| lowvol-d-ivol | lowvol | diário | ivol | — | decomposição |
| reversal-d-ivol | reversal | diário | ivol | — | decomposição |
| combo-w-ivol | combo | semanal | ivol | — | rotação menor |
| lowvol-w-ivol | lowvol | semanal | ivol | — | rotação menor |
| combo-d-eq | combo | diário | equal | — | sensibilidade aos pesos |
| combo-d-ivol-buf | combo | diário | ivol | 35% | histerese (menos rotação) |
| random-d-ivol | aleatório | diário | ivol | — | **controlo**: mostra o custo de rodar sem informação |

Se uma configuração que não a principal ganhar, foi escolhida depois de ver 8 resultados: só conta se passar sozinha no período trancado.

## Gates (sobre a configuração escolhida, cenário de custos base 0,17%)

1. Sharpe líquido com IC 95% (bootstrap por semanas) **acima de zero**.
2. Retorno líquido anual **positivo no cenário conservador** (0,30%).
3. **Pelo menos 3 de 4 anos positivos** (2026 parcial conta) e **≥ 60% dos trimestres positivos**.
4. **|β| ao BTC ≤ 0,3** (tem de ser mesmo neutra ao mercado).
5. **Pior queda ≤ 25%** com a carteira escalada para 15% de volatilidade anual. *Provisório: o teto de drawdown ainda não foi fixado pelo dono do projeto; pode ser apertado antes do período trancado, nunca alargado depois.*

Os gates decidem no período trancado. Na descoberta servem para escolher se vale a pena gastar o período trancado.
