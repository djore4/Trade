// backtest/binance.ts — histórico a partir do arquivo público da Binance (data.binance.vision), futuros USDT-M.
// Alternativa à API da Bybit (bloqueada em alguns países/servidores). Os preços dos perpétuos das duas
// exchanges andam colados; funding, open interest e rácio long/short são os da Binance (proxy dos da Bybit).
import type { Bar, Series } from './engine.ts';

const BASE = 'https://data.binance.vision/data/futures/um';
const DAY = 86_400_000;

// Descompacta um .zip de uma só entrada (formato do arquivo da Binance) com DecompressionStream.
export async function unzipFirst(buf: Uint8Array): Promise<string> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip inválido');
  const cd = dv.getUint32(eocd + 16, true);
  const method = dv.getUint16(cd + 10, true), csize = dv.getUint32(cd + 20, true), lho = dv.getUint32(cd + 42, true);
  const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
  const data = buf.subarray(start, start + csize);
  if (method === 0) return new TextDecoder().decode(data);
  if (method !== 8) throw new Error(`zip: método ${method} não suportado`);
  const out = new Blob([data.slice() as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return await new Response(out).text();
}

export async function fetchZip(url: string, cacheDir: string): Promise<string | null> {
  const file = `${cacheDir}/bn/${url.slice(BASE.length + 1).replaceAll('/', '_')}`;
  try { return await unzipFirst(await Deno.readFile(file)); } catch (_e) { /* sem cache */ }
  for (let a = 0; ; a++) {
    try {
      const r = await fetch(url);
      if (r.status === 404) { await r.body?.cancel(); return null; }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = new Uint8Array(await r.arrayBuffer());
      await Deno.mkdir(`${cacheDir}/bn`, { recursive: true });
      await Deno.writeFile(file, buf);
      return await unzipFirst(buf);
    } catch (e) {
      if (a >= 4) throw e;
      await new Promise((ok) => setTimeout(ok, 500 * 2 ** a));
    }
  }
}

export const rows = (csv: string) => csv.trim().split('\n').filter((l) => /^\d/.test(l) || /^\d{4}-/.test(l)).map((l) => l.split(','));
export const months = (fromMs: number, toMs: number) => {
  const out: string[] = [];
  const d = new Date(fromMs); d.setUTCDate(1);
  while (d.getTime() <= toMs) { out.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() + 1); }
  return out;
};
const days = (fromMs: number, toMs: number) => {
  const out: string[] = [];
  for (let t = Math.floor(fromMs / DAY) * DAY; t <= toMs; t += DAY) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
export async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (k < items.length) { const i = k++; out[i] = await f(items[i]); } }));
  return out;
}

// opts.k15 / opts.metrics = false salta velas de 15 m / open interest + rácio L/S (poupa downloads quando a estratégia não os usa).
export async function loadSeriesBinance(symbol: string, fromMs: number, toMs: number, cacheDir: string, log = (_: string) => {},
  opts: { k15?: boolean; metrics?: boolean } = {}): Promise<Series> {
  const ms = months(fromMs, toMs);
  const kl = async (iv: '15m' | '1h') => (await pool(ms, 6, (m) => fetchZip(`${BASE}/monthly/klines/${symbol}/${iv}/${symbol}-${iv}-${m}.zip`, cacheDir)))
    .flatMap((c) => c ? rows(c) : []).map((r): Bar => ({ t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5], ...(r[9] != null && r[9] !== '' ? { tb: +r[9] } : {}) }))
    .filter((b) => b.t >= fromMs && b.t <= toMs).sort((a, b) => a.t - b.t);
  const k15 = opts.k15 === false ? [] : await kl('15m'), k60 = await kl('1h');
  const funding = (await pool(ms, 6, (m) => fetchZip(`${BASE}/monthly/fundingRate/${symbol}/${symbol}-fundingRate-${m}.zip`, cacheDir)))
    .flatMap((c) => c ? rows(c) : []).map((r) => ({ t: Math.floor(+r[0] / 1000) * 1000, r: +r[2] }))
    .filter((x) => x.t >= fromMs && x.t <= toMs).sort((a, b) => a.t - b.t);
  // metrics (5 min): open interest e rácio de CONTAS long/short (como o account-ratio da Bybit).
  const met = opts.metrics === false ? [] : (await pool(days(fromMs, toMs), 16, (d) => fetchZip(`${BASE}/daily/metrics/${symbol}/${symbol}-metrics-${d}.zip`, cacheDir)))
    .flatMap((c) => c ? rows(c) : []).map((r) => ({ t: Date.parse(r[0].replace(' ', 'T') + 'Z'), oi: +r[2], ls: +r[6] }))
    .filter((x) => isFinite(x.t) && x.t >= fromMs && x.t <= toMs).sort((a, b) => a.t - b.t);
  const M15 = 900_000, H1 = 3_600_000;
  // Alinhado com a Bybit: OI a cada 15 min, L/S a cada 1 h (o registo das :00/:15/… publicado nesse instante).
  const oi = met.filter((x) => x.t % M15 === 0 && x.oi > 0).map((x) => ({ t: x.t, v: x.oi }));
  const lsr = met.filter((x) => x.t % H1 === 0 && x.ls > 0).map((x) => ({ t: x.t, buy: x.ls / (1 + x.ls), sell: 1 / (1 + x.ls) }));
  log(`${symbol}: ${k15.length} velas 15m, ${k60.length} 1h, ${funding.length} funding, ${oi.length} OI, ${lsr.length} L/S`);
  return { symbol, k15, k60, funding, oi, lsr };
}
