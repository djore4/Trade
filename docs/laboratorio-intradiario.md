# Laboratório intradiário ao vivo (cs-micro)

Estado: recolha a funcionar desde 21/12/2026. Sem ordens. Sem dependência de histórico.

## Porquê

A rota intradiária com velas, funding e OI fechou pela regra de paragem: o Range S/R e o Cascade Fade deram zero antes
de custos. Nunca testámos o livro de ordens nem o fluxo de negociações. Não há histórico acessível desses dados, e o
utilizador não quer depender do passado. Por isso recolhemos ao vivo e medimos daqui para a frente.

## O que é recolhido, todos os minutos (cs_micro_min)

Para as 20 moedas da lista fixa `core-2026-12`, logo a seguir ao início de cada minuto `t`:

| Grupo | Campos | Notas |
|---|---|---|
| Livro (500 níveis) | bid, ask, mid, spread_bps, micro_bps, imb_l1, dep_b/a 5·10·25 pb, imb5·10·25, cover_bps | Bandas para lá de cover_bps ficam nulas. No BTC, 500 níveis só cobrem cerca de 0,15% (15 pb), por isso a banda de 25 pb fica vazia |
| Fluxo [t−60 s, t) | n_tr, buy_usd, sell_usd (lado agressor), vwap, hi, lo, max_tr_usd, tr_cov | A API só devolve as últimas 1000 negociações. No BTC e no HYPE isso cobre ~40–50% do minuto mesmo em horas calmas (tr_cov < 1) |
| Ticker | mark, idx, funding, oi_usd | |

## Etiqueta (fixada antes de recolher; não muda sem nova versão)

Para cada minuto, com ≥ 61 min de idade, a partir das velas de 1 min da Bybit:

- **Long**: entra ao ask; **short**: entra ao bid (o spread fica pago na entrada).
- Alvo **+1,0%**, stop **−0,5%**, horizonte **60 min**.
- `tp`: o alvo é atingido primeiro. `sl`: o stop é atingido primeiro. `amb`: os dois na mesma vela de 1 min (não se sabe
  a ordem, conta como perda). `time`: nenhum dos dois, e regista-se o retorno no fecho do minuto 60.
- `na`: sem livro, fotografia tardia (> 15 s depois de `t`) ou velas em falta. Conta como falha de recolha.
- Também se guardam o MFE e o MAE (melhor e pior excursão) para estudar outras combinações de alvo e stop **depois**,
  em dados novos.

Com a etiqueta de 1:2, a alavancagem não muda a taxa de acerto; muda só o tamanho do ganho e da perda. A 20×, +1% são
+20% da margem e −0,5% são −10%. É o perfil que o utilizador quer encontrar.

## Aritmética de equilíbrio

Custo de ida e volta: 0,17% do nocional (taker 0,055% e slippage 0,03% em cada lado).

    p·1,0 − (1−p)·0,5 − 0,17 = 0   →   p = 0,67 / 1,5 = 44,7%

Sem informação, a probabilidade de +1% antes de −0,5% é cerca de 1/3 num passeio aleatório. A taxa de base real de
cada moeda vem dos próprios dados (painel Lab → Intradiário). **Uma hipótese só interessa se, nos minutos em que
dispara, acertar ≥ 45% e bater claramente a taxa de base da mesma moeda e direção.**

## O que ainda não está decidido (próximo passo)

Pré-registo das hipóteses, a aprovar pelo utilizador **antes** de olharmos para os dados recolhidos:

- **H1, fluxo e livro alinhados**: compra agressiva forte no minuto anterior e livro desequilibrado para o mesmo lado → continuação.
- **H2, absorção**: muita venda agressiva sem o preço cair (há bids a absorver) → long; e o inverso.
- **H3, S/R do utilizador com o livro**: toque numa zona de suporte ou resistência de 15m/1h, com o livro a mostrar
  defesa → entrada contra o toque, com stop logo atrás.

Cada hipótese leva uma regra exata (limiares fixados antes), a amostra mínima e o critério de rejeição. A avaliação é
feita ao fim de 4 a 6 semanas, só em dados recolhidos depois do pré-registo.

## Limitações conhecidas

- Uma fotografia por minuto, não o fluxo contínuo. Para isso é preciso websocket num processo permanente (VPS), que as
  edge functions não suportam.
- O fluxo das moedas mais ativas fica incompleto (tr_cov). Os rácios (compra/venda) do pedaço coberto continuam úteis;
  os totais em USD não.
- A vela do minuto de entrada inclui 1–3 s anteriores à fotografia.
- Volume: ~29 mil linhas por dia (~10–15 MB/dia). Rever a retenção ao fim de 6 semanas.

## Operação

- `cs-micro` (edge function): modo por omissão = recolha; `?job=label` = etiqueta.
- Crons: `cs-micro-1m` (`* * * * *`) e `cs-micro-label` (`3-59/10 * * * *`).
- Resumo: `select cs_micro_summary();` (saúde nas últimas 24 h e taxas de base por direção e moeda).
- Código: `supabase/functions/_shared/micro.ts` (puro, com testes em `micro.test.ts`), `supabase/functions/cs-micro/index.ts`,
  migração `supabase/migrations/20261222_cs_micro.sql`.
