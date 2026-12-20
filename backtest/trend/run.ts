// backtest/trend/run.ts — tendência a 3–7 dias + regime de mercado (docs/preregisto-tendencia-regime.md).
//
//   deno run -A --v8-flags=--max-old-space-size=12000 backtest/trend/run.ts
//   (descoberta 2020-07-01 → 2026-05-31, universo dinâmico; --only <id> --holdout para o veredicto final de UMA configuração)
import { parseArgs } from 'jsr:@std/cli@1/parse-args';
import { HOLDOUT_FROM } from '../lab/core.ts';
import { COST_SCENARIOS } from '../lab/stats.ts';
import { gitStamp, loadUniverseSeries } from '../universe/load.ts';
import { buildUniverse, getCached, loadDailyUniverse } from '../universe/binance.ts';
import { netOf, portStats, runPortfolio, type Mark } from '../portfolio/core.ts';
import { beCostRT } from '../portfolio/report.ts';
import { H1 } from '../../supabase/functions/_shared/features/registry.ts';
import { logRet } from '../../supabase/functions/_shared/features/math.ts';
import { loadMacro, MACRO_SERIES } from '../regime/macro.ts';
import { classify, episodes, REGIME_VARS, regimeValues, welchT, type DayClose, type Regime, type RegimeId, type RegimeInputs } from '../regime/regime.ts';
import { GRID, MAIN_ID, REF_ID, trendGates, trendReport, verdict, type RegimeRow, type TodayRow } from './report.ts';

const DAY = 86_400_000;
const a = parseArgs(Deno.args, { string: ['from', 'to', 'universe', 'only', 'out'], boolean: ['holdout'] });
const fromMs = a.from ? Date.parse(a.from + 'T00:00:00Z') : Date.UTC(2020, 6, 1);
const toMs = a.to ? Date.parse(a.to + 'T23:59:59.999Z') : HOLDOUT_FROM - 1;
if (toMs >= HOLDOUT_FROM && !a.holdout) { console.error('O período entra no PERÍODO TRANCADO. Usa --to anterior a 2026-06-01 ou --holdout.'); Deno.exit(1); }
if (a.holdout && !a.only) { console.error('No período trancado corre-se UMA configuração: indica --only.'); Deno.exit(1); }
const here = new URL('..', import.meta.url).pathname, cacheDir = `${here}.cache`, outDir = a.out ?? `${here}out`;
const log = (s: string) => console.error(s);
const dyn = a.universe !== 'core';
const t0 = performance.now(), el = () => `${((performance.now() - t0) / 1000).toFixed(0)} s`;

// ── dados ────────────────────────────────────────────────────────────────
const macro = await loadMacro(cacheDir, log, 24 * 365);
const btcDaily = await loadBtcDaily(fromMs - 240 * DAY, Date.now());
log(`BTC diário (spot): ${btcDaily.length} dias · ${el()}`);
const U = await loadUniverseSeries({ fromMs, toMs, dyn, oi: false, cacheDir, log, warmupDays: 40 });
log(`${U.series.length} séries carregadas · ${el()}`);

// ── estratégias ──────────────────────────────────────────────────────────
const grid = a.only ? GRID.filter((g) => g.id === a.only || g.id === REF_ID) : GRID;
const results = [], marks = new Map<string, Mark[]>();
for (const cfg of grid) {
  const ms = runPortfolio(U.series, U.btc, fromMs, toMs, cfg, U.member);
  marks.set(cfg.id, ms);
  const byCost = Object.fromEntries(COST_SCENARIOS.map((c) => [c.id, portStats(ms, c.costRT, 0.15, cfg.stepH)]));
  results.push({ cfg, byCost, legs: { long: ms.reduce((s, m) => s + m.longRet, 0), short: ms.reduce((s, m) => s + m.shortRet, 0), years: byCost.base.years } });
  log(`${cfg.id}: Sharpe líquido (base) ${byCost.base.sharpe.toFixed(2)} [${byCost.base.sharpeLo.toFixed(2)}; ${byCost.base.sharpeHi.toFixed(2)}] · ${el()}`);
}

// ── regime diário ────────────────────────────────────────────────────────
const idx = new Map(U.series.map((s) => [s.symbol, new Map(s.k60.map((b, k) => [b.t, k]))]));
const member = U.member ?? (() => true);
const inp: RegimeInputs = { macro, btcDaily };
const altsVsBtcAt = (t: number): number | null => {
  const bi = idx.get('BTCUSDT')?.get(t - H1); if (bi == null || !U.btc) return null;
  const b = logRet(U.btc.k60, bi, 672); if (b == null) return null;
  const xs: number[] = [];
  for (const s of U.series) {
    if (s.symbol === 'BTCUSDT' || !member(s.symbol, t)) continue;
    const i = idx.get(s.symbol)!.get(t - H1); if (i == null) continue;
    const r = logRet(s.k60, i, 672); if (r != null) xs.push(r);
  }
  if (xs.length < 8) return null;
  xs.sort((p, q) => p - q);
  return xs[Math.floor(xs.length / 2)] - b;
};
const days: number[] = [], regs: Regime[] = [];
for (let t = Math.ceil(fromMs / DAY) * DAY; t <= toMs; t += DAY) { days.push(t); regs.push(classify(regimeValues(inp, t, altsVsBtcAt(t)))); }
const regOf = new Map(days.map((t, k) => [t, regs[k]]));

