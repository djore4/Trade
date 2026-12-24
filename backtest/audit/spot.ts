// backtest/audit/spot.ts — xsm-w congelado em Binance SPOT 2018-01 → 2020-06 (pré-registo: docs/auditoria-xsm.md §4).
//   deno run -A --v8-flags=--max-old-space-size=12000 backtest/audit/spot.ts
import { buildUniverse, getCached, listPrefixes, memberFn, type DailyMap, type UniverseRule } from '../universe/binance.ts';
import { pool, rows } from '../binance.ts';
import { portStats, runPortfolio, type Mark, type PortConfig } from '../portfolio/core.ts';
import type { Series1h } from '../../supabase/functions/_shared/features/registry.ts';

const DAY = 86_400_000, BASE = 'https://data.binance.vision/data/spot/monthly/klines';
const FROM = Date.UTC(2018, 0, 1), TO = Date.UTC(2020, 5, 30, 23, 59, 59);
const RULE: UniverseRule = { id: 'uv-bn-spot-v1', topN: 50, floorUsd: 2e6, minAgeDays: 60, windowDays: 30 };
const here = new URL('..', import.meta.url).pathname, dir = `${here}.cache/spot`;
const log = (s: string) => console.error(s);
const STABLE = new Set(['USDC', 'TUSD', 'PAX', 'BUSD', 'USDS', 'USDSB', 'DAI', 'USDP', 'SUSD', 'UST', 'USTC', 'FDUSD', 'EUR', 'GBP', 'AUD', 'TRY', 'BRL', 'RUB', 'NGN', 'UAH', 'BIDR', 'IDRT', 'BKRW', 'ZAR', 'PAXG', 'XAUT', 'BVND', 'VAI']);
const isOk = (s: string) => {
  if (!s.endsWith('USDT')) return false;
  const b = s.slice(0, -4);
  return b.length > 0 && !STABLE.has(b) && !/(UP|DOWN|BULL|BEAR)$/.test(b);
};
const monthsOf = (a: number, b: number) => { const o: string[] = []; for (const d = new Date(a); d.getTime() <= b; d.setUTCMonth(d.getUTCMonth() + 1, 1)) o.push(d.toISOString().slice(0, 7)); return o; };

// 1) símbolos e volume diário
let syms: string[];
try { syms = JSON.parse(await Deno.readTextFile(`${dir}/symbols.json`)); } catch (_e) {
  syms = (await listPrefixes('data/spot/monthly/klines/', 'dirs')).map((p) => p.split('/')[4]).filter(Boolean);
  await Deno.writeTextFile(`${dir}/symbols.json`, JSON.stringify(syms));
}
const cand = syms.filter(isOk);
log(`spot: ${syms.length} pares, ${cand.length} pares USDT de cripto`);
await Deno.mkdir(`${dir}/1d`, { recursive: true }); await Deno.mkdir(`${dir}/1h`, { recursive: true });
const ms1d = monthsOf(Date.UTC(2017, 7, 1), TO);
const jobs = cand.flatMap((s) => ms1d.map((m) => [s, m] as const));
let done = 0;
const res = await pool(jobs, 24, async ([s, m]) => {
  const csv = await getCached(`${BASE}/${s}/1d/${s}-1d-${m}.zip`, `${dir}/1d/${s}-${m}.zip`);
  if (++done % 3000 === 0) log(`  1d ${done}/${jobs.length}`);
  return [s, csv ? rows(csv).map((r) => ({ t: +r[0], qv: +r[7], c: +r[4] })) : []] as const;
});
const daily: DailyMap = {};
for (const [s, r] of res) if (r.length) (daily[s] ??= []).push(...r);
for (const s in daily) daily[s].sort((a, b) => a.t - b.t);
const U = buildUniverse(daily, FROM - 7 * DAY, TO, RULE);
const member = memberFn(U.mem);
const sizes = U.rebal.map((r) => r.members.length);
const syU = [...new Set(U.mem.map((m) => m.symbol))];
log(`universo: ${syU.length} moedas diferentes · ${Math.min(...sizes)}–${Math.max(...sizes)} membros por semana`);

// 2) velas de 1 h
const series: Series1h[] = [];
const need = new Set([...syU, 'BTCUSDT']);
for (const s of need) {
  const r = U.mem.filter((m) => m.symbol === s);
  const a = Math.max(FROM, Math.min(...r.map((m) => m.from), FROM)) - 40 * DAY, b = r.length ? Math.max(...r.map((m) => m.to)) + 2 * DAY : TO;
  const csvs = await pool(monthsOf(Date.UTC(new Date(a).getUTCFullYear(), new Date(a).getUTCMonth(), 1), Math.min(b, TO)), 6,
    (m) => getCached(`${BASE}/${s}/1h/${s}-1h-${m}.zip`, `${dir}/1h/${s}-${m}.zip`));
  const k60 = csvs.flatMap((c) => c ? rows(c) : []).map((x) => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5] }))
    .filter((x) => x.t >= a && x.t <= TO + 2 * DAY).sort((p, q) => p.t - q.t);
  if (k60.length) series.push({ symbol: s, k60, funding: [], oi: [] } as unknown as Series1h);
}
log(`${series.length} séries de 1 h`);
const btc = series.find((s) => s.symbol === 'BTCUSDT') ?? null;

