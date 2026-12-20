// backtest/portfolio/run.ts — backtest das carteiras long/short pré-registadas (docs/preregisto-carteira-ls.md).
//
//   deno run -A backtest/portfolio/run.ts                         (descoberta: 2023-01-01 → 2026-05-31, universo dinâmico)
//   opções: --from/--to, --universe core|dyn (dyn por omissão), --only combo-d-ivol (uma configuração),
//           --holdout (período trancado: só para o veredicto final de UMA configuração)
import { parseArgs } from 'jsr:@std/cli@1/parse-args';
import { HOLDOUT_FROM } from '../lab/core.ts';
import { COST_SCENARIOS } from '../lab/stats.ts';
import { gitStamp, loadUniverseSeries } from '../universe/load.ts';
import { portStats, runPortfolio, type PortConfig } from './core.ts';
import { beCostRT, gates, GRID, MAIN_ID, portReport } from './report.ts';

const a = parseArgs(Deno.args, { string: ['from', 'to', 'universe', 'only', 'out'], boolean: ['holdout'] });
const fromMs = a.from ? Date.parse(a.from + 'T00:00:00Z') : Date.UTC(2023, 0, 1);
const toMs = a.to ? Date.parse(a.to + 'T23:59:59.999Z') : HOLDOUT_FROM - 1;
if (toMs >= HOLDOUT_FROM && !a.holdout) { console.error('O período entra no PERÍODO TRANCADO. Usa --to anterior a 2026-06-01 ou --holdout.'); Deno.exit(1); }
if (a.holdout && !a.only) { console.error('No período trancado corre-se UMA configuração: indica --only.'); Deno.exit(1); }
const here = new URL('..', import.meta.url).pathname, cacheDir = `${here}.cache`, outDir = a.out ?? `${here}out`;
const log = (s: string) => console.error(s);
const dyn = a.universe !== 'core';

const U = await loadUniverseSeries({ fromMs, toMs, dyn, oi: false, cacheDir, log, warmupDays: 10 });
const grid: PortConfig[] = a.only ? GRID.filter((g) => g.id === a.only) : GRID;
if (!grid.length) { console.error(`Configuração desconhecida: ${a.only}`); Deno.exit(1); }

const t0 = performance.now(), results = [];
for (const cfg of grid) {
  const ms = runPortfolio(U.series, U.btc, fromMs, toMs, cfg, U.member);
  const byCost = Object.fromEntries(COST_SCENARIOS.map((c) => [c.id, portStats(ms, c.costRT, 0.15, cfg.stepH)]));
  const legs = { long: ms.reduce((s, m) => s + m.longRet, 0), short: ms.reduce((s, m) => s + m.shortRet, 0), years: byCost.base.years };
  results.push({ cfg, byCost, legs });
  log(`${cfg.id}: Sharpe líquido (base) ${byCost.base.sharpe.toFixed(2)} [${byCost.base.sharpeLo.toFixed(2)}; ${byCost.base.sharpeHi.toFixed(2)}] · ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}

const commit = await gitStamp();
const meta = {
  commit, args: `deno run -A backtest/portfolio/run.ts ${Deno.args.join(' ')}`, universe: U.note, fromMs, toMs,
  generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', holdout: !!a.holdout,
};
const md = portReport(results, meta);
const tag = `carteira-${dyn ? 'dyn' : 'core'}-${a.holdout ? 'TRANCADO-' : ''}${new Date(fromMs).toISOString().slice(0, 10)}_${new Date(toMs).toISOString().slice(0, 10)}`;
await Deno.mkdir(outDir, { recursive: true });
await Deno.writeTextFile(`${outDir}/${tag}.md`, md);
// resumo para o separador Análise (cs_hypotheses.metrics)
const main = results.find((r) => r.cfg.id === (a.only ?? MAIN_ID)) ?? results[0];
const best = results.filter((r) => r.cfg.signal !== 'random').reduce((x, y) => y.byCost.base.sharpe > x.byCost.base.sharpe ? y : x);
const pick = (s: ReturnType<typeof portStats>) => ({
  ann_net: +s.annNet.toFixed(4), ann_gross: +s.annGross.toFixed(4), ann_cost: +s.annCost.toFixed(4), ann_fund: +s.annFund.toFixed(4),
  sharpe: +s.sharpe.toFixed(2), sharpe_lo: +s.sharpeLo.toFixed(2), sharpe_hi: +s.sharpeHi.toFixed(2),
  max_dd15: +s.maxDD.toFixed(3), be_cost: Number.isFinite(beCostRT(s)) ? +beCostRT(s).toFixed(3) : null, beta: +s.beta.toFixed(2), turnover_yr: +s.turnoverYr.toFixed(0), pos_q: +s.posQ.toFixed(2),
});
await Deno.writeTextFile(`${outDir}/${tag}.json`, JSON.stringify({
  main: main.cfg.id, period: [meta.fromMs, meta.toMs], commit,
  configs: Object.fromEntries(results.map((r) => [r.cfg.id, { base: pick(r.byCost.base), conservador: pick(r.byCost.conservador) }])),
  best: best.cfg.id,
  series: Object.fromEntries([main, best].map((r) => [r.cfg.id, {
    by_year: r.byCost.base.byYear.map((y) => [y.y, +y.net.toFixed(4)]),
    gates: gates(r.byCost.base, r.byCost.conservador).map((g) => ({ id: g.id, text: g.text, value: g.value, pass: g.pass })),
    curve: r.byCost.base.curve.map((c) => [new Date(c.t).toISOString().slice(0, 10), +c.eq.toFixed(3)]),
  }])),
}, null, 1));
console.log(md);
log(`\nRelatório: ${outDir}/${tag}.md (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