// retornos nos 7 dias seguintes, às segundas (sem sobreposição)
const px = (sym: string, t: number) => { const s = U.series.find((x) => x.symbol === sym)!; const k = idx.get(sym)!.get(t); return k == null ? null : s.k60[k].o; };
const weeks: { t: number; btc: number; alt: number }[] = [];
for (const t of days) {
  if (new Date(t).getUTCDay() !== 1 || t + 7 * DAY > toMs) continue;
  const b0 = px('BTCUSDT', t), b1 = px('BTCUSDT', t + 7 * DAY); if (b0 == null || b1 == null) continue;
  const al: number[] = [];
  for (const s of U.series) {
    if (s.symbol === 'BTCUSDT' || !member(s.symbol, t)) continue;
    const p0 = px(s.symbol, t), p1 = px(s.symbol, t + 7 * DAY) ?? lastClose(s.symbol, t + 7 * DAY);
    if (p0 != null && p1 != null) al.push(p1 / p0 - 1);
  }
  if (al.length >= 8) weeks.push({ t, btc: (b1 / b0 - 1) * 100, alt: al.reduce((x, y) => x + y, 0) / al.length * 100 });
}
function lastClose(sym: string, t: number) {
  const s = U.series.find((x) => x.symbol === sym)!; let k = s.k60.length - 1; while (k >= 0 && s.k60[k].t + H1 > t) k--; return k >= 0 ? s.k60[k].c : null;
}

const within = (ms: Mark[] | undefined, id: RegimeId, st: string) => {
  if (!ms) return null;
  const r = ms.filter((m) => regOf.get(m.t - DAY)?.[id] === st).map((m) => netOf(m, 0.17));
  if (r.length < 20) return null;
  const mu = r.reduce((x, y) => x + y, 0) / r.length, sd = Math.sqrt(r.reduce((x, y) => x + (y - mu) ** 2, 0) / (r.length - 1));
  return { ann: mu * 365, sharpe: sd > 0 ? mu / sd * Math.sqrt(365) : 0, n: r.length };
};
const regRows: RegimeRow[] = [];
for (const v of REGIME_VARS) {
  const series = regs.map((r) => r[v.id]);
  for (const st of v.states) {
    const inW = weeks.filter((w) => regOf.get(w.t)?.[v.id] === st), outW = weeks.filter((w) => { const s = regOf.get(w.t)?.[v.id]; return s != null && s !== st; });
    const m = (xs: number[]) => xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : NaN;
    regRows.push({
      id: v.id, label: v.label, state: st, days: series.filter((s) => s === st).length, episodes: episodes(series, st),
      nW: inW.length, btcW: m(inW.map((w) => w.btc)), btcT: welchT(inW.map((w) => w.btc), outW.map((w) => w.btc)),
      altW: m(inW.map((w) => w.alt)), altT: welchT(inW.map((w) => w.alt), outW.map((w) => w.alt)),
      main: within(marks.get(MAIN_ID), v.id, st), hold: within(marks.get(REF_ID), v.id, st),
    });
  }
}
log(`regime: ${days.length} dias, ${weeks.length} semanas · ${el()}`);

// ── hoje (só o estado; nenhum retorno do período trancado) ───────────────
const today = await todayRows();

