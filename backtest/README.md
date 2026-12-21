# Backtester do CryptoScan

Corre o motor **real** do bot (`supabase/functions/_shared/cs-engine.ts`, o mesmo ficheiro que está em produção) sobre histórico da Bybit, vela a vela, e fecha cada sinal com a **mesma regra do `cs-settle`**:
- conta o primeiro toque no stop ou no TP1; se os dois caem na mesma vela, conta o stop;
- custos de 0,17% ida e volta;
- sem toque, fecha às 24 h ao preço de fecho.

Responde a uma pergunta: **este motor tem edge depois de custos?** Os critérios ficam fixados antes de ver os resultados (ver abaixo).

## Correr

Por omissão, os dados vêm do **arquivo público da Binance** (data.binance.vision, futuros USDT-M). Os preços andam colados aos da Bybit; o funding, o open interest e o rácio long/short são os da Binance, usados como proxy. Com `--source bybit` usa-se a API da Bybit, que bloqueia alguns países e servidores. Para um período completo, usa meses inteiros (`--from 2025-12-01 --to 2026-11-30`): o arquivo publica velas e funding por mês.

1. Instala o Deno: https://docs.deno.com/runtime/getting_started/installation/ (macOS: `brew install deno`).
2. Na raiz do repositório:

```bash
deno run -A backtest/run.ts                       # 20 moedas core, últimos 365 dias, modo balanced (22 / 3,5)
deno run -A backtest/run.ts --days 730            # 2 anos
deno run -A backtest/run.ts --sens loose          # modo permissivo (16 / 3,0)
deno run -A backtest/run.ts --symbols BTCUSDT,ETHUSDT --from 2025-01-01 --to 2025-06-30
deno run -A backtest/run.ts --refresh             # ignora a cache e descarrega tudo outra vez
```

- **Primeira corrida:** demora alguns minutos a descarregar (velas de 15 m e 1 h, funding, open interest, rácio long/short).
- **Corridas seguintes:** usam a cache em `backtest/.cache/` e demoram ~1–2 min para 20 moedas × 1 ano.
- **Resultado:** `backtest/out/relatorio-<de>_<até>.md` e `backtest/out/trades-<de>_<até>.csv`.

Testes (dados sintéticos, sem rede): `deno test -A backtest/`

## O que o relatório mostra

- **Veredicto** pelos critérios abaixo, com intervalo de confiança de 95%.
- **Duas baselines** que o motor tem de bater:
  - **A**: a direção do motor sem filtro de score nem confiança. Mostra se os filtros acrescentam alguma coisa.
  - **B**: direção ao calhas, com o mesmo plano de stop/TP. Mostra se a direção vale alguma coisa.
- **Robustez:** grelha de score {16, 22, 30} × confiança {3,0, 3,5, 4,0}. Um edge real não vive numa só célula.
- **Estabilidade:** resultados por trimestre, por setup, por regime e por moeda.

## Critérios de edge (fixados antes de correr)

1. **≥ 100 eventos independentes.** Os sinais da mesma hora e direção contam como uma só aposta, porque as criptos mexem em bloco.
2. **Intervalo de 95% do R médio por evento todo acima de 0**, já depois de custos.
3. **Melhor que as baselines A e B.**
4. **Positivo na maioria das células da grelha** e na maioria dos trimestres.
5. **Pior queda aceitável:** em R, menos de cerca de 15 R com risco de 0,75% por trade.

Se falhar 1, o veredicto é "inconclusivo", não "funciona". Se passar tudo, o passo seguinte é confirmar num período que não foi usado para escolher nada.

## Diferenças conhecidas face ao bot ao vivo

- **Momento da decisão:** aqui decide-se no fecho de cada vela de 15 m. O bot decide a :05/:20/:35/:50, com a vela ainda aberta.
- **Funding:** o funding previsto do ticker é aproximado pelo último funding liquidado.
- **Viés de sobrevivência:** a lista de moedas é a de hoje. Em períodos antigos faltam as moedas que morreram, o que torna o resultado otimista.
- **Rácio long/short:** a Bybit pode não ter histórico longo. Sem ele, o sentimento fica neutro e a confiança aproximada. O relatório mostra a cobertura.
- **TP2/TP3:** só o TP1 é medido, como no `cs-settle`. O plano mostra um R:R misto de ~2, mas o TP1 é ~1 R, por isso o acerto de empate anda pelos 55–60%.

---

# Laboratório de estratégias (`backtest/lab/`)

Generaliza o backtester de "testar o motor atual" para "testar qualquer hipótese", com uma conta simulada.

