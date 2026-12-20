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
