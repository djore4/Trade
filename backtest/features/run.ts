// backtest/features/run.ts — scan de features sobre o histórico (Binance, arquivo público).
//
//   deno run -A backtest/features/run.ts --from 2023-01-01 --to 2026-05-31
//   opções: --universe core|dyn  core = lista fixa de 20 (a de hoje: referência, com enviesamento de sobrevivência);
//                                 dyn = universo point-in-time da Binance (regra RULE_V1: top 50 por volume, revisto à semana)
//           --symbols BTCUSDT,ETHUSDT (lista manual)
//           --no-oi (não descarrega open interest: poupa ~1 ficheiro por moeda e dia)
//           --holdout (permite entrar no período trancado)
import { parseArgs } from 'jsr:@std/cli@1/parse-args';
import { loadSeriesBinance } from '../binance.ts';
import { CORE } from '../universe.ts';
import { HOLDOUT_FROM } from '../lab/core.ts';
import type { Series1h } from '../../supabase/functions/_shared/features/registry.ts';
import { buildPanel } from './scan.ts';
import { buildUniverse, loadDailyUniverse, memberFn, RULE_V1, type Membership } from '../universe/binance.ts';
import { scanReport } from './report.ts';

const a = parseArgs(Deno.args, { string: ['from', 'to', 'symbols', 'out', 'label', 'universe'], boolean: ['holdout', 'oi'], negatable: ['oi'], default: { oi: true } });
const DAY = 86_400_000;
const toMs = a.to ? Date.parse(a.to + 'T23:59:59.999Z') : HOLDOUT_FROM - 1;
const fromMs = a.from ? Date.parse(a.from + 'T00:00:00Z') : Date.UTC(2023, 0, 1);
if (toMs >= HOLDOUT_FROM && !a.holdout) { console.error('O período entra no PERÍODO TRANCADO. Usa --to anterior a 2026-06-01 ou --holdout.'); Deno.exit(1); }
const here = new URL('..', import.meta.url).pathname, cacheDir = `${here}.cache`, outDir = a.out ?? `${here}out`;
const log = (s: string) => console.error(s);
const dyn = a.universe === 'dyn';

// Que moedas e em que intervalo: lista fixa (período inteiro) ou universo point-in-time (só onde foram membros).
let ranges: { symbol: string; from: number; to: number }[];
let member: ((s: string, t: number) => boolean) | undefined, mem: Membership[] = [], uniNote = '';
if (dyn) {
  const daily = await loadDailyUniverse(fromMs - 70 * DAY, toMs, cacheDir, log);
  const u = buildUniverse(daily, fromMs - 7 * DAY, toMs);
  mem = u.mem; member = memberFn(mem);
  const by = new Map<string, { symbol: string; from: number; to: number }>();
  for (const m of mem) { const r = by.get(m.symbol); if (r) { r.from = Math.min(r.from, m.from); r.to = Math.max(r.to, m.to); } else by.set(m.symbol, { symbol: m.symbol, from: m.from, to: m.to }); }
  if (!by.has('BTCUSDT')) by.set('BTCUSDT', { symbol: 'BTCUSDT', from: fromMs, to: toMs });
  ranges = [...by.values()];
  const sizes = u.rebal.map((r) => r.members.length);
  uniNote = `universo point-in-time Binance (${RULE_V1.id}: top ${RULE_V1.topN}, mediana 30 d ≥ ${RULE_V1.floorUsd / 1e6} M$, idade ≥ ${RULE_V1.minAgeDays} d, revisto à segunda-feira) · ` +
    `${ranges.length} moedas diferentes ao longo do período · ${Math.min(...sizes)}–${Math.max(...sizes)} membros por semana`;
  log(uniNote);
} else {
  const symbols = a.symbols ? a.symbols.split(',').map((s) => s.trim().toUpperCase()) : CORE;
  ranges = symbols.map((s) => ({ symbol: s, from: fromMs, to: toMs }));
}

const series: Series1h[] = [];
for (const r of ranges) {
  try {
    const x = await loadSeriesBinance(r.symbol, Math.max(fromMs, r.from) - 35 * DAY, Math.min(toMs, r.to) + 2 * DAY, cacheDir, log, { k15: false, metrics: a.oi });
    if (x.k60.length) series.push({ symbol: r.symbol, k60: x.k60, funding: x.funding, oi: x.oi });
  } catch (e) { log(`${r.symbol}: falhou (${(e as Error).message})`); }
}
const btc = series.find((s) => s.symbol === 'BTCUSDT') ?? null;
const t0 = performance.now();
const P = buildPanel(series, btc, fromMs, toMs, member);
log(`painel: ${P.t.length} linhas em ${((performance.now() - t0) / 1000).toFixed(1)} s`);
const git = async (...args: string[]) => { try { const o = await new Deno.Command('git', { args, stdout: 'piped', stderr: 'null' }).output(); return new TextDecoder().decode(o.stdout).trim(); } catch (_e) { return ''; } };
const commit = ((await git('rev-parse', '--short', 'HEAD')) || '?') + ((await git('status', '--porcelain', '--', 'backtest', 'supabase/functions/_shared')) ? ' + alterações locais' : '');
const r = scanReport(P, {
  commit, args: `deno run -A backtest/features/run.ts ${Deno.args.join(' ')}`, universe: a.label ?? (dyn ? uniNote : `lista core (${series.length} moedas, a de hoje — referência)`),
  fromMs, toMs, generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
});
const tag = `features-${dyn ? 'dyn-' : a.label ? a.label.replace(/\W+/g, '-').toLowerCase() + '-' : ''}${new Date(fromMs).toISOString().slice(0, 10)}_${new Date(toMs).toISOString().slice(0, 10)}`;
await Deno.mkdir(outDir, { recursive: true });
await Deno.writeTextFile(`${outDir}/${tag}.md`, r.md);
console.log(r.md);
log(`\nRelatório: ${outDir}/${tag}.md (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
