// backtest/audit/combo.ts — exploratório (pós-reteste): xsm-w + tsm-3d com o mesmo risco. Não é pré-registado.
import { parseArgs } from 'jsr:@std/cli@1/parse-args';
import { HOLDOUT_FROM } from '../lab/core.ts';
import { loadUniverseSeries } from '../universe/load.ts';
import { netOf, runPortfolio, type PortConfig } from '../portfolio/core.ts';
import { loadSpot } from './spotdata.ts';
const a = parseArgs(Deno.args, { string: ['period'] });
const spot = a.period === 'spot';
const FROM = spot ? Date.UTC(2018, 6, 1) : Date.UTC(2020, 6, 1), TO = spot ? Date.UTC(2020, 5, 30, 23, 59, 59) : HOLDOUT_FROM - 1, COST = spot ? 0.30 : 0.17;
const here = new URL('..', import.meta.url).pathname, log = (s: string) => console.error(s);
const U = spot ? await loadSpot(Date.UTC(2018, 0, 1), TO, log) : await loadUniverseSeries({ fromMs: FROM, toMs: TO, dyn: true, oi: false, cacheDir: `${here}.cache`, log, warmupDays: 40 });
const w = { stepH: 24, rebalEvery: 7, weighting: 'ivol', q: 0.2 } as const;
const run = (cfg: PortConfig) => new Map(runPortfolio(U.series, U.btc, FROM, TO, cfg, U.member).map((m) => [m.t, netOf(m, COST)]));
const X = run({ id: 'xsm-w', signal: 'xsmom', ...w }), T = run({ id: 'tsm-3d', signal: 'tsmom', ...w, rebalEvery: 3 });
const ts = [...X.keys()].filter((t) => T.has(t)), x = ts.map((t) => X.get(t)!), y = ts.map((t) => T.get(t)!);
const mean = (v: number[]) => v.reduce((p, q) => p + q, 0) / v.length, sd = (v: number[]) => { const m = mean(v); return Math.sqrt(v.reduce((p, q) => p + (q - m) ** 2, 0) / (v.length - 1)); };
const sh = (v: number[]) => mean(v) / sd(v) * Math.sqrt(365);
const corr = (() => { const mx = mean(x), my = mean(y); let s = 0; for (let i = 0; i < x.length; i++) s += (x[i] - mx) * (y[i] - my); return s / (x.length - 1) / sd(x) / sd(y); })();
// mesmo risco: cada uma escalada para a mesma volatilidade (com a vol da amostra inteira: otimista, só para leitura)
const c = x.map((v, i) => 0.5 * v / sd(x) + 0.5 * y[i] / sd(y));
const yrs: Record<string, number[]> = {}; ts.forEach((t, i) => (yrs[new Date(t).getUTCFullYear()] ??= []).push(c[i]));
console.log(JSON.stringify({ period: spot ? 'spot 2018-07 → 2020-06' : 'descoberta', dias: ts.length, corr: +corr.toFixed(2), sh_xsm: +sh(x).toFixed(2), sh_tsm3d: +sh(y).toFixed(2), sh_combo: +sh(c).toFixed(2),
  combo_por_ano: Object.fromEntries(Object.entries(yrs).map(([k, v]) => [k, +sh(v).toFixed(2)])) }));
