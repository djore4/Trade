// backtest/audit/reteste.ts — reteste das carteiras com 100 aleatórias da mesma construção (pré-registo: docs/reteste-2026-12-24.md).
//   deno run -A --v8-flags=--max-old-space-size=12000 backtest/audit/reteste.ts --period disc|spot
import { parseArgs } from 'jsr:@std/cli@1/parse-args';
import { HOLDOUT_FROM } from '../lab/core.ts';
import { loadUniverseSeries } from '../universe/load.ts';
import { portStats, runPortfolio, type Mark, type PortConfig } from '../portfolio/core.ts';
import { loadSpot } from './spotdata.ts';
const a = parseArgs(Deno.args, { string: ['period', 'seeds'] });
const spot = a.period === 'spot', NS = Number(a.seeds ?? 100);
const FROM = spot ? Date.UTC(2018, 0, 1) : Date.UTC(2020, 6, 1), TO = spot ? Date.UTC(2020, 5, 30, 23, 59, 59) : HOLDOUT_FROM - 1;
const COST = spot ? 0.30 : 0.17;
const here = new URL('..', import.meta.url).pathname, log = (s: string) => console.error(s);
const U = spot ? await loadSpot(FROM, TO, log) : await loadUniverseSeries({ fromMs: FROM, toMs: TO, dyn: true, oi: false, cacheDir: `${here}.cache`, log, warmupDays: 40 });
const run = (cfg: PortConfig) => runPortfolio(U.series, U.btc, FROM, TO, cfg, U.member);
const shp = (r: number[]) => { const n = r.length, m = r.reduce((x, y) => x + y, 0) / n, s = Math.sqrt(r.reduce((x, y) => x + (y - m) ** 2, 0) / (n - 1)); return s > 0 ? m / s * Math.sqrt(365) : 0; };
const metr = (ms: Mark[]) => {
  const g = ms.map((m) => m.gross), yrs = ms.length / 365;
  const annG = g.reduce((x, y) => x + y, 0) / yrs, annF = ms.reduce((x, m) => x + m.fund, 0) / yrs, annT = ms.reduce((x, m) => x + m.turnover, 0) / yrs;
  const s = portStats(ms, COST, 0.15, 24, 400);
  return { grossSh: +shp(g).toFixed(2), netSh: +s.sharpe.toFixed(2), netLo: +s.sharpeLo.toFixed(2), netHi: +s.sharpeHi.toFixed(2), annGross: +(annG * 100).toFixed(1), annFund: +(annF * 100).toFixed(1),
    annNet: +(s.annNet * 100).toFixed(1), turnover: Math.round(annT), beCost: annT > 0 ? +((annG - annF) / annT * 200).toFixed(3) : null, dd: +(s.maxDD * 100).toFixed(0),
    years: Object.fromEntries(s.byYear.map((y: { y: string; net: number }) => [y.y, +(y.net * 100).toFixed(1)])), posQ: Math.round(s.posQ * 100) };
};
const d = { stepH: 24, rebalEvery: 1, weighting: 'ivol', q: 0.2 } as const, w = { ...d, rebalEvery: 7 } as const;
type C = { cfg: PortConfig; rnd: string };
const CFG: C[] = [
  { cfg: { id: 'combo-d-ivol', signal: 'combo', ...d }, rnd: 'xs-d' },
  { cfg: { id: 'lowvol-d-ivol', signal: 'lowvol', ...d }, rnd: 'xs-d' },
  { cfg: { id: 'reversal-d-ivol', signal: 'reversal', ...d }, rnd: 'xs-d' },
  { cfg: { id: 'combo-w-ivol', signal: 'combo', ...w }, rnd: 'xs-w' },
  { cfg: { id: 'lowvol-w-ivol', signal: 'lowvol', ...w }, rnd: 'xs-w' },
  { cfg: { id: 'xsm-w', signal: 'xsmom', ...w }, rnd: 'xs-w' },
  { cfg: { id: 'tsm-w', signal: 'tsmom', ...w }, rnd: 'ts-w' },
  { cfg: { id: 'tsm-3d', signal: 'tsmom', ...w, rebalEvery: 3 }, rnd: 'ts-3' },
  { cfg: { id: 'tsm-w-long', signal: 'tsmom-long', ...w }, rnd: 'ts-w' },
  // variantes novas do xsm-w (desenvolvimento)
  { cfg: { id: 'xsm-w-buf30', signal: 'xsmom', ...w, buffer: 0.3 }, rnd: 'xs-w' },
  { cfg: { id: 'xsm-w-buf40', signal: 'xsmom', ...w, buffer: 0.4 }, rnd: 'xs-w' },
  { cfg: { id: 'xsm-w-long', signal: 'xsmom', ...w, leg: 'long' }, rnd: 'xl-w' },
  { cfg: { id: 'xsm-w-long-filtro', signal: 'xsmom', ...w, leg: 'long', breadth: 0.5 }, rnd: 'xl-w' },
  ...(spot ? [] : [
    { cfg: { id: 'carry-w', signal: 'carry', ...w }, rnd: 'xs-w' },
    { cfg: { id: 'xsm-carry-w', signal: 'xsm-carry', ...w }, rnd: 'xs-w' },
  ] as C[]),
];
const RND: Record<string, (s: number) => PortConfig> = {
  'xs-d': (s) => ({ id: 'r', signal: 'random', ...d, seed: s }),
  'xs-w': (s) => ({ id: 'r', signal: 'random', ...w, seed: s }),
  'xl-w': (s) => ({ id: 'r', signal: 'random', ...w, seed: s, leg: 'long' }),
  'ts-w': (s) => ({ id: 'r', signal: 'random-ts', ...w, seed: s }),
  'ts-3': (s) => ({ id: 'r', signal: 'random-ts', ...w, rebalEvery: 3, seed: s }),
};
const out: Record<string, unknown> = { period: spot ? 'spot 2018-01 → 2020-06' : 'descoberta 2020-07 → 2026-05', cost: COST };
const dist: Record<string, { g: number[]; n: number[] }> = {};
for (const k of new Set(CFG.map((c) => c.rnd))) {
  const g: number[] = [], n: number[] = [];
  for (let s = 1; s <= NS; s++) { const ms = run(RND[k](s)); g.push(shp(ms.map((m) => m.gross))); n.push(portStats(ms, COST, 0.15, 24, 1).sharpe); }
  g.sort((x, y) => x - y); n.sort((x, y) => x - y); dist[k] = { g, n };
  const q = (v: number[], p: number) => +v[Math.floor(p * (v.length - 1))].toFixed(2);
  out[`aleatórias ${k}`] = { bruto: { p50: q(g, 0.5), p95: q(g, 0.95), max: q(g, 1) }, liquido: { p50: q(n, 0.5), p95: q(n, 0.95), max: q(n, 1) } };
  log(`aleatórias ${k}: ${JSON.stringify(out[`aleatórias ${k}`])}`);
}
for (const c of CFG) {
  const m = metr(run(c.cfg)), D = dist[c.rnd];
  const r = { ...m, pctBruto: D.g.filter((x) => x < m.grossSh).length / D.g.length * 100, pctLiq: D.n.filter((x) => x < m.netSh).length / D.n.length * 100 };
  out[c.cfg.id] = r; log(`${c.cfg.id}: ${JSON.stringify(r)}`);
}
await Deno.writeTextFile(`${here}out/reteste-${spot ? 'spot' : 'disc'}.json`, JSON.stringify(out, null, 1));
