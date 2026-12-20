// backtest/lab/run.ts — corre uma estratégia do laboratório e escreve o relatório.
//
//   deno run -A backtest/lab/run.ts --strategy legacy-balanced --from 2025-12-01 --to 2026-05-31
//   opções: --symbols BTCUSDT,ETHUSDT  --capital 1000 --risk 0.75 --maxpos 5 --lev 10 --cost 0.17
//           --entry next|close (por omissão next: abertura da vela seguinte)
//           --holdout (permite usar o período trancado; só para o veredicto final de uma hipótese fixada)
import { parseArgs } from 'jsr:@std/cli@1/parse-args';
import { loadSeriesBinance } from '../binance.ts';
import { CORE } from '../universe.ts';
import type { Series } from '../engine.ts';
import { baseline, HOLDOUT_FROM, runStrategy } from './core.ts';
import { labReport } from './report.ts';
import { STRATEGIES } from './strategies/index.ts';

const a = parseArgs(Deno.args, { string: ['strategy', 'symbols', 'from', 'to', 'capital', 'risk', 'maxpos', 'lev', 'cost', 'out', 'entry'], boolean: ['holdout'] });
const DAY = 86_400_000;
const mk = STRATEGIES[a.strategy ?? ''];
if (!mk) { console.error(`--strategy obrigatório: ${Object.keys(STRATEGIES).join(', ')}`); Deno.exit(1); }
const st = mk();
const toMs = a.to ? Date.parse(a.to + 'T23:59:59.999Z') : HOLDOUT_FROM - 1;
const fromMs = a.from ? Date.parse(a.from + 'T00:00:00Z') : toMs - 365 * DAY + 1;
if (toMs >= HOLDOUT_FROM && !a.holdout) {
  console.error(`O período pedido entra no PERÍODO TRANCADO (desde ${new Date(HOLDOUT_FROM).toISOString().slice(0, 10)}). ` +
    'Usa --to anterior a essa data, ou --holdout para o veredicto final de uma hipótese já fixada.');
  Deno.exit(1);
}
const symbols = a.symbols ? a.symbols.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) : CORE;
const costRT = a.cost ? +a.cost : 0.17;
const entry: 'close' | 'next' = a.entry === 'close' ? 'close' : 'next';
const acctOpts = { capital: +(a.capital ?? 1000), riskPct: +(a.risk ?? 0.75), maxPos: +(a.maxpos ?? 5), maxLev: +(a.lev ?? 10) };
const here = new URL('..', import.meta.url).pathname;
const outDir = a.out ?? `${here}out`, cacheDir = `${here}.cache`;
const warm = Math.max(40 * DAY, st.lookback * ({ '15m': 0.25, '1h': 1, '4h': 4, '1d': 24 }[st.tf]) * 3_600_000 + 2 * DAY);
const log = (m: string) => console.error(m);

const series: Series[] = [];
for (const s of symbols) {
  try {
    series.push(await loadSeriesBinance(s, fromMs - warm, toMs, cacheDir, log,
      { k15: st.tf === '15m' || st.needs.includes('k15'), metrics: st.needs.includes('oi') || st.needs.includes('lsr') }));
  } catch (e) { log(`${s}: falhou (${(e as Error).message}) — fica de fora`); }
}
if (!series.length) { log('Sem dados.'); Deno.exit(1); }
log(`A correr ${st.id}…`);
const by = new Map(series.map((s) => [s.symbol, s]));
const sim = { costRT, entry }, meta = { skipped: 0 };
const trades = series.flatMap((s) => runStrategy(st, s, fromMs, toMs, sim, meta)).sort((x, y) => x.entryT - y.entryT);
const base = baseline(trades, by, st.tf, sim);
const git = async (...args: string[]) => {
  try { const o = await new Deno.Command('git', { args, stdout: 'piped', stderr: 'null' }).output(); return new TextDecoder().decode(o.stdout).trim(); } catch (_e) { return ''; }
};
const commit = (await git('rev-parse', '--short', 'HEAD')) || 'desconhecido';
const dirty = (await git('status', '--porcelain', '--', 'backtest', 'supabase/functions/_shared')) ? ' + alterações locais' : '';
const md = labReport({
  strategy: st, fromMs, toMs, symbols: series.map((s) => s.symbol), source: 'Binance (arquivo público)', costRT, holdout: toMs >= HOLDOUT_FROM, trades, base, acctOpts,
  meta: { commit: commit + dirty, args: `deno run -A backtest/lab/run.ts ${Deno.args.join(' ')}`, entry, generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', skipped: meta.skipped },
});
const tag = `${st.id}-${new Date(fromMs).toISOString().slice(0, 10)}_${new Date(toMs).toISOString().slice(0, 10)}`;
await Deno.mkdir(outDir, { recursive: true });
await Deno.writeTextFile(`${outDir}/lab-${tag}.md`, md);
await Deno.writeTextFile(`${outDir}/lab-${tag}.csv`, 'entrada,saida,moeda,lado,setup,motivo,stop_pct,bruto_r,custos_r,funding_r,liquido_r\n' +
  trades.map((t) => [new Date(t.entryT).toISOString(), new Date(t.exitT).toISOString(), t.symbol, t.dir > 0 ? 'long' : 'short', t.setup, t.reason,
    t.stopPct.toFixed(3), t.grossR.toFixed(4), t.costR.toFixed(4), t.fundR.toFixed(4), t.r.toFixed(4)].join(',')).join('\n'));
console.log(md);
log(`\nRelatório: ${outDir}/lab-${tag}.md`);
