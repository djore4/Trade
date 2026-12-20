// backtest/run.ts — corre o motor do CryptoScan sobre histórico da Bybit e escreve um relatório.
//
//   deno run -A backtest/run.ts                         # lista core, últimos 365 dias, modo balanced
//   deno run -A backtest/run.ts --days 730              # 2 anos
//   deno run -A backtest/run.ts --symbols BTCUSDT,ETHUSDT --from 2025-01-01 --to 2025-12-31
//   deno run -A backtest/run.ts --sens strict --refresh # outro modo; descarregar de novo
//
// Saída: backtest/out/relatorio-<de>_<até>.md e trades-<de>_<até>.csv. Cache dos dados em backtest/.cache.
import { parseArgs } from 'jsr:@std/cli@1/parse-args';
import { loadSeries } from './bybit.ts';
import { loadSeriesBinance } from './binance.ts';
import { report, runBacktest } from './report.ts';
import type { Series } from './engine.ts';

// Lista fixa core-2026-12 (cs_universe). Atenção: é a lista de HOJE — em períodos antigos há enviesamento de sobrevivência.
export const CORE = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'ZECUSDT', 'XRPUSDT', 'HYPEUSDT', 'NEARUSDT', 'DOGEUSDT', '1000PEPEUSDT', 'ENAUSDT',
  'ADAUSDT', 'SUIUSDT', 'AAVEUSDT', 'LINKUSDT', 'WLDUSDT', 'BNBUSDT', 'XMRUSDT', 'AVAXUSDT', 'APTUSDT', 'TRXUSDT'];

const a = parseArgs(Deno.args, { string: ['symbols', 'from', 'to', 'sens', 'days', 'out', 'source'], boolean: ['refresh'] });
const DAY = 86_400_000;
const today = Math.floor(Date.now() / DAY) * DAY;
const toMs = a.to ? Date.parse(a.to + 'T23:59:59Z') : today - 1;
const fromMs = a.from ? Date.parse(a.from + 'T00:00:00Z') : toMs - (Number(a.days) || 365) * DAY + 1;
const symbols = a.symbols ? a.symbols.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) : CORE;
const sens = a.sens ?? 'balanced';
const here = new URL('.', import.meta.url).pathname;
const outDir = a.out ?? `${here}out`, cacheDir = `${here}.cache`;
// Aquecimento: o funding usa até 100 registos (≈33 dias a 8 h) e as velas 200 × 15 min.
const dataFrom = fromMs - 40 * DAY;

const log = (m: string) => console.error(m);
// Fonte: binance (arquivo público, por omissão) ou bybit (API; bloqueada em alguns países).
const source = a.source ?? 'binance';
const series: Series[] = [];
for (const s of symbols) {
  try { series.push(source === 'bybit' ? await loadSeries(s, dataFrom, toMs, cacheDir, a.refresh, log) : await loadSeriesBinance(s, dataFrom, toMs, cacheDir, log)); }
  catch (e) { log(`${s}: falhou (${(e as Error).message}) — fica de fora`); }
}
if (!series.length) { log('Sem dados. A Bybit está acessível a partir daqui?'); Deno.exit(1); }

log('A correr o motor vela a vela…');
const res = runBacktest(series, { fromMs, toMs, sens, log, source });
const tag = `${new Date(fromMs).toISOString().slice(0, 10)}_${new Date(toMs).toISOString().slice(0, 10)}`;
await Deno.mkdir(outDir, { recursive: true });
const md = report(res);
await Deno.writeTextFile(`${outDir}/relatorio-${tag}.md`, md);
await Deno.writeTextFile(`${outDir}/trades-${tag}.csv`,
  'data,simbolo,lado,setup,regime,score,confianca,stop_pct,resultado_r,saida,velas\n' +
  res.trades.map((t) => [new Date(t.t).toISOString(), t.symbol, t.dir > 0 ? 'long' : 'short', t.setup, t.regime, t.score.toFixed(1), t.conf.toFixed(2), t.stopPct.toFixed(2), t.r.toFixed(3), t.hit, t.bars].join(',')).join('\n'));
console.log(md);
log(`\nRelatório: ${outDir}/relatorio-${tag}.md`);
