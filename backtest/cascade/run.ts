// backtest/cascade/run.ts — Cascade Fade com entrada maker (docs/preregisto-cascade-fade.md).
//
//   deno run -A --v8-flags=--max-old-space-size=8000 backtest/cascade/run.ts
//   (2022-01-01 → 2025-11-30, 20 moedas do núcleo; dez/2025 em diante já foi visto pelo f2c)
import { parseArgs } from 'jsr:@std/cli@1/parse-args';
import { FEE_SCENARIOS } from '../lab/stats.ts';
import { CORE } from '../universe.ts';
import { gitStamp } from '../universe/load.ts';
import { simulateBook, type RTrade } from '../range/core.ts';
import { load3m, loadOI } from '../range/data.ts';
import { build15, detectEvents, MAIN_ID, randomReplay, runVariant, VARIANTS } from './core.ts';
import { cascadeReport, summarize } from './report.ts';

const DAY = 86_400_000;
const a = parseArgs(Deno.args, { string: ['from', 'to', 'out', 'symbols', 'seeds'], boolean: ['replica'] });
const fromMs = a.from ? Date.parse(a.from + 'T00:00:00Z') : Date.UTC(2022, 0, 1);
const toMs = a.to ? Date.parse(a.to + 'T23:59:59.999Z') : Date.UTC(2025, 10, 30, 23, 59, 59, 999);
// O pré-registo só permite dez/2025 → mai/2026 como réplica única, e só se a principal passar.
if (toMs >= Date.UTC(2025, 11, 1) && !a.replica) { console.error('dez/2025 em diante já foi visto pelo f2c: usa --to ≤ 2025-11-30, ou --replica (só se a principal passar).'); Deno.exit(1); }
const here = new URL('..', import.meta.url).pathname, cacheDir = `${here}.cache`, outDir = a.out ?? `${here}out`;
const symbols = a.symbols ? a.symbols.split(',') : CORE;
const SEEDS = a.seeds ? +a.seeds : 20, fees = FEE_SCENARIOS.base;
const t0 = performance.now(), el = () => `${((performance.now() - t0) / 1000).toFixed(0)} s`;

const trades = new Map<string, RTrade[]>(VARIANTS.map((v) => [v.id, []]));
const events: Record<string, number> = Object.fromEntries(VARIANTS.map((v) => [v.id, 0]));
const rnd = Array.from({ length: SEEDS }, () => ({ s: 0, n: 0 }));
const coverage: Record<string, string> = {};
for (const [si, sym] of symbols.entries()) {
  const s = await load3m(sym, fromMs - 31 * DAY, toMs, cacheDir);
  if (s.k3.n < 10_000) { coverage[sym] = 'sem dados'; console.error(`${sym}: sem dados`); continue; }
  const oi = await loadOI(sym, Math.max(fromMs, s.k3.t[0]) - DAY, toMs, cacheDir);
  coverage[sym] = `desde ${new Date(Math.max(s.k3.t[0], fromMs)).toISOString().slice(0, 7)}${oi.n ? '' : ' (sem OI)'}`;
  const b = build15(s.k3);
  for (const v of VARIANTS) {
    events[v.id] += detectEvents(b, oi, v, fromMs, toMs).length;
    const tr = runVariant(v, sym, s.k3, b, oi, s.funding, fees, fromMs, toMs);
    trades.get(v.id)!.push(...tr);
    if (v.id === MAIN_ID) {
      for (let k = 0; k < SEEDS; k++) for (const x of randomReplay(tr, s.k3, s.funding, fees, 1000 * (k + 1) + si)) { rnd[k].s += x.r; rnd[k].n++; }
    }
  }
  console.error(`${sym}: ${s.k3.n} velas 3m, ${oi.n} OI · ${VARIANTS.map((v) => `${v.id} ${trades.get(v.id)!.filter((t) => t.symbol === sym).length}`).join(' ')} · ${el()}`);
}

const res = VARIANTS.map((v) => summarize(v, trades.get(v.id)!, v.id === MAIN_ID ? rnd.filter((x) => x.n).map((x) => x.s / x.n) : [], fromMs, toMs));
const commit = await gitStamp();
const tag = `cascade-fade${a.replica ? '-replica' : ''}-${new Date(fromMs).toISOString().slice(0, 10)}_${new Date(toMs).toISOString().slice(0, 10)}`;
await Deno.mkdir(outDir, { recursive: true });
const md = cascadeReport(res, { from: new Date(fromMs).toISOString().slice(0, 10), to: new Date(toMs).toISOString().slice(0, 10), symbols, commit, secs: (performance.now() - t0) / 1000, coverage, events });
await Deno.writeTextFile(`${outDir}/${tag}.md`, md);
await Deno.writeTextFile(`${outDir}/${tag}.json`, JSON.stringify({
  main: MAIN_ID, period: [fromMs, toMs], commit, coverage, events,
  results: res.map((s) => ({ ...s, v: undefined })),
  curves: Object.fromEntries(res.map((s) => [s.id, curve(trades.get(s.id)!)])),
}, null, 1));
console.error(`feito em ${el()} → ${outDir}/${tag}.md`);
console.log(md);

function curve(tr: RTrade[]) {
  const c = simulateBook(tr).curve, step = Math.max(1, Math.ceil(c.length / 200));
  return c.filter((_, i) => i % step === 0 || i === c.length - 1).map((p) => [p.t, Math.round(p.eq * 100) / 100]);
}
