// backtest/range/run.ts — range trading 15 min / 3 min (docs/preregisto-range-3m.md).
//
//   deno run -A --v8-flags=--max-old-space-size=8000 backtest/range/run.ts
//   (descoberta 2023-01-01 → 2026-05-31, 20 moedas do núcleo; --only <id> --holdout para o veredicto final de UMA variante)
import { parseArgs } from 'jsr:@std/cli@1/parse-args';
import { HOLDOUT_FROM } from '../lab/core.ts';
import { FEE_SCENARIOS } from '../lab/stats.ts';
import { CORE } from '../universe.ts';
import { gitStamp } from '../universe/load.ts';
import { buildShared, MAIN_ID, randomReplay, runVariant, simulateBook, VARIANTS, type RTrade } from './core.ts';
import { load3m } from './data.ts';
import { rangeReport, summarize } from './report.ts';

const a = parseArgs(Deno.args, { string: ['from', 'to', 'only', 'out', 'symbols', 'seeds'], boolean: ['holdout'] });
const fromMs = a.from ? Date.parse(a.from + 'T00:00:00Z') : Date.UTC(2023, 0, 1);
const toMs = a.to ? Date.parse(a.to + 'T23:59:59.999Z') : HOLDOUT_FROM - 1;
if (toMs >= HOLDOUT_FROM && !a.holdout) { console.error('O período entra no PERÍODO TRANCADO. Usa --to anterior a 2026-06-01 ou --holdout.'); Deno.exit(1); }
if (a.holdout && !a.only) { console.error('No período trancado corre-se UMA variante: indica --only.'); Deno.exit(1); }
const here = new URL('..', import.meta.url).pathname, cacheDir = `${here}.cache`, outDir = a.out ?? `${here}out`;
const symbols = a.symbols ? a.symbols.split(',') : CORE;
const variants = a.only ? VARIANTS.filter((v) => v.id === a.only) : VARIANTS;
const SEEDS = a.seeds ? +a.seeds : 20, fees = FEE_SCENARIOS.base;
const t0 = performance.now(), el = () => `${((performance.now() - t0) / 1000).toFixed(0)} s`;

const trades = new Map<string, RTrade[]>(variants.map((v) => [v.id, []]));
const rnd = new Map<string, { s: number; n: number }[]>(variants.map((v) => [v.id, Array.from({ length: SEEDS }, () => ({ s: 0, n: 0 }))]));
const coverage: Record<string, string> = {};
for (const [si, sym] of symbols.entries()) {
  const s = await load3m(sym, fromMs - 31 * 86_400_000, toMs, cacheDir);
  if (s.k3.n < 10_000) { coverage[sym] = 'sem dados'; continue; }
  coverage[sym] = `desde ${new Date(Math.max(s.k3.t[0], fromMs)).toISOString().slice(0, 7)}`;
  const sh = buildShared(s.k3);
  for (const v of variants) {
    const tr = runVariant(v, sym, s.k3, s.funding, sh, fees, fromMs, toMs);
    trades.get(v.id)!.push(...tr);
    const acc = rnd.get(v.id)!;
    for (let k = 0; k < SEEDS; k++) {
      const rr = randomReplay(tr, s.k3, s.funding, fees, 1000 * (k + 1) + si);
      for (const x of rr) { acc[k].s += x.r; acc[k].n++; }
    }
  }
  console.error(`${sym}: ${s.k3.n} velas · ${variants.map((v) => `${v.id} ${trades.get(v.id)!.filter((t) => t.symbol === sym).length}`).join(' ')} · ${el()}`);
}

const res = variants.map((v) => summarize(v, trades.get(v.id)!, rnd.get(v.id)!.filter((x) => x.n).map((x) => x.s / x.n), fromMs, toMs));
const commit = await gitStamp();
const tag = `range-3m${a.holdout ? '-holdout' : ''}-${new Date(fromMs).toISOString().slice(0, 10)}_${new Date(toMs).toISOString().slice(0, 10)}`;
await Deno.mkdir(outDir, { recursive: true });
const md = rangeReport(res, { from: new Date(fromMs).toISOString().slice(0, 10), to: new Date(toMs).toISOString().slice(0, 10), symbols, commit, secs: (performance.now() - t0) / 1000, coverage });
await Deno.writeTextFile(`${outDir}/${tag}.md`, md);
await Deno.writeTextFile(`${outDir}/${tag}.json`, JSON.stringify({
  main: MAIN_ID, period: [fromMs, toMs], commit, coverage,
  results: res.map((s) => ({ ...s, v: undefined, entry: s.v.entry, target: s.v.target, ctx: s.v.ctx })),
  curves: Object.fromEntries(res.map((s) => [s.id, simulateCurve(trades.get(s.id)!)])),
}, null, 1));
console.error(`feito em ${el()} → ${outDir}/${tag}.md`);
console.log(md);

// curva da conta (≤ 200 pontos) para o gráfico do separador
function simulateCurve(tr: RTrade[]) {
  const c = simulateBook(tr).curve, step = Math.max(1, Math.ceil(c.length / 200));
  return c.filter((_, i) => i % step === 0 || i === c.length - 1).map((p) => [p.t, Math.round(p.eq * 100) / 100]);
}
