// backtest/audit/xsm.ts — auditoria do momentum entre moedas (xsm-w), pedida em docs/auditoria-xsm.md.
//   deno run -A --v8-flags=--max-old-space-size=12000 backtest/audit/xsm.ts [--seeds 100]
// 1) reproduz o xsm-w; 2) distribuição de 100 carteiras aleatórias com a mesma construção (tira a sorte de uma semente);
// 3) pernas separadas (long-only, short-only, a 1×) e frequências de rebalanceamento; 4) período trancado (JÁ GASTO: exploratório).
import { parseArgs } from 'jsr:@std/cli@1/parse-args';
import { HOLDOUT_FROM } from '../lab/core.ts';
import { loadUniverseSeries } from '../universe/load.ts';
import { portStats, runPortfolio, type Mark, type PortConfig } from '../portfolio/core.ts';
const a = parseArgs(Deno.args, { string: ['seeds'] });
const NSEED = Number(a.seeds ?? 100);
const here = new URL('..', import.meta.url).pathname, cacheDir = `${here}.cache`;
const log = (s: string) => console.error(s);
const w = { stepH: 24, rebalEvery: 7, weighting: 'ivol', q: 0.2 } as const;
const PER = [
  { id: 'descoberta', from: Date.UTC(2020, 6, 1), to: HOLDOUT_FROM - 1 },
  { id: 'trancado (já gasto)', from: HOLDOUT_FROM, to: Date.UTC(2026, 10, 30, 23, 59, 59) },
];
const sum = (ms: Mark[], c = 0.17) => {
  const s = portStats(ms, c, 0.15, 24, 400);
  const yrs = Object.fromEntries(s.byYear.map((y: { y: string; net: number }) => [y.y, +(y.net * 100).toFixed(1)]));
  return { sharpe: +s.sharpe.toFixed(2), lo: +s.sharpeLo.toFixed(2), hi: +s.sharpeHi.toFixed(2), net: +(s.annNet * 100).toFixed(1), gross: +(s.annGross * 100).toFixed(1),
    cost: +(s.annCost * 100).toFixed(1), fund: +(s.annFund * 100).toFixed(1), dd: +(s.maxDD * 100).toFixed(0), years: yrs };
};
const quick = (ms: Mark[], c = 0.17) => portStats(ms, c, 0.15, 24, 1).sharpe;
const out: Record<string, unknown> = {};
for (const P of PER) {
  const U = await loadUniverseSeries({ fromMs: P.from, toMs: P.to, dyn: true, oi: false, cacheDir, log, warmupDays: 40 });
  const run = (cfg: PortConfig) => runPortfolio(U.series, U.btc, P.from, P.to, cfg, U.member);
  const R: Record<string, unknown> = {};
  const cfgs: [string, PortConfig][] = [
    ['xsm-w', { id: 'xsm-w', signal: 'xsmom', ...w }],
    ['xsm-w só long (1×)', { id: 'xl', signal: 'xsmom', ...w, leg: 'long' } as PortConfig],
    ['xsm-w só short (1×)', { id: 'xs', signal: 'xsmom', ...w, leg: 'short' } as PortConfig],
    ['top 50 igual, sempre long (hold-w)', { id: 'hold-w', signal: 'hold', ...w }],
    ['xsm diário', { id: 'x1', signal: 'xsmom', ...w, rebalEvery: 1 }],
    ['xsm 3 dias', { id: 'x3', signal: 'xsmom', ...w, rebalEvery: 3 }],
    ['xsm 14 dias', { id: 'x14', signal: 'xsmom', ...w, rebalEvery: 14 }],
    ['xsm 28 dias', { id: 'x28', signal: 'xsmom', ...w, rebalEvery: 28 }],
    ['xsm-w 10%', { id: 'xq1', signal: 'xsmom', ...w, q: 0.1 }],
    ['xsm-w 30%', { id: 'xq3', signal: 'xsmom', ...w, q: 0.3 }],
  ];
  for (const [nm, cfg] of cfgs) { const ms = run(cfg); R[nm] = { base: sum(ms), conservador: sum(ms, 0.30).net, otimista: sum(ms, 0.08).net }; log(`${P.id} · ${nm}: ${JSON.stringify((R[nm] as any).base)}`); }
  // carteiras aleatórias com a mesma construção (transversal: long 20% / short 20% sorteados; e só long sorteado)
  const dist = (signal: string, leg?: string) => {
    const xs: number[] = [];
    for (let s = 1; s <= NSEED; s++) xs.push(quick(run({ id: 'rnd', signal: signal as PortConfig['signal'], ...w, seed: s, ...(leg ? { leg } : {}) } as PortConfig)));
    xs.sort((p, q) => p - q);
    const qn = (p: number) => +xs[Math.floor(p * (xs.length - 1))].toFixed(2);
    return { n: xs.length, media: +(xs.reduce((x, y) => x + y, 0) / xs.length).toFixed(2), p5: qn(0.05), p50: qn(0.5), p95: qn(0.95), max: qn(1), xs };
  };
  const dLS = dist('random'), dL = dist('random', 'long');
  const xsmSh = (R['xsm-w'] as any).base.sharpe, xlSh = (R['xsm-w só long (1×)'] as any).base.sharpe;
  R['aleatório long/short (mesma construção)'] = { ...dLS, xs: undefined, xsm_percentil: +(dLS.xs.filter((x) => x < xsmSh).length / dLS.n).toFixed(3) };
  R['aleatório só long (mesma construção)'] = { ...dL, xs: undefined, xsm_long_percentil: +(dL.xs.filter((x) => x < xlSh).length / dL.n).toFixed(3) };
  log(`${P.id} · aleatório L/S: ${JSON.stringify(R['aleatório long/short (mesma construção)'])}`);
  log(`${P.id} · aleatório só long: ${JSON.stringify(R['aleatório só long (mesma construção)'])}`);
  out[P.id] = R;
}
await Deno.writeTextFile(`${here}out/auditoria-xsm.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
