// backtest/range/data.ts — velas de 3 min (arquivo público da Binance, futuros USDT-M) em colunas tipadas.
// 3,5 anos × 20 moedas são ~12 milhões de velas: objetos JS não cabem com folga, Float64Array sim.
import { fetchZip, months, pool, rows } from '../binance.ts';

const BASE = 'https://data.binance.vision/data/futures/um';
export const M3 = 180_000;

export interface Cols { t: Float64Array; o: Float64Array; h: Float64Array; l: Float64Array; c: Float64Array; v: Float64Array; n: number }
export interface Series3 { symbol: string; k3: Cols; funding: { t: number; r: number }[] }

export function toCols(raw: number[][]): Cols {
  const n = raw.length, t = new Float64Array(n), o = new Float64Array(n), h = new Float64Array(n), l = new Float64Array(n), c = new Float64Array(n), v = new Float64Array(n);
  for (let i = 0; i < n; i++) { const r = raw[i]; t[i] = r[0]; o[i] = r[1]; h[i] = r[2]; l[i] = r[3]; c[i] = r[4]; v[i] = r[5] ?? 0; }
  return { t, o, h, l, c, v, n };
}

export async function load3m(symbol: string, fromMs: number, toMs: number, cacheDir: string): Promise<Series3> {
  const ms = months(fromMs, toMs);
  const raw: number[][] = [];
  const parts = await pool(ms, 6, (m) => fetchZip(`${BASE}/monthly/klines/${symbol}/3m/${symbol}-3m-${m}.zip`, cacheDir));
  for (const csv of parts) {
    if (!csv) continue;
    for (const r of rows(csv)) { const t = +r[0]; if (t >= fromMs && t <= toMs) raw.push([t, +r[1], +r[2], +r[3], +r[4], +r[5]]); }
  }
  raw.sort((a, b) => a[0] - b[0]);
  // remove duplicados (fronteiras de ficheiros)
  const dedup = raw.filter((r, i) => i === 0 || r[0] !== raw[i - 1][0]);
  const funding = (await pool(ms, 6, (m) => fetchZip(`${BASE}/monthly/fundingRate/${symbol}/${symbol}-fundingRate-${m}.zip`, cacheDir)))
    .flatMap((c) => c ? rows(c) : []).map((r) => ({ t: Math.floor(+r[0] / 1000) * 1000, r: +r[2] }))
    .filter((x) => x.t >= fromMs && x.t <= toMs).sort((a, b) => a.t - b.t);
  return { symbol, k3: toCols(dedup), funding };
}

// Open interest a 5 min (metrics da Binance, `sum_open_interest` em moeda), em colunas.
export interface OiCols { t: Float64Array; oi: Float64Array; n: number }
export async function loadOI(symbol: string, fromMs: number, toMs: number, cacheDir: string): Promise<OiCols> {
  const days: string[] = [];
  for (let d = Math.floor(fromMs / 86_400_000) * 86_400_000; d <= toMs; d += 86_400_000) days.push(new Date(d).toISOString().slice(0, 10));
  const parts = await pool(days, 16, (d) => fetchZip(`${BASE}/daily/metrics/${symbol}/${symbol}-metrics-${d}.zip`, cacheDir));
  const raw: [number, number][] = [];
  for (const csv of parts) {
    if (!csv) continue;
    for (const r of rows(csv)) { const t = Date.parse(r[0].replace(' ', 'T') + 'Z'), v = +r[2]; if (isFinite(t) && v > 0) raw.push([t, v]); }
  }
  raw.sort((a, b) => a[0] - b[0]);
  const d = raw.filter((r, i) => i === 0 || r[0] !== raw[i - 1][0]);
  return { t: Float64Array.from(d.map((x) => x[0])), oi: Float64Array.from(d.map((x) => x[1])), n: d.length };
}