// ── relatório ────────────────────────────────────────────────────────────
const commit = await gitStamp();
const macroNote = Object.entries(MACRO_SERIES).map(([id, m]) => `${id} (${m.desc}, atraso ${m.lag} d)`).join(' · ') + ' — Fed H.4.1 e H.10, Tesouro dos EUA, CBOE · Fear & Greed (alternative.me, atraso 1 d) · BTC spot diário (Binance)';
const meta = { commit, args: `deno run -A backtest/trend/run.ts ${Deno.args.join(' ')}`, universe: U.note, fromMs, toMs,
  generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', holdout: !!a.holdout, macroNote };
const md = trendReport(results, regRows, today, meta);
const tag = `tendencia-${dyn ? 'dyn' : 'core'}-${a.holdout ? 'TRANCADO-' : ''}${new Date(fromMs).toISOString().slice(0, 10)}_${new Date(toMs).toISOString().slice(0, 10)}`;
await Deno.mkdir(outDir, { recursive: true });
await Deno.writeTextFile(`${outDir}/${tag}.md`, md);
const ref = results.find((r) => r.cfg.id === REF_ID)?.byCost.base ?? null;
const main = results.find((r) => r.cfg.id === (a.only ?? MAIN_ID)) ?? results[0];
const best = results.filter((r) => !['hold-w', 'btc-hold', 'random-ts-w'].includes(r.cfg.id)).reduce((x, y) => y.byCost.base.sharpe > x.byCost.base.sharpe ? y : x);
const pick = (s: ReturnType<typeof portStats>) => ({
  ann_net: +s.annNet.toFixed(4), ann_gross: +s.annGross.toFixed(4), ann_cost: +s.annCost.toFixed(4), ann_fund: +s.annFund.toFixed(4),
  sharpe: +s.sharpe.toFixed(2), sharpe_lo: +s.sharpeLo.toFixed(2), sharpe_hi: +s.sharpeHi.toFixed(2), ann_vol: +s.annVol.toFixed(3),
  max_dd15: +s.maxDD.toFixed(3), be_cost: Number.isFinite(beCostRT(s)) ? +beCostRT(s).toFixed(3) : null, beta: +s.beta.toFixed(2), turnover_yr: +s.turnoverYr.toFixed(0), pos_q: +s.posQ.toFixed(2),
});
await Deno.writeTextFile(`${outDir}/${tag}.json`, JSON.stringify({
  main: main.cfg.id, best: best.cfg.id, period: [fromMs, toMs], commit,
  configs: Object.fromEntries(results.map((r) => [r.cfg.id, { base: pick(r.byCost.base), conservador: { ann_net: +r.byCost.conservador.annNet.toFixed(4), sharpe: +r.byCost.conservador.sharpe.toFixed(2) } }])),
  series: Object.fromEntries([main, best].map((r) => [r.cfg.id, {
    by_year: r.byCost.base.byYear.map((y) => [y.y, +y.net.toFixed(4)]),
    gates: trendGates(r.byCost.base, r.byCost.conservador, ref).map((g) => ({ id: g.id, text: g.text, value: g.value, pass: g.pass })),
    verdict: verdict(trendGates(r.byCost.base, r.byCost.conservador, ref), r.byCost.base),
    curve: r.byCost.base.curve.filter((_c, k, all) => k % 2 === 0 || k === all.length - 1).map((c) => [new Date(c.t).toISOString().slice(2, 10), +c.eq.toFixed(3)]),
  }])),
  regime: regRows.map((r) => ({ id: r.id, state: r.state, days: r.days, ep: r.episodes, nw: r.nW, btc_w: +r.btcW.toFixed(2), btc_t: r.btcT == null ? null : +r.btcT.toFixed(1),
    alt_w: +r.altW.toFixed(2), alt_t: r.altT == null ? null : +r.altT.toFixed(1), main_sh: r.main ? +r.main.sharpe.toFixed(2) : null, hold_sh: r.hold ? +r.hold.sharpe.toFixed(2) : null })),
  today,
}, null, 1));
console.log(md);
log(`\nRelatório: ${outDir}/${tag}.md (${el()})`);

// ── auxiliares ───────────────────────────────────────────────────────────
async function loadBtcDaily(from: number, to: number): Promise<DayClose[]> {
  await Deno.mkdir(`${cacheDir}/spot1d`, { recursive: true });
  const out: DayClose[] = [], now = new Date(to);
  const curMonth = now.toISOString().slice(0, 7);
  const parse = (csv: string | null) => {
    for (const l of (csv ?? '').trim().split('\n')) { if (!/^\d/.test(l)) continue; const r = l.split(','); let t = +r[0]; if (t > 1e14) t = Math.floor(t / 1000); out.push({ t, c: +r[4] }); }
  };
  for (const d = new Date(from); d.toISOString().slice(0, 7) < curMonth; d.setUTCMonth(d.getUTCMonth() + 1, 1)) {
    const m = d.toISOString().slice(0, 7);
    parse(await getCached(`https://data.binance.vision/data/spot/monthly/klines/BTCUSDT/1d/BTCUSDT-1d-${m}.zip`, `${cacheDir}/spot1d/BTCUSDT-${m}.zip`));
  }
  for (let t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1); t < Math.floor(to / DAY) * DAY - DAY; t += DAY) {
    const dd = new Date(t).toISOString().slice(0, 10);
    parse(await getCached(`https://data.binance.vision/data/spot/daily/klines/BTCUSDT/1d/BTCUSDT-1d-${dd}.zip`, `${cacheDir}/spot1d/BTCUSDT-${dd}.zip`));
  }
  const seen = new Set<number>();
  return out.filter((x) => !seen.has(x.t) && seen.add(x.t)).sort((p, q) => p.t - q.t);
}

