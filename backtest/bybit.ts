// backtest/bybit.ts — histórico público da Bybit (sem chaves), com cache em disco.
// Corre onde a Bybit está acessível (o teu computador). Pagina para trás no tempo: a Bybit devolve
// os registos mais recentes primeiro e corta no limite, por isso andar para trás não perde dados.
import type { Bar, Series } from './engine.ts';

const BASE = Deno.env.get('BYBIT_BASE') ?? 'https://api.bybit.com';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Fatal extends Error {}
async function get(path: string, q: Record<string, string | number>): Promise<any> {
  const url = `${BASE}${path}?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))}`;
  for (let a = 0; ; a++) {
    let d: any = null, status = 0;
    try { const r = await fetch(url); status = r.status; d = await r.json().catch(() => null); } catch (_e) { d = null; }
    if (d?.retCode === 0) { await sleep(60); return d.result; }
    const retry = d == null || d.retCode === 10006 || status === 429 || status >= 500;
    if (!retry) throw new Fatal(`${path}: ${d?.retCode ?? status} ${d?.retMsg ?? ''}`);
    if (a >= 5) throw new Error(`${path}: sem resposta após ${a + 1} tentativas (${d?.retCode ?? status})`);
    await sleep(500 * 2 ** a);
  }
}

// Paginação para trás: [start, end] em janelas de `span` ms; se a resposta vier cheia (limit), recua até ao mais antigo recebido.
async function backPage<T>(fromMs: number, toMs: number, span: number, limit: number,
  fetchWin: (s: number, e: number) => Promise<T[]>, ts: (x: T) => number): Promise<T[]> {
  const out = new Map<number, T>();
  let end = toMs, guard = 0;
  while (end >= fromMs && guard++ < 20000) {
    const start = Math.max(fromMs, end - span);
    const rows = await fetchWin(start, end);
    for (const r of rows) out.set(ts(r), r);
    if (rows.length >= limit) end = Math.min(...rows.map(ts)) - 1;
    else end = start - 1;
  }
  return [...out.values()].filter((x) => ts(x) >= fromMs && ts(x) <= toMs).sort((a, b) => ts(a) - ts(b));
}

export async function klines(symbol: string, interval: '15' | '60', fromMs: number, toMs: number): Promise<Bar[]> {
  const ms = (interval === '15' ? 15 : 60) * 60_000;
  return backPage(fromMs, toMs, 1000 * ms, 1000, async (s, e) => {
    const r = await get('/v5/market/kline', { category: 'linear', symbol, interval, start: s, end: e, limit: 1000 });
    return (r?.list || []).map((k: string[]) => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
  }, (b) => b.t);
}
export async function funding(symbol: string, fromMs: number, toMs: number) {
  return backPage<{ t: number; r: number }>(fromMs, toMs, 200 * 3_600_000, 200, async (s, e) => {
    const r = await get('/v5/market/funding/history', { category: 'linear', symbol, startTime: s, endTime: e, limit: 200 });
    return (r?.list || []).map((x: any) => ({ t: +x.fundingRateTimestamp, r: parseFloat(x.fundingRate) }));
  }, (x) => x.t);
}
export async function openInterest(symbol: string, fromMs: number, toMs: number) {
  return backPage<{ t: number; v: number }>(fromMs, toMs, 200 * 900_000, 200, async (s, e) => {
    const r = await get('/v5/market/open-interest', { category: 'linear', symbol, intervalTime: '15min', startTime: s, endTime: e, limit: 200 });
    return (r?.list || []).map((x: any) => ({ t: +x.timestamp, v: +x.openInterest }));
  }, (x) => x.t);
}
// O rácio long/short pode não ter histórico longo: se falhar, devolve vazio (o motor usa sentimento "na").
export async function longShort(symbol: string, fromMs: number, toMs: number) {
  try {
    return await backPage<{ t: number; buy: number; sell: number }>(fromMs, toMs, 500 * 3_600_000, 500, async (s, e) => {
      const r = await get('/v5/market/account-ratio', { category: 'linear', symbol, period: '1h', startTime: s, endTime: e, limit: 500 });
      return (r?.list || []).map((x: any) => ({ t: +x.timestamp, buy: parseFloat(x.buyRatio), sell: parseFloat(x.sellRatio) }));
    }, (x) => x.t);
  } catch (_e) { return []; }
}

// Série completa de um símbolo, com cache em backtest/.cache (apagar a pasta, ou usar --refresh, para descarregar de novo).
export async function loadSeries(symbol: string, fromMs: number, toMs: number, cacheDir: string, refresh = false, log = (_: string) => {}): Promise<Series> {
  const file = `${cacheDir}/${symbol}_${fromMs}_${toMs}.json`;
  if (!refresh) { try { return JSON.parse(await Deno.readTextFile(file)); } catch (_e) { /* sem cache */ } }
  log(`${symbol}: a descarregar…`);
  const k15 = await klines(symbol, '15', fromMs, toMs);
  const k60 = await klines(symbol, '60', fromMs, toMs);
  const fund = await funding(symbol, fromMs, toMs);
  const oi = await openInterest(symbol, fromMs, toMs);
  const lsr = await longShort(symbol, fromMs, toMs);
  const s: Series = { symbol, k15, k60, funding: fund, oi, lsr };
  await Deno.mkdir(cacheDir, { recursive: true });
  await Deno.writeTextFile(file, JSON.stringify(s));
  log(`${symbol}: ${k15.length} velas 15m, ${k60.length} 1h, ${fund.length} funding, ${oi.length} OI, ${lsr.length} L/S`);
  return s;
}
