// backtest/audit/spotdata.ts — universo point-in-time do spot da Binance (uv-bn-spot-v1) e séries de 1 h. Partilhado pelos testes 2018–2020.
import { buildUniverse, getCached, listPrefixes, memberFn, type DailyMap, type UniverseRule } from '../universe/binance.ts';
import { pool, rows } from '../binance.ts';
import type { Series1h } from '../../supabase/functions/_shared/features/registry.ts';
const DAY = 86_400_000, BASE = 'https://data.binance.vision/data/spot/monthly/klines';
export const SPOT_RULE: UniverseRule = { id: 'uv-bn-spot-v1', topN: 50, floorUsd: 2e6, minAgeDays: 60, windowDays: 30 };
const here = new URL('..', import.meta.url).pathname, dir = `${here}.cache/spot`;
export async function loadSpot(FROM: number, TO: number, log = (_: string) => {}, tailDays = 2) {
  const RULE = SPOT_RULE;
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
    const a = Math.max(FROM, Math.min(...r.map((m) => m.from), FROM)) - 40 * DAY, b = r.length ? Math.max(...r.map((m) => m.to)) + tailDays * DAY : TO;
    const csvs = await pool(monthsOf(Date.UTC(new Date(a).getUTCFullYear(), new Date(a).getUTCMonth(), 1), Math.min(b, TO)), 6,
      (m) => getCached(`${BASE}/${s}/1h/${s}-1h-${m}.zip`, `${dir}/1h/${s}-${m}.zip`));
    const k60 = csvs.flatMap((c) => c ? rows(c) : []).map((x) => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5] }))
      .filter((x) => x.t >= a && x.t <= TO + 2 * DAY).sort((p, q) => p.t - q.t);
    if (k60.length) series.push({ symbol: s, k60, funding: [], oi: [] } as unknown as Series1h);
  }
  log(`${series.length} séries de 1 h`);
  const btc = series.find((s) => s.symbol === 'BTCUSDT') ?? null;
  return { series, btc, member, sizes, coins: syU.length };
}
