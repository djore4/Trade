// backtest/audit/concentracao-fora.ts — corte dos 10% fora da descoberta (docs/preregisto-concentracao-fora-amostra.md).
//   deno run -A backtest/audit/concentracao-fora.ts --part spot|trancado-K   (K = 0..2, 20 sementes cada)
//   deno run -A --v8-flags=--max-old-space-size=6000 backtest/audit/autopsia.ts --part P   (partes independentes, podem correr em paralelo)
//     P = dados | autopsia | fases | spot | trancado | rnd-fases-k | rnd-spot-k | rnd-trancado-k (k = 0..3, 25 sementes cada) · no fim: --part juntar
import { HOLDOUT_FROM } from '../lab/core.ts';
import { loadUniverseSeries } from '../universe/load.ts';
import { getCached } from '../universe/binance.ts';
import { netOf, portStats, runPortfolio, type Mark, type PortConfig } from '../portfolio/core.ts';
import type { Series1h } from '../../supabase/functions/_shared/features/registry.ts';
import { loadSpot } from './spotdata.ts';
const DAY = 86_400_000, H1 = 3_600_000;
const here = new URL('..', import.meta.url).pathname, cacheDir = `${here}.cache`;
const log = (s: string) => { if (!/velas 15m/.test(s)) console.error(s); };
const w = { stepH: 24, rebalEvery: 7, weighting: 'ivol', q: 0.2 } as const;
const XSM: PortConfig = { id: 'xsm-w', signal: 'xsmom', ...w };
const r2 = (x: number, d = 2) => +x.toFixed(d);
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const sdv = (a: number[]) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1)); };
const sharpe = (a: number[]) => { const s = sdv(a); return s > 0 ? mean(a) / s * Math.sqrt(365) : 0; };
const corr = (a: number[], b: number[]) => { const ma = mean(a), mb = mean(b); return mean(a.map((x, i) => (x - ma) * (b[i] - mb))) / (sdv(a) * sdv(b)); };
const out: Record<string, any> = {};
const part = Deno.args[Deno.args.indexOf('--part') + 1] ?? '', shard = /-(\d)$/.exec(part)?.[1], outDir = `${here}out`;
const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

interface Data { series: Series1h[]; btc: Series1h | null; member?: (s: string, t: number) => boolean; from: number; to: number; cost: number }
type Tr = { t: number; sym: string; v: number; d: number; f: number; w: number };
const beOf = (ms: Mark[]) => { const s = portStats(ms, 0, 0.15, 24, 1); return (s.annGross - s.annFund) / s.turnoverYr * 200; };
const run = (D: Data, cfg: PortConfig, off = 0, trace?: (x: Tr) => void) => runPortfolio(D.series, D.btc, D.from + off * DAY, D.to, cfg, D.member, trace);

// Sharpe antes e depois de retirar os 10% de moedas-semana de maior |contributo|; alvo = Sharpe a plantar (nulo = sem plantar)
function cut(D: Data, cfg: PortConfig, off: number, alvo: number | null) {
  const tr: Tr[] = [], ms = run(D, cfg, off, (x) => tr.push(x));
  if (alvo != null) {
    const r0 = ms.map((m) => netOf(m, D.cost)), drift = alvo * sdv(r0) / Math.sqrt(365) - mean(r0), gr = new Map<number, number>();
    for (const x of tr) gr.set(x.t, (gr.get(x.t) ?? 0) + Math.abs(x.v));
    const dd = drift * ms.length / ms.filter((m) => gr.has(m.t)).length;
    for (const x of tr) x.d += dd * Math.abs(x.v) / gr.get(x.t)!;
    for (const m of ms) if (gr.has(m.t)) m.gross += dd;
  }
  const net = new Map(ms.map((m) => [m.t, netOf(m, D.cost)])), base = sharpe([...net.values()]);
  const cw = new Map<string, { c: number; rows: Tr[] }>();
  for (const x of tr) { const k = `${x.sym}|${x.w}`, o = cw.get(k) ?? cw.set(k, { c: 0, rows: [] }).get(k)!; o.c += x.d - x.f; o.rows.push(x); }
  const top = [...cw.values()].sort((a, b) => Math.abs(b.c) - Math.abs(a.c)).slice(0, Math.round(cw.size * 0.1));
  for (const o of top) for (const x of o.rows) net.set(x.t, net.get(x.t)! - (x.d - x.f));
  return { base, corte: sharpe([...net.values()]), n: cw.size };
}
const med = (a: number[]) => a.slice().sort((x, y) => x - y)[a.length >> 1];

// ── dados de cada período ──
async function perp(from: number, to: number): Promise<Data> {
  const U = await loadUniverseSeries({ fromMs: from, toMs: to, dyn: true, oi: false, cacheDir, log, warmupDays: 40, tailDays: 30 });
  // a cauda nunca lê preços depois do fim do período
  const series = U.series.map((s) => ({ ...s, k60: s.k60.filter((b) => b.t <= to), funding: s.funding.filter((f) => f.t <= to) }));
  return { series, btc: series.find((s) => s.symbol === 'BTCUSDT') ?? null, member: U.member, from, to, cost: 0.17 };
}
const disc = () => perp(Date.UTC(2020, 6, 1), HOLDOUT_FROM - 1), tranc = () => perp(HOLDOUT_FROM, Date.UTC(2026, 10, 30, 23, 59, 59));
const spot = async (): Promise<Data> => { const from = Date.UTC(2018, 0, 1), to = Date.UTC(2020, 5, 30, 23, 59, 59); return { ...await loadSpot(from, to, log, 30), from, to, cost: 0.30 }; };
const LOAD: Record<string, () => Promise<Data>> = { fases: disc, spot, trancado: tranc };
const D = await LOAD[part.split('-')[0]](), k0 = +(shard ?? 0), X = [0, 1, 2, 3, 4, 5, 6].map((k) => cut(D, XSM, k, null)), cal: number[] = [];
for (let j = k0 * 20 + 1; j <= k0 * 20 + 20; j++) cal.push(med(X.map((x, k) => cut(D, { id: 'rnd', signal: 'random', ...w, seed: 9000 + j * 10 + k }, k, x.base).corte)));
await Deno.writeTextFile(`${outDir}/concentracao-fora.${part}.json`, JSON.stringify({ dias: X.map((x) => ({ base: r2(x.base), corte: r2(x.corte), n: x.n })), mediana: med(X.map((x) => x.corte)), cal })); log('feito');
