// backtest/events/data.ts — velas de 3 min com volume comprador agressor, funding e OI (arquivo público da Binance).
import { fetchZip, months, pool, rows } from '../binance.ts';
import { loadOI } from '../range/data.ts';
import type { Extra, K3 } from './core.ts';

const BASE = 'https://data.binance.vision/data/futures/um';

export async function loadK3(symbol: string, fromMs: number, toMs: number, cacheDir: string): Promise<K3> {
  const parts = await pool(months(fromMs, toMs), 6, (m) => fetchZip(`${BASE}/monthly/klines/${symbol}/3m/${symbol}-3m-${m}.zip`, cacheDir));
  const raw: number[][] = [];
  for (const csv of parts) {
    if (!csv) continue;
    for (const r of rows(csv)) { const t = +r[0]; if (t >= fromMs && t <= toMs) raw.push([t, +r[1], +r[2], +r[3], +r[4], +r[5], +r[9]]); }
  }
  raw.sort((a, b) => a[0] - b[0]);
  const d = raw.filter((r, i) => i === 0 || r[0] !== raw[i - 1][0]);
  const col = (c: number) => Float64Array.from(d.map((r) => r[c]));
  return { t: col(0), o: col(1), h: col(2), l: col(3), c: col(4), v: col(5), tb: col(6), n: d.length };
}

export async function loadExtra(symbol: string, fromMs: number, toMs: number, cacheDir: string): Promise<Extra> {
  const fund = (await pool(months(fromMs, toMs), 6, (m) => fetchZip(`${BASE}/monthly/fundingRate/${symbol}/${symbol}-fundingRate-${m}.zip`, cacheDir)))
    .flatMap((c) => c ? rows(c) : []).map((r) => ({ t: Math.round(+r[0] / 60_000) * 60_000, r: +r[2] }))
    .filter((x) => x.t >= fromMs && x.t <= toMs).sort((a, b) => a.t - b.t);
  const oi = await loadOI(symbol, fromMs, toMs, cacheDir);
  return { fund, oiT: oi.t, oi: oi.oi };
}
