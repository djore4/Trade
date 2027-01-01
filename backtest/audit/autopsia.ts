// backtest/audit/autopsia.ts — autópsia do xsm-w e sete dias de rebalanceamento (docs/preregisto-autopsia-xsm.md).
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

function phases(D: Data) {
  const rows = [], nets: Map<number, number>[] = [];
  for (let k = 0; k < 7; k++) {
    const ms = run(D, XSM, k), s = portStats(ms, D.cost, 0.15, 24, 400);
    nets.push(new Map(ms.map((m) => [m.t, netOf(m, D.cost)])));
    rows.push({ dia: WD[new Date(D.from + k * DAY).getUTCDay()], sharpe: r2(s.sharpe), lo: r2(s.sharpeLo), hi: r2(s.sharpeHi), net: r2(s.annNet * 100, 1), be: r2(beOf(ms)), rot: r2(s.turnoverYr, 0), dd: r2(s.maxDD * 100, 0),
      anos: Object.fromEntries(s.byYear.map((y) => [y.y, r2(y.net * 100, 1)])) });
    log(`fase ${JSON.stringify(rows.at(-1))}`);
  }
  const ts = [...nets[6].keys()].filter((t) => nets.every((n) => n.has(t))).sort((a, b) => a - b);
  const A = nets.map((n) => ts.map((t) => n.get(t)!)), avg = ts.map((_t, i) => mean(A.map((a) => a[i])));
  const cs: number[] = []; for (let i = 0; i < 7; i++) for (let j = i + 1; j < 7; j++) cs.push(corr(A[i], A[j]));
  const W: number[][] = []; ts.forEach((_t, i) => { (W[Math.floor(i / 7)] ??= []).push(avg[i]); });
  let seed = 7; const R = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const bs = Array.from({ length: 2000 }, () => sharpe(Array.from({ length: W.length }, () => W[Math.floor(R() * W.length)]).flat())).sort((a, b) => a - b);
  const yr: Record<string, number> = {}; ts.forEach((t, i) => { const y = new Date(t).getUTCFullYear(); yr[y] = (yr[y] ?? 0) + avg[i] * 100; });
  return { rows, min: Math.min(...rows.map((r) => r.sharpe)), max: Math.max(...rows.map((r) => r.sharpe)), media: r2(mean(rows.map((r) => r.sharpe))), beMin: Math.min(...rows.map((r) => r.be)), corrMedia: r2(mean(cs)),
    dividida: { sharpe: r2(sharpe(avg)), lo: r2(bs[50]), hi: r2(bs[1949]), net: r2(mean(avg) * 36500, 1), vol: r2(sdv(avg) * Math.sqrt(365) * 100, 1), anos: Object.fromEntries(Object.entries(yr).map(([k, v]) => [k, r2(v, 1)])), exato: sharpe(avg) } };
}
// carteiras aleatórias divididas pelos mesmos sete dias (25 sementes por parte)
function randoms(D: Data, k0: number) {
  const t0 = D.from + 7 * DAY, xs: number[] = [];
  for (let s = k0 * 25 + 1; s <= k0 * 25 + 25; s++) {
    const acc = new Map<number, number>();
    for (let k = 0; k < 7; k++) for (const m of run(D, { id: 'rnd', signal: 'random', ...w, seed: s * 10 + k }, k)) acc.set(m.t, (acc.get(m.t) ?? 0) + netOf(m, D.cost) / 7);
    xs.push(sharpe([...acc].filter(([t]) => t >= t0).map((x) => x[1])));
  }
  return xs;
}