// 3) estratégias
const w = { stepH: 24, rebalEvery: 7, weighting: 'ivol', q: 0.2 } as const;
const run = (cfg: PortConfig) => runPortfolio(series, btc, FROM, TO, cfg, member);
const st = (ms: Mark[], c: number) => {
  const s = portStats(ms, c, 0.15, 24, 1000);
  return { sharpe: +s.sharpe.toFixed(2), lo: +s.sharpeLo.toFixed(2), hi: +s.sharpeHi.toFixed(2), net: +(s.annNet * 100).toFixed(1), gross: +(s.annGross * 100).toFixed(1),
    cost: +(s.annCost * 100).toFixed(1), dd: +(s.maxDD * 100).toFixed(0), years: Object.fromEntries(s.byYear.map((y: { y: string; net: number }) => [y.y, +(y.net * 100).toFixed(1)])),
    quarters: s.byQ ? s.byQ.map((q: { q: string; net: number }) => [q.q, +(q.net * 100).toFixed(1)]) : undefined };
};
const out: Record<string, unknown> = { rule: RULE, universo: { moedas: syU.length, min: Math.min(...sizes), max: Math.max(...sizes), mediana: sizes.slice().sort((a, b) => a - b)[sizes.length >> 1] } };
const cfgs: [string, PortConfig][] = [
  ['xsm-w', { id: 'xsm-w', signal: 'xsmom', ...w }],
  ['xsm-w só long (1×)', { id: 'xl', signal: 'xsmom', ...w, leg: 'long' } as PortConfig],
  ['xsm-w só short (1×)', { id: 'xs', signal: 'xsmom', ...w, leg: 'short' } as PortConfig],
  ['hold-w', { id: 'hold-w', signal: 'hold', ...w }],
  ['xsm diário', { id: 'x1', signal: 'xsmom', ...w, rebalEvery: 1 }],
  ['xsm 3 dias', { id: 'x3', signal: 'xsmom', ...w, rebalEvery: 3 }],
  ['xsm 14 dias', { id: 'x14', signal: 'xsmom', ...w, rebalEvery: 14 }],
  ['xsm 28 dias', { id: 'x28', signal: 'xsmom', ...w, rebalEvery: 28 }],
];
const M: Record<string, Mark[]> = {};
for (const [nm, cfg] of cfgs) {
  const ms = M[nm] = run(cfg);
  out[nm] = { '0.30': st(ms, 0.30), '0.17': st(ms, 0.17).net, '0.50': st(ms, 0.50).net, nLongMedio: +(ms.reduce((a, m) => a + m.nLong, 0) / ms.length).toFixed(1) };
  log(`${nm}: ${JSON.stringify((out[nm] as Record<string, unknown>)['0.30'])}`);
}
const dist = (leg?: 'long') => {
  const xs: number[] = [];
  for (let s = 1; s <= 100; s++) xs.push(portStats(run({ id: 'rnd', signal: 'random', ...w, seed: s, ...(leg ? { leg } : {}) } as PortConfig), 0.30, 0.15, 24, 1).sharpe);
  return xs.sort((a, b) => a - b);
};
const q = (xs: number[], p: number) => +xs[Math.floor(p * (xs.length - 1))].toFixed(2);
const dLS = dist(), dL = dist('long');
const sh = (out['xsm-w'] as any)['0.30'].sharpe, shL = (out['xsm-w só long (1×)'] as any)['0.30'].sharpe;
const pct = dLS.filter((x) => x < sh).length / 100, pctL = dL.filter((x) => x < shL).length / 100;
out['aleatório L/S'] = { mediana: q(dLS, 0.5), p5: q(dLS, 0.05), p95: q(dLS, 0.95), max: q(dLS, 1), xsm_percentil: pct };
out['aleatório só long'] = { mediana: q(dL, 0.5), p5: q(dL, 0.05), p95: q(dL, 0.95), max: q(dL, 1), xsm_long_percentil: pctL };
out.veredicto = sh >= 0.5 && pct >= 0.9 ? 'confirma' : (sh <= 0 || pct < 0.5) ? 'rejeita' : 'inconclusivo';
await Deno.writeTextFile(`${here}out/auditoria-xsm-spot-2018-2020.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
