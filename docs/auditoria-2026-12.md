# Auditoria do CryptoScan — medição, backtest e produção (20/12/2026)

Responde às perguntas da proposta de continuidade com referências ao código. Estado: **motor f2c congelado como referência; ordens reais desligadas; investigação passa para o laboratório (`backtest/lab/`)**.

## Resumo executivo

1. **Não há risco de ordens reais.** `cs_bot_state`: `killswitch=true`, `dry_run=true`, `auto_confirm=false`, `max_open_positions=1`. O bot só lê o mercado e regista sinais.
2. **O backtest usa o mesmo código de decisão que produção** (`supabase/functions/_shared/cs-engine.ts`). O que difere são os dados que lhe chegam (ver P1–P3).
3. **A maior diferença encontrada é a vela aberta.** O bot decide com a vela de 15 min em curso, com só ~5 min de volume. Os sinais de volume enfraquecem ao vivo, o que explica provavelmente porque há menos sinais ao vivo do que no backtest.
4. **O veredicto sobre o f2c mantém-se com a medição corrigida.** Com entrada na abertura seguinte, funding, bootstrap por semanas e três cenários de custos: −0,032 R/trade em dez/2025–mai/2026, intervalo −0,146 a +0,061, e negativo com custos conservadores. Nenhuma correção o torna viável.

## Fluxo ponta-a-ponta

```
pg_cron (:05/:20/:35/:50) ─► cs-bot ─► Bybit API (ticker, velas 15m/1h, funding, OI, L/S)
                               │  cs-engine.evaluateCandidate → isSuggestion
                               ├─► cs_bot_runs (corrida, motivos de rejeição, leituras p/ simulador)
                               ├─► cs_suggestions (sinal: entry = último preço, stop, TP1…)
                               └─► cs_bot_orders (fila; bloqueada por killswitch/dry_run)
pg_cron ─► cs-settle ─► velas 15m Bybit ─► cs_suggestions.outcome_r (1.º toque stop/TP1, 24 h)
app (separador Análise) ◄─ cs-dash ◄─ cs_bot_state, cs_bot_runs, cs_suggestions, cs_universe, cs_analyses, cs_hypotheses

Investigação (fora de produção):
arquivo Binance ─► backtest/binance.ts ─► backtest/lab (estratégia → trades → custos/funding → conta) ─► relatório .md
                                         └► backtest/run.ts (backtester original do f2c, congelado)
```

## Problemas por severidade

| # | Severidade | Problema | Evidência | Estado / correção |
|---|---|---|---|---|
| P1 | **Alta** | O bot decide com a vela de 15 min **aberta**; o backtest com velas fechadas. Volume, ATR, thrust e cascata são calculados sobre uma vela com ~5 min. | `cs-bot/index.ts:58-60` (`fetchKline` inclui a vela em curso); `csThrust`/`csH3` em `cs-engine.ts` usam `vols[i]` | Regra única para estratégias novas: **decisão no fecho da vela, entrada na abertura seguinte** (`lab/core.ts`, `entry: 'next'`). O f2c fica como está (congelado). |
| P2 | Média | O funding ao vivo é o **previsto** do ticker; no backtest é o último liquidado. | `cs-bot/index.ts:153` (`t.fundingRate`); `backtest/engine.ts` (`fr`) | Documentado. Hipóteses de funding devem usar só o funding liquidado, disponível no histórico e ao vivo. |
| P3 | Média | Fonte dos dados: backtest com Binance, produção com Bybit. Funding, OI e rácio L/S diferem entre exchanges. | `backtest/binance.ts` | Descoberta e validação com Binance. A confirmação na Bybit é o paper trading (Gate 3). Uma descarga histórica da Bybit pode ser feita pontualmente no computador do dono, se uma hipótese depender de funding/OI. |
| P4 | Média | O custo é um valor fixo (0,17%). | `cs-settle/index.ts` (`COST_RT`) | O laboratório reporta três cenários: 0,08 / 0,17 / 0,30%. O gate exige resultado positivo no conservador. |
| P5 | Média | O intervalo "por evento" ignora posições sobrepostas e a correlação ao longo de dias. | `backtest/engine.ts` (`stats`) | O laboratório usa **bootstrap por blocos semanais** e reporta o efeito mínimo detetável. |
| P6 | Média | Relatórios não reproduzíveis (sem commit nem configuração). | — | O relatório do laboratório grava o commit (e se há alterações locais) e o comando exato. |
| P7 | Baixa | O `cs-settle` ignora o resto da vela onde o sinal nasce (só conta velas com abertura > entrada) e fecha o stop a −1 R mesmo com gap. | `cs-settle/index.ts:32,41-45` | Aceite para o f2c. O laboratório trata o gap (sai à abertura). |
| P8 | Baixa | O plano mostra TP1/TP2/TP3, mas só o TP1 é medido (no settle e no backtest). | `cs-settle`, `backtest/engine.ts` | Coerente entre os dois. Saídas parciais só se uma estratégia nova as usar. |
| P9 | Baixa | Viés de sobrevivência: a lista core é a de hoje. | `backtest/universe.ts` | Próximo passo: universo por liquidez em cada data. |
| P10 | Baixa | O funding não entrava no resultado. | — | Corrigido no laboratório: funding real somado entre a entrada e a saída. |
| P11 | Info | Retries à Bybit: ~1,2–1,4 por corrida desde a v15, 0 falhas, duração ~6 s. | `cs_bot_runs` (40 h) | Estável. Vigiar, sem ação. |

## Respostas às 15 perguntas