```bash
deno run -A backtest/lab/run.ts --strategy legacy-balanced --from 2025-12-01 --to 2026-05-31
# opções: --symbols BTCUSDT,ETHUSDT --capital 1000 --risk 0.75 --maxpos 5 --lev 10 --cost 0.17 --entry next|close [--holdout]
deno test -A backtest/        # testes (sintéticos, sem rede)
```

## Uma estratégia é um objeto pequeno

```ts
const minha: Strategy = {
  id: 'trend-d1', name: '…', hypothesis: 'uma frase: o que se espera e porquê',
  tf: '1d',              // 15m | 1h | 4h | 1d: decide no fecho de cada vela deste timeframe
  lookback: 60,          // velas fechadas que recebe em view.bars
  needs: ['funding'],    // dados extra: k15, funding, oi, lsr (os não pedidos não se descarregam)
  decide(view) {         // view: bars, price, pos (posição aberta), k15(n), k60(n), funding(n), oi(n), lsr(n)
    return { dir: 1, stop: …, tp: …, trail: …, maxHoldMs: … };   // ou 'exit', ou null
  },
};
```

Regista-se em `backtest/lab/strategies/index.ts`. A estratégia só vê dados com timestamp anterior ou igual ao instante da decisão.

## O que o laboratório faz

- **Execução:** por omissão entra na **abertura da vela seguinte** à decisão (`--entry next`); `--entry close` entra no fecho da vela de decisão, como o backtester antigo. Se essa abertura já estiver para lá do stop ou do alvo, o trade não acontece e conta como "saltado" no relatório. Acompanha a posição vela a vela: 15 m para estratégias de 15 m, 1 h para as restantes.
- **Saídas:**
  - stop, conferido antes do alvo dentro da mesma vela; se a vela abrir para lá do stop, sai ao preço de abertura;
  - alvo (TP);
  - trailing stop;
  - tempo máximo em posição;
  - sinal da própria estratégia: `'exit'`, ou a direção contrária, que inverte a posição.
- **Custos:** 0,17% ida e volta (configurável) **+ funding real** pago ou recebido enquanto a posição está aberta. O relatório repete o resultado com três cenários: otimista 0,08%, base 0,17% e conservador 0,30%.
- **Posições:** uma de cada vez por moeda.
- **Baseline:** os mesmos instantes de entrada, a mesma distância de stop e a mesma saída, com a direção ao calhas.
- **Conta simulada:**
  - risco em % do capital **atual** (capitalização);
  - máximo de posições em simultâneo;
  - teto de alavancagem sobre o nocional aberto.
  - O relatório dá o retorno total e anual, a pior queda em %, o maior período abaixo do máximo, o retorno por mês e uma grelha de risco por trade (0,25–2%).
- **Período trancado:** dados a partir de **2026-06-01** só com `--holdout`, e só para o veredicto final de uma hipótese fixada antes. A pista "Cascade Fade" e o motor f2c já foram medidos até nov/2026, por isso o teste fora da amostra deles tem de ser em dados **anteriores** a dez/2025.

## Como se lê o veredicto

- **Intervalo de confiança por blocos:** os trades agrupam-se por semana e reamostram-se semanas inteiras (2000 vezes, semente fixa). Trades da mesma semana estão correlacionados, porque as criptos mexem juntas, e o intervalo por trade seria otimista. O relatório indica também o efeito mínimo detetável (≈ 2,8 × erro-padrão): abaixo disso a amostra não distingue edge de ruído.
- **Gates** (todos têm de passar):
  1. pelo menos 100 trades;
  2. limite inferior do intervalo por blocos acima de zero;
  3. melhor do que a direção ao calhas;
  4. positivo com custos conservadores (0,30%);
  5. maioria dos trimestres positivos.
- **Reprodutibilidade:** cada relatório regista o commit (marcado `dirty` se houver alterações locais em `backtest/` ou `_shared/`), os argumentos e o modo de entrada.

## Verificação

O motor f2c, corrido pelo laboratório em dez/2025–mai/2026, deu −0,032 R/trade (1521 trades). O backtester original, no mesmo período, deu −0,047 R/trade (1542). A diferença vem de só haver uma posição de cada vez por moeda e do stop com gap.

Com a medição corrigida (entrada na abertura seguinte, intervalo por blocos), o mesmo período dá −0,032 R, IC −0,146 a +0,061, efeito mínimo detetável +0,145 R. Com custos otimistas dá +0,042 R e com conservadores −0,139 R. Passa 2 dos 5 gates: tem trades suficientes e bate a direção ao calhas.

# Feature Engine (`supabase/functions/_shared/features/`)

Descreve o mercado em números; **não decide** long/short. O mesmo código serve o laboratório e, mais tarde, a produção (as edge functions importam de `_shared/`).