function autopsy(D: Data) {
  const tr: Tr[] = []; const ms = run(D, XSM, 0, (x) => tr.push(x));
  const net = new Map(ms.map((m) => [m.t, netOf(m, D.cost)]));
  const SH = (adj: Map<number, number> = new Map()) => { const a = ms.map((m) => net.get(m.t)! + (adj.get(m.t) ?? 0)); return { sharpe: r2(sharpe(a)), net: r2(mean(a) * 36500, 1) }; };
  const add = (m: Map<number, number>, t: number, x: number) => m.set(t, (m.get(t) ?? 0) + x);
  const lastVol = new Map(D.series.map((s) => { let k = s.k60.length - 1; while (k >= 0 && !(s.k60[k].v > 0)) k--; return [s.symbol, k >= 0 ? s.k60[k].t + H1 : 0]; }));
  const cw = new Map<string, { sym: string; w: number; c: number; rows: Tr[] }>();
  for (const x of tr) { const k = `${x.sym}|${x.w}`; const o = cw.get(k) ?? cw.set(k, { sym: x.sym, w: x.w, c: 0, rows: [] }).get(k)!; o.c += x.d - x.f; o.rows.push(x); }
  const all = [...cw.values()], minus = (sel: typeof all) => { const m = new Map<number, number>(); for (const c of sel) for (const x of c.rows) add(m, x.t, -(x.d - x.f)); return SH(m); };
  const gone = all.filter((c) => c.rows.some((x) => lastVol.get(c.sym)! < x.t));
  const noF = new Map<number, number>(); for (const m of ms) noF.set(m.t, m.fund);
  const zero = (adv: boolean) => { const m = new Map<number, number>(); for (const c of gone) { const x = c.rows.find((z) => lastVol.get(c.sym)! < z.t)!; const v1 = x.v + x.d; if (!adv || v1 > 0) add(m, x.t, -v1); } return SH(m); };
  const byAbs = all.slice().sort((a, b) => Math.abs(b.c) - Math.abs(a.c)), n10 = Math.round(all.length * 0.1);
  const coin = new Map<string, number>(); for (const c of all) coin.set(c.sym, (coin.get(c.sym) ?? 0) + c.c);
  const coins = [...coin].sort((a, b) => b[1] - a[1]); const tot = all.reduce((s, c) => s + c.c, 0);
  const wk = new Map<number, number>(); for (const c of all) wk.set(c.w, (wk.get(c.w) ?? 0) + c.c);
  const weeks = [...wk].sort((a, b) => b[1] - a[1]);
  const topC = (n: number) => { const S = new Set(coins.slice(0, n).map((c) => c[0])); return minus(all.filter((c) => S.has(c.sym))); };
  const topW = (n: number) => { const S = new Set(weeks.slice(0, n).map((c) => c[0])); return minus(all.filter((c) => S.has(c.w))); };
  const worstW = (n: number) => { const S = new Set(weeks.slice(-n).map((c) => c[0])); return minus(all.filter((c) => S.has(c.w))); };
  const leg = (sg: number) => { const xs = tr.filter((x) => Math.sign(x.v) === sg); return { preco: r2(xs.reduce((s, x) => s + x.d, 0) / ms.length * 36500, 1), funding: r2(-xs.reduce((s, x) => s + x.f, 0) / ms.length * 36500, 1) }; };
  const top = byAbs.slice(0, n10);
  return { base: SH(), moedasSemana: all.length, semanas: weeks.length, '1_sem_funding': SH(noF), '2_sem_saidas': minus(gone), nSaidas: gone.length,
    saidas: gone.map((c) => ({ sym: c.sym, lado: c.rows[0].v > 0 ? 'long' : 'short', peso: r2(c.rows[0].v * 100, 1), c: r2(c.c * 100, 2), data: new Date(c.rows[0].t).toISOString().slice(0, 10) })),
    '3_sem_top10pct': minus(top), top10: { n: n10, ganhos: top.filter((c) => c.c > 0).length, soma: r2(top.reduce((s, c) => s + c.c, 0) / tot * 100, 0) },
    '4_zero_literal': zero(false), '4_zero_adversa': zero(true), pernas: { long: leg(1), short: leg(-1) },
    nMoedas: coins.length, melhores: coins.slice(0, 10).map(([s, c]) => [s, r2(c * 100, 1)]), piores: coins.slice(-5).map(([s, c]) => [s, r2(c * 100, 1)]), total: r2(tot * 100, 1),
    semMelhoresMoedas: { 1: topC(1), 3: topC(3), 5: topC(5), 10: topC(10) }, semMelhoresSemanas: { 5: topW(5), 10: topW(10), 15: topW(15) }, semPioresSemanas10: worstW(10), ms };
}