1. **Mesmas funções?** Sim: `evaluateCandidate` e os limites de `isSuggestion` vêm de `cs-engine.ts`. O backtester aplica o mesmo filtro (`passes`), coberto por teste.
2. **Mesmos candles?** Não. P1 (vela aberta) e P3 (exchange).
3. **Vela aberta?** Sim. Mudam com a vela em curso: volume da última vela (thrust, cascata), máximo/mínimo/fecho (breakout, estrutura, ATR, stop).
4. **Preço de entrada?** Ao vivo: último preço do ticker no momento do scan (`cs-bot/index.ts:152,218`). Laboratório: abertura da vela seguinte. Em perpétuos líquidos, é praticamente igual ao fecho anterior: no f2c deu o mesmo resultado.
5. **Origem dos dados de derivados?**
   - Ao vivo: Bybit — funding do ticker; OI a 15 min; rácio L/S de contas a 1 h.
   - Backtest: Binance — `fundingRate` mensal; `metrics` a 5 min, amostrado a 15 min para o OI e a 1 h para o L/S.
   - Em ambos só entram valores com timestamp ≤ decisão; há teste a confirmá-lo.
6. **Funding conhecido no instante?** No backtest, sim (o último liquidado). Ao vivo usa-se o previsto, que é diferente (P2).
7. **Custos?** Valor fixo ao vivo. No laboratório, três cenários + funding. Sem modelo de ordens limite/fila: não se justifica para horizontes de horas ou mais.
8. **Stop/TP iguais?** Sim: stop conferido antes do TP1 na mesma vela, 24 h, fecho ao preço de mercado. Diferenças: P7. TP2/TP3 em nenhum (P8).
9. **Look-ahead?**
   - Testado: indicadores, funding e OI só com dados passados (`engine.test.ts`, `lab.test.ts`).
   - O universo, sim: é a lista de hoje (P9).
10. **Eventos simultâneos/sobrepostos?** No backtester original, agrupados por hora e direção. No laboratório, uma posição por moeda e bootstrap por semanas.
11. **Intervalo de confiança adequado?** Agora sim, por blocos semanais (P5). O separador Análise ao vivo usa ±2/√n, uma aproximação; fica, porque a amostra ao vivo já não decide nada.
12. **Número de experiências?** Até hoje, o f2c em três versões e o setup Cascade Fade identificado a posteriori. A partir de agora, a tabela `cs_hypotheses` regista cada hipótese **antes** de correr.
13. **Porque há mais sinais no backtest?** Hipótese principal: P1, porque a vela aberta enfraquece os sinais de volume.
    - **Teste de aceitação** (quando o arquivo de dez/2026 sair, início de janeiro): correr o f2c no laboratório entre 19/12 e 31/12 e comparar sinal a sinal com `cs_suggestions`.
14. **Os retries causam lacunas?** Não desde a v15 (P11).
15. **Reproduzível?** O relatório do laboratório sim (commit + comando + cache dos ficheiros do arquivo). O relatório original de 20/12 corresponde ao commit `a280406`.

## Componentes

| Componente | Decisão |
|---|---|
| `cs-engine.ts` (f2c) | **Congelar.** Referência; não mexer em pesos nem limites. |
| `cs-bot` | Manter a correr como recolha de dados e verificação de paridade. Ordens desligadas. |
| `cs-settle` | Manter (mede os sinais do f2c ao vivo). |
| `cs-order` / `cs-exec` | Manter desligados (killswitch + dry-run) até ao Gate 4. |
| `backtest/run.ts` | Congelado com o f2c. Não serve para hipóteses novas. |
| `backtest/lab/` | **Ferramenta de investigação.** Toda a hipótese nova entra aqui. |
| Separador Análise | Reorganizado: investigação e hipóteses primeiro; o f2c passa a "referência congelada". |

## Gates de promoção (fixados antes de qualquer hipótese nova)

- **Gate 0 — Medição correta:**
  - decisão no fecho;
  - entrada na abertura seguinte;
  - funding;
  - três cenários de custos;
  - bootstrap por blocos;
  - commit registado.
- **Gate 1 — Exploratório (período de descoberta):**
  - ≥ 100 eventos;
  - melhor do que a direção ao calhas;
  - positivo com custos base;
  - sem depender de uma só moeda ou de um só trimestre.
- **Gate 2 — Fora da amostra (período nunca usado para escolher nada):**
  - intervalo de 95% por blocos todo acima de zero;
  - positivo com custos conservadores;
  - positivo na maioria dos trimestres;
  - robusto a ±20% nos parâmetros.
- **Gate 3 — Paper trading na Bybit:** número de trades fixado antes pela potência estatística. O resultado deve ficar dentro do intervalo do backtest.
- **Gate 4 — Capital real limitado:** fora do âmbito. Exige aprovação explícita, limites de perda e aconselhamento fiscal.

**Potência estatística.** Com uma variação de ~1,1 R por trade, detetar +0,1 R com 80% de potência exige cerca de 950 trades independentes. Por isso:
- a validação faz-se sobretudo com histórico (3 anos ou mais, ~30 moedas);
- o paper trading confirma o comportamento, não prova o edge;
- preferem-se estratégias com mais R por trade.

## Próximos passos

1. Dados de 3 anos ou mais e universo por liquidez em cada data.
2. Registo de experiências ligado às hipóteses (resultados de cada corrida).
3. Primeiras hipóteses, com os gates acima:
   - tendência 4 h/1 dia (referência);
   - Cascade Fade com dados **anteriores a dez/2025**;
   - funding extremo separado por regime.