async function todayRows(): Promise<TodayRow[]> {
  const now = Math.floor(Date.now() / DAY) * DAY;
  // altcoins vs BTC hoje: membros da última revisão do universo (fechos diários de futuros, meses completos + dias do mês corrente)
  let alts: number | null = null, altNote = '';
  try {
    const daily = await loadDailyUniverse(now - 100 * DAY, now - 31 * DAY, cacheDir, () => {});
    const u = buildUniverse(daily, now - 40 * DAY, now - 31 * DAY);
    const mem = u.rebal.at(-1)!.members.map((m) => m.symbol);
    const closes = new Map<string, DayClose[]>();
    await Deno.mkdir(`${cacheDir}/bn1d-daily`, { recursive: true });
    for (const s of mem) {
      const rows = (daily[s] ?? []).map((r) => ({ t: r.t, c: r.c }));
      const m0 = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() - 1, 1);
      for (let t = m0; t < now - DAY; t += DAY) {
        if (rows.some((r) => r.t === t)) continue;
        const dd = new Date(t).toISOString().slice(0, 10), mm = dd.slice(0, 7);
        const csv = t < Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1)
          ? await getCached(`https://data.binance.vision/data/futures/um/monthly/klines/${s}/1d/${s}-1d-${mm}.zip`, `${cacheDir}/bn1d/${s}-${mm}.zip`)
          : await getCached(`https://data.binance.vision/data/futures/um/daily/klines/${s}/1d/${s}-1d-${dd}.zip`, `${cacheDir}/bn1d-daily/${s}-${dd}.zip`);
        for (const l of (csv ?? '').trim().split('\n')) { if (!/^\d/.test(l)) continue; const r = l.split(','); if (!rows.some((x) => x.t === +r[0])) rows.push({ t: +r[0], c: +r[4] }); }
      }
      closes.set(s, rows.sort((p, q) => p.t - q.t));
    }
    const last = Math.max(...(closes.get('BTCUSDT') ?? []).map((r) => r.t));
    const r28 = (s: string) => { const rs = closes.get(s) ?? []; const e = rs.find((r) => r.t === last), b = rs.find((r) => r.t === last - 28 * DAY); return e && b ? Math.log(e.c / b.c) * 100 : null; };
    const b = r28('BTCUSDT'), xs = mem.filter((s) => s !== 'BTCUSDT').map(r28).filter((x): x is number => x != null).sort((p, q) => p - q);
    if (b != null && xs.length >= 8) { alts = xs[Math.floor(xs.length / 2)] - b; altNote = `${xs.length} altcoins do top 50 · fecho de ${new Date(last).toISOString().slice(0, 10)}`; }
  } catch (e) { altNote = `falhou: ${(e as Error).message}`; }
  const v = regimeValues(inp, now, alts), st = classify(v);
  const lastObs = (id: keyof typeof macro) => { const o = macro[id].at(-1); return o ? new Date(o.t).toISOString().slice(0, 10) : '—'; };
  const f = (x: number | null, unit: string, d = 1) => x == null ? '—' : (x >= 0 && unit !== '' ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(d).replace('.', ',') + unit;
  return [
    { id: 'btc_ma200', label: 'BTC vs média de 200 dias', value: f(v.btc_ma200, '%'), state: st.btc_ma200, note: `BTC ${btcDaily.at(-1)?.c.toFixed(0) ?? '—'} USDT (fecho ${btcDaily.length ? new Date(btcDaily.at(-1)!.t).toISOString().slice(0, 10) : '—'})` },
    { id: 'alts_btc', label: 'Altcoins vs BTC, 28 dias', value: f(v.alts_btc, ' pp'), state: st.alts_btc, note: altNote },
    { id: 'dxy', label: 'Dólar amplo, 60 dias', value: f(v.dxy, '%', 2), state: st.dxy, note: `conhecido desde ${lastObs('DTWEXBGS')}` },
    { id: 'liq', label: 'Liquidez líquida da Fed, 13 semanas', value: f(v.liq, ' mM$', 0), state: st.liq, note: `conhecido desde ${lastObs('WALCL')}` },
    { id: 'juro2a', label: 'Juro a 2 anos, 90 dias', value: f(v.juro2a, ' pp', 2), state: st.juro2a, note: `conhecido desde ${lastObs('DGS2')}` },
    { id: 'fng', label: 'Fear & Greed', value: f(v.fng, '', 0), state: st.fng, note: `conhecido desde ${lastObs('FNG')}` },
    { id: 'vix', label: 'VIX', value: f(v.vix, '', 1), state: st.vix, note: `conhecido desde ${lastObs('VIXCLS')}` },
  ];
}