async function regime(ms: Mark[], cost: number) {
  await Deno.mkdir(`${cacheDir}/spot1d`, { recursive: true });
  const px: { t: number; c: number }[] = [];
  for (const d = new Date(Date.UTC(2018, 0, 1)); d.getTime() < HOLDOUT_FROM; d.setUTCMonth(d.getUTCMonth() + 1, 1)) {
    const m = d.toISOString().slice(0, 7), csv = await getCached(`https://data.binance.vision/data/spot/monthly/klines/BTCUSDT/1d/BTCUSDT-1d-${m}.zip`, `${cacheDir}/spot1d/BTCUSDT-${m}.zip`);
    for (const l of (csv ?? '').trim().split('\n')) { if (!/^\d/.test(l)) continue; const r = l.split(','); let t = +r[0]; if (t > 1e14) t = Math.floor(t / 1000); px.push({ t, c: +r[4] }); }
  }
  let e50 = px[0].c, e200 = px[0].c; const st = new Map<number, string>();
  for (const p of px) { e50 += (p.c - e50) * 2 / 51; e200 += (p.c - e200) * 2 / 201; st.set(p.t, p.c > e200 && e50 > e200 ? 'alta' : p.c < e200 ? 'baixa' : 'neutro'); }
  const g: Record<string, Mark[]> = {};
  for (const m of ms) { const s = st.get(m.t - 2 * DAY); if (s) (g[s] ??= []).push(m); }      // retorno de t−1 a t: estado do fecho conhecido em t−1
  const reg = Object.fromEntries(Object.entries(g).map(([k, v]) => { const a = v.map((m) => netOf(m, cost)); return [k, { dias: v.length, net: r2(mean(a) * 36500, 1), sharpe: r2(sharpe(a)), ep: r2(Math.sqrt(365 / v.length)), long: r2(mean(v.map((m) => m.longRet)) * 36500, 1), short: r2(mean(v.map((m) => m.shortRet)) * 36500, 1) }]; }));
  const r = ms.map((m) => netOf(m, cost)), vt: number[] = [], b: number[] = [];
  let prev = 0; for (let i = 60; i < r.length; i++) { const lev = Math.min(2, 0.15 / (sdv(r.slice(i - 60, i)) * Math.sqrt(365))); vt.push(lev * r[i] - Math.abs(lev - prev) * cost / 200); prev = lev; b.push(r[i]); }
  return { regimes: reg, volAlvo15: { sharpe: r2(sharpe(vt)), semAlvoMesmosDias: r2(sharpe(b)) } };
}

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
const file = (p: string) => `${outDir}/autopsia-xsm.${p}.json`, rd = async (p: string) => JSON.parse(await Deno.readTextFile(file(p)));
await Deno.mkdir(outDir, { recursive: true });
if (part === 'juntar') {
  out.autopsia = await rd('autopsia');
  for (const p of ['fases', 'spot', 'trancado']) {
    const F = await rd(p), rnd = (await Promise.all([0, 1, 2, 3].map((k) => rd(`rnd-${p}-${k}`)))).flat().sort((a: number, b: number) => a - b);
    Object.assign(F.dividida, { percentil: rnd.filter((x: number) => x < F.dividida.exato).length, rndN: rnd.length, rndMediana: r2(rnd[50]), rndMax: r2(rnd.at(-1)) }); out[p] = F;
  }
  const A = out.autopsia;
  out.veredicto = {
    autopsia: Math.min(A['2_sem_saidas'].sharpe, A['4_zero_literal'].sharpe, A['4_zero_adversa'].sharpe) < 0.40 || A['3_sem_top10pct'].sharpe < 0.30 ? 'REJEITA' : 'não rejeita',
    fases: out.fases.min < 0.40 || out.fases.beMin < 0.40 || out.spot.min < 0 ? 'REJEITA' : 'não rejeita',
  };
  await Deno.writeTextFile(`${outDir}/autopsia-xsm.json`, JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out.veredicto));
} else if (part === 'dados') { await disc(); await tranc(); }
else {
  let res: unknown;
  if (part === 'autopsia') {
    const D = await disc(), { ms, ...A } = autopsy(D);
    res = { ...A, ...await regime(ms, 0.17), horizontes: Object.fromEntries([1, 3, 7, 14, 28].map((n) => [n, r2(portStats(run(D, { ...XSM, rebalEvery: n }), 0.17, 0.15, 24, 1).sharpe)])) };
  } else if (shard) res = randoms(await LOAD[part.split('-')[1]](), +shard);
  else res = phases(await LOAD[part]());
  await Deno.writeTextFile(file(part), JSON.stringify(res, null, 1)); log(`${part}: feito`);
}