- **Point-in-time:** `contextAt(série, t)` é o único sítio que decide o que é conhecido em `t`:
  - vela de 1 h disponível no fecho;
  - funding no instante de liquidação (o liquidado, não o previsto);
  - open interest 5 min depois do timestamp.
- **Janela fixa:** cada feature lê só a janela que declara. O valor não depende de quanto histórico existe antes. O teste prova-o: recálculo integral = cálculo com só a janela. O `cs-engine` atual não cumpre isto, porque o ATR/ADX de Wilder muda com o n.º de velas recebidas.
- **Falta de dados é explícita:** `insuficiente`, `desatualizado`, `em_falta` ou `nao_aplicavel`. Nunca zero.
- **Versão:** `FEATURE_SET_VERSION` muda com qualquer fórmula ou janela. Cada feature tem também a sua versão e a origem dos dados ao vivo:
  - `bybit` = calculável com os endpoints que o bot já usa;
  - `binance` = só investigação. Exemplo: o volume agressor, que a Bybit não dá nas velas.
- **27 features em 6 famílias:**
  - tendência/momentum;
  - volatilidade;
  - volume;
  - derivados (funding, OI, quadrante preço/OI);
  - força relativa face ao BTC;
  - transversais (rank entre moedas, breadth, dispersão).

## Scan de features (`backtest/features/`)

```bash
deno run -A backtest/features/run.ts --from 2023-01-01 --to 2026-05-31                      # lista core (referência)
deno run -A backtest/features/run.ts --universe dyn --no-oi --from 2023-01-01 --to 2026-05-31  # universo point-in-time
```

Para cada hora e moeda calcula as features e, **à parte**, o retorno da abertura seguinte até +1/4/8/24 h. Mede três coisas:

1. **IC transversal:** se a feature ordena as moedas entre si.
2. **Spread Q5−Q1 em pontos base:** se dá direção. Compara-se com os 17 pb de custos.
3. **IC trimestre a trimestre:** se se mantém no tempo.

Incerteza por blocos semanais. Correção de Benjamini–Hochberg para os ~230 testes.

**Não é um backtest:** serve para escolher que hipóteses vale a pena escrever e testar no laboratório.

# Universo de ativos

- **Investigação (histórico, `backtest/universe/binance.ts`):** universo point-in-time a partir do arquivo da Binance, que inclui contratos já retirados.
  - Regra `uv-bn-2026.12.20-v1`, revista à segunda-feira com dados até domingo:
    - idade ≥ 60 dias;
    - negociou na véspera;
    - mediana do volume diário a 30 dias ≥ 20 M$;
    - top 50.
  - Exclui stablecoins, índices e contratos não-cripto (metais, ações).
  - Em 2023–mai/2026 passaram pelo universo 297 moedas diferentes. A lista core de 20 (a de hoje) fica como **referência**.
- **Produção (Bybit, função `cs-universe`, de 6 em 6 h):**
  - `cs_instrument_catalog`: todos os perpétuos USDT, com estado (descoberto, observação, ativo, suspenso, retirado) e mudanças de estado.
  - `cs_universe_snapshots`: volume, OI, funding previsto, spread e profundidade a ±0,5% e ±1% (60 mais negociados). Nunca se sobrescreve.
  - Os limites de elegibilidade ao vivo **ainda não estão fixados**. Saem da distribuição destes snapshots, e a regra entra versionada em `cs_universe` (`list_name` = versão).

## Carteiras long/short entre moedas (`backtest/portfolio/`)

```
deno run -A backtest/portfolio/run.ts                     # 8 configurações pré-registadas, 2023-01 → 2026-05, universo dinâmico
deno run -A backtest/portfolio/run.ts --only combo-d-ivol --holdout --from 2026-06-01 --to 2026-11-30   # veredicto final de UMA configuração
```

- Pré-registo (configurações e gates): `docs/preregisto-carteira-ls.md`. Não se mudam depois de ver resultados.
- Marcação diária às 00:00 UTC; execução na abertura da vela de 1 h seguinte à decisão; features canónicas (`fs-2026.12.20-v1`).
- Custos sobre o nocional transacionado (3 cenários), funding liquidado, moedas retiradas saem ao último preço.
- Relatório: bruto, custos, funding e líquido por ano; Sharpe com bootstrap semanal; β ao BTC; rotação; **custo de equilíbrio**
  (custo ida e volta a que o líquido seria zero); pior queda escalada para 15% de volatilidade; um controlo aleatório.
- Escreve também um `.json` com o resumo e as curvas, que vai para `cs_analyses.metrics.portfolio` e aparece no separador Análise.
- Primeiro resultado (21/12/2026): nenhuma configuração passa. Relatório em `docs/backtest-carteira-ls-2026-12-21.md`.

