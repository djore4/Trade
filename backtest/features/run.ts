// backtest/features/run.ts — scan de features sobre o histórico (Binance, arquivo público).
//
//   deno run -A backtest/features/run.ts --from 2023-01-01 --to 2026-05-31
//   opções: --universe core|dyn  core = lista fixa de 20 (a de hoje: referência, com enviesamento de sobrevivência);
//                                 dyn = universo point-in-time da Binance (regra RULE_V1: top 50 por volume, revisto à semana)
//           --symbols BTCUSDT,ETHUSDT (lista manual)
//           --no-oi (não descarrega open interest: poupa ~1 ficheiro por moeda e dia)
//           --holdout (permite entrar no período trancado)
import { parseArgs } from 'jsr:@std/cli@1/parse-args';
import { HOLDOUT_FROM } from '../lab/core.ts';
import { buildPanel } from './scan.ts';
import { gitStamp, loadUniverseSeries } from '../universe/load.ts';
import { scanReport } from './report.ts';

const a = parseArgs(Deno.args, { string: ['from', 'to', 'symbols', 'out', 'label', 'universe'], boolean: ['holdout', 'oi'], negatable: ['oi'], default: { oi: true } });
const toMs = a.to ? Date.parse(a.to + 'T23:59:59.999Z') : HOLDOUT_FROM - 1;
const fromMs = a.from ? Date.parse(a.from + 'T00:00:00Z') : Date.UTC(2023, 0, 1);
if (toMs >= HOLDOUT_FROM && !a.holdout) { console.error('O período entra no PERÍODO TRANCADO. Usa --to anterior a 2026-06-01 ou --holdout.'); Deno.exit(1); }
const here = new URL('..', import.meta.url).pathname, cacheDir = `${here}.cache`, outDir = a.out ?? `${here}out`;
const log = (s: string) => console.error(s);
const dyn = a.universe === 'dyn';

const U = await loadUniverseSeries({ fromMs, toMs, dyn, symbols: a.symbols ? a.symbols.split(',').map((x) => x.trim().toUpperCase()) : undefined, oi: a.oi, cacheDir, log });
const { series, btc, member } = U;
const t0 = performance.now();
const P = buildPanel(series, btc, fromMs, toMs, member);
log(`painel: ${P.t.length} linhas em ${((performance.now() - t0) / 1000).toFixed(1)} s`);
const commit = await gitStamp();
const r = scanReport(P, {
  commit, args: `deno run -A backtest/features/run.ts ${Deno.args.join(' ')}`, universe: a.label ?? U.note,
  fromMs, toMs, generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
});
const tag = `features-${dyn ? 'dyn-' : a.label ? a.label.replace(/\W+/g, '-').toLowerCase() + '-' : ''}${new Date(fromMs).toISOString().slice(0, 10)}_${new Date(toMs).toISOString().slice(0, 10)}`;
await Deno.mkdir(outDir, { recursive: true });
await Deno.writeTextFile(`${outDir}/${tag}.md`, r.md);
console.log(r.md);
log(`\nRelatório: ${outDir}/${tag}.md (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