## Tendência a 3–7 dias e regime de mercado (`backtest/trend/`, `backtest/regime/`)

```
deno run -A --v8-flags=--max-old-space-size=12000 backtest/trend/run.ts     # 8 configurações, 2020-07 → 2026-05, universo dinâmico
deno run -A backtest/trend/run.ts --only xsm-w --holdout --from 2026-06-01 --to 2026-11-30   # veredicto final de UMA configuração
```

- Pré-registo: `docs/preregisto-tendencia-regime.md` (configurações, gates, nível intermédio "candidata a paper", variáveis de regime).
- Sinal: `tsmom_vn` (features `fs-2026.12.21-v2`): média das variações a 7, 14 e 28 dias em desvios-padrão da moeda.
- Sinais direcionais em `backtest/portfolio/core.ts` (`tsmom`, `tsmom-long`, `hold`, `random-ts`) e momentum entre moedas (`xsmom`).
- `backtest/regime/macro.ts` lê as fontes oficiais com atraso de publicação: Fed H.4.1 (balanço, conta do Tesouro, reverse repo), Fed H.10 (dólar amplo),
  Tesouro dos EUA (2 anos), CBOE (VIX), alternative.me (Fear & Greed). O FRED bloqueia pedidos automáticos deste ambiente.
- `backtest/regime/regime.ts` (puro): 7 variáveis, estado diário, episódios (≥ 14 dias) e t de Welch. Diagnóstico, não filtro.
- Resultado (21/12/2026): `xsm-w` passa os 5 gates na descoberta (Sharpe +1,09 [+0,32; +1,82]); `tsm-w` fica no nível intermédio (+0,56).
  O controlo aleatório pré-registado teve sorte (+0,91); em 37 outras sementes a média é −0,27. Relatório em `docs/backtest-tendencia-regime-2026-12-21.md`.

## Range trading 15 min / 3 min (`backtest/range/`)

Suportes e resistências por pivôs de 15 min, com entrada em 3 min por toque (ordem limite), rejeição ou furo e
recuperação. Controlos: rutura do nível e direção aleatória (20 sementes). Inclui a carteira (máx. 3 posições, 2 no mesmo
sentido, travão de −3 R por dia). Regras: `docs/preregisto-range-3m.md`.

```
deno run -A --v8-flags=--max-old-space-size=8000 backtest/range/run.ts          # 20 moedas, jan 2023 → mai 2026 (~1 min)
deno run -A backtest/range/run.ts --only C-far-b --holdout --from 2026-06-01 --to 2026-11-30
```

As velas de 3 min vêm do arquivo da Binance (~0,5 GB em cache) e são guardadas em colunas tipadas
(`backtest/range/data.ts`). Resultado de 21/12/2026: rejeitado (bruto ~0 em todas as variantes); ver
`docs/backtest-range-3m-2026-12-21.md`.

## Cascade Fade (`backtest/cascade/`)

Reversão depois de liquidações forçadas: vela de 15 min (5 velas de 3 min fechadas) com amplitude > 1,8 ATR,
volume > 2,2× a média e OI a cair > 1% em 2 h (métricas diárias do arquivo da Binance, `loadOI` em
`backtest/range/data.ts`). Entrada contra a vela com ordem limite 0,25 ATR além do fecho, ativa 3 min depois;
stop além do pavio; alvo 1,5 R; máximo 4 h. Seis variantes e direção aleatória (20 sementes). Regras e regra de
paragem: `docs/preregisto-cascade-fade.md`.

```
deno run -A --v8-flags=--max-old-space-size=8000 backtest/cascade/run.ts     # 20 moedas, 2022-01 → 2025-11
```

O `run.ts` recusa datas de dez/2025 em diante, já vistas pelo f2c. Resultado de 21/12/2026: rejeitado, com bruto
zero em todas as variantes. Pela regra de paragem, a rota intradiária fecha; ver `docs/backtest-cascade-fade-2026-12-21.md`.

## Paper trading ao vivo (`supabase/functions/cs-paper/`)

As carteiras `xsm-w` e `tsm-w` correm em paper desde 21/12/2026, com a mesma regra de pesos do backtest
(`supabase/functions/_shared/portfolio.ts`, importado pelos dois lados) e a mesma mecânica (`_shared/paper.ts`):
- marcação diária às 00:00 UTC com preços e funding da Bybit;
- rebalanceamento semanal;
- custo de 0,17% por troca.

Universo: top 50 cripto da Bybit com mediana de volume ≥ 10 M$/dia. Esse piso equivale a ~20–25 M$ na Binance;
no 1.º dia deu 41 moedas. Grava em `cs_paper_marks` e `cs_paper_positions`; aparece no Lab.
