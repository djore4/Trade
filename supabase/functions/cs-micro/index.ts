// cs-micro — laboratório intradiário ao vivo: recolha de microestrutura e etiqueta automática. Sem ordens.
// Disparado por pg_cron:
//  • todos os minutos (modo por omissão): para cada moeda da lista fixa, fotografa o livro de ordens (500 níveis),
//    agrega as negociações do minuto anterior [t − 60 s, t) e lê o ticker (mark, índice, funding, OI) → cs_micro_min;
//  • a cada 10 min (?job=label): para os minutos com ≥ 61 min de idade ainda sem etiqueta, lê as velas de 1 min e
//    regista o que teria acontecido a um long (entrada ao ask) e a um short (entrada ao bid): +1% antes de −0,5%
//    em 60 min? Definição em _shared/micro.ts e docs/laboratorio-intradiario.md.
// Só dados públicos da Bybit. Não toca em ordens, no cs-bot, no cs-exec nem no paper trading.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { guard } from '../_shared/auth.ts';
import { barsFrom, bookFeatures, labelPath, LABEL, MICRO_VERSION, tradeAgg, type Bar1, type Level, type Trade } from '../_shared/micro.ts';

const MIN = 60_000;
const TRADE_LIMIT = 1000, BOOK_LIMIT = 500, MAX_LAG_MS = 15_000;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const BYBIT = Deno.env.get('BYBIT_BASE') ?? 'https://api.bybit.com';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Pedido público com repetição curta (a recolha tem de caber no minuto: no máximo 2 tentativas, 8 s cada).
async function pub(path: string, tries = 2): Promise<any> {
  for (let a = 0; ; a++) {
    let d: any = null, status = 0;
    try {
      const r = await fetch(`${BYBIT}${path}`, { signal: AbortSignal.timeout(8000) });
      status = r.status; d = await r.json().catch(() => null);
    } catch (_e) { d = null; }
    if (d?.retCode === 0) return d.result;
    if (a >= tries - 1 || !(d == null || d.retCode === 10006 || status === 429 || status >= 500)) throw new Error(`${path.split('?')[0]}: ${d?.retCode ?? status} ${d?.retMsg ?? ''}`.trim());
    await sleep(400 * 2 ** a);
  }
}
async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (k < items.length) { const i = k++; out[i] = await f(items[i]); } }));
  return out;
}
const r4 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r0 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x));

async function coreSymbols(supa: any): Promise<string[]> {
  const { data, error } = await supa.from('cs_universe').select('symbol').eq('list_name', 'core-2026-12').is('valid_to', null);
  if (error) throw new Error(`cs_universe: ${error.message}`);
  return (data ?? []).map((r: any) => r.symbol).sort();
}

// ── recolha (todos os minutos) ────────────────────────────────────────────────────────────────────────────────────
async function collect(supa: any) {
  const now = Date.now(), t = Math.floor(now / MIN) * MIN;
  const syms = await coreSymbols(supa);
  const tick = new Map<string, any>();
  try { for (const x of (await pub('/v5/market/tickers?category=linear'))?.list ?? []) tick.set(x.symbol, x); } catch (_e) { /* fica sem ticker */ }
  const rows = await pool(syms, 10, async (symbol) => {
    const row: Record<string, unknown> = { symbol, t: new Date(t).toISOString(), version: MICRO_VERSION };
    const errs: string[] = [];
    const [book, trades] = await Promise.all([
      pub(`/v5/market/orderbook?category=linear&symbol=${symbol}&limit=${BOOK_LIMIT}`).catch((e) => { errs.push(String(e.message ?? e)); return null; }),
      pub(`/v5/market/recent-trade?category=linear&symbol=${symbol}&limit=${TRADE_LIMIT}`).catch((e) => { errs.push(String(e.message ?? e)); return null; }),
    ]);
    if (book) {
      const f = bookFeatures((book.b ?? []).map((l: string[]) => [+l[0], +l[1]] as Level), (book.a ?? []).map((l: string[]) => [+l[0], +l[1]] as Level));
      row.book_ts = book.ts ? new Date(+book.ts).toISOString() : null;
      if (f) Object.assign(row, {
        bid: f.bid, ask: f.ask, mid: f.mid, spread_bps: r4(f.spread_bps), micro_bps: r4(f.micro_bps), imb_l1: r4(f.imb_l1), cover_bps: r4(f.cover_bps),
        dep_b5: r0(f.dep.b5), dep_a5: r0(f.dep.a5), dep_b10: r0(f.dep.b10), dep_a10: r0(f.dep.a10), dep_b25: r0(f.dep.b25), dep_a25: r0(f.dep.a25),
        imb5: r4(f.imb.i5), imb10: r4(f.imb.i10), imb25: r4(f.imb.i25),
      });
      else errs.push('livro vazio ou cruzado');
    }
    if (trades) {
      const list: Trade[] = (trades.list ?? []).map((x: any) => ({ t: +x.time, p: +x.price, q: +x.size, side: x.side === 'Buy' ? 'Buy' : 'Sell' }));
      const a = tradeAgg(list, t - MIN, t, TRADE_LIMIT);
      Object.assign(row, { n_tr: a.n, buy_usd: r0(a.buy_usd), sell_usd: r0(a.sell_usd), vwap: a.vwap, hi: a.hi, lo: a.lo, max_tr_usd: r0(a.max_tr_usd), tr_cov: r4(a.cov) });
    }
    const k = tick.get(symbol);
    if (k) Object.assign(row, { mark: +k.markPrice || null, idx: +k.indexPrice || null, funding: k.fundingRate === '' ? null : +k.fundingRate, oi_usd: r0(+k.openInterestValue) });
    if (errs.length) row.err = errs.join(' | ').slice(0, 300);
    return row;
  });
  const { error } = await supa.from('cs_micro_min').upsert(rows, { onConflict: 'symbol,t' });
  if (error) throw new Error(`cs_micro_min: ${error.message}`);
  return { job: 'collect', t: new Date(t).toISOString(), n: rows.length, n_book: rows.filter((r) => r.mid != null).length, errors: rows.filter((r) => r.err).map((r) => `${r.symbol}: ${r.err}`), ms: Date.now() - now };
}

// ── etiqueta (a cada 10 min) ──────────────────────────────────────────────────────────────────────────────────────
// Velas de 1 min [a, b] (a Bybit devolve as mais recentes primeiro; até 1000 por pedido).
async function bars1m(symbol: string, a: number, b: number): Promise<Bar1[]> {
  const r = await pub(`/v5/market/kline?category=linear&symbol=${symbol}&interval=1&start=${a}&end=${b}&limit=1000`, 3);
  return (r?.list ?? []).map((x: string[]) => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4] })).sort((p: Bar1, q: Bar1) => p.t - q.t);
}

async function label(supa: any) {
  const now = Date.now(), H = LABEL.horizonMin * MIN;
  const ready = new Date(Math.floor(now / MIN) * MIN - H - MIN).toISOString();   // a última vela do horizonte já fechou
  const { data, error } = await supa.from('cs_micro_min').select('symbol,t,bid,ask,book_ts').is('l_out', null).lte('t', ready).order('t', { ascending: true }).limit(8000);
  if (error) throw new Error(`cs_micro_min: ${error.message}`);
  const bySym = new Map<string, any[]>();
  for (const r of data ?? []) { const a = bySym.get(r.symbol) ?? []; a.push(r); bySym.set(r.symbol, a); }
  const errs: string[] = [];
  const out = (await pool([...bySym.entries()], 6, async ([symbol, rs]) => {
    const t0 = Date.parse(rs[0].t);
    const mine = rs.filter((r) => Date.parse(r.t) <= t0 + (1000 - LABEL.horizonMin - 5) * MIN);   // cabe num pedido de 1000 velas
    const t1 = Date.parse(mine[mine.length - 1].t) + H;
    let bars: Bar1[];
    try { bars = await bars1m(symbol, t0, t1); } catch (e) { errs.push(`${symbol}: ${(e as Error).message}`); return []; }
    return mine.map((r) => {
      // fotografia tardia (> 15 s depois do início do minuto): a vela de entrada teria preços anteriores à entrada → 'na'
      const t = Date.parse(r.t), late = !r.book_ts || Date.parse(r.book_ts) - t > MAX_LAG_MS;
      const path = late ? null : barsFrom(bars, t, LABEL.horizonMin);
      const L = path && r.ask > 0 ? labelPath(+r.ask, 1, path) : null, S = path && r.bid > 0 ? labelPath(+r.bid, -1, path) : null;
      // sem livro ou sem velas: marca 'na' para não voltar a tentar (o minuto conta como falha de recolha)
      return {
        symbol, t: r.t,
        l_out: L?.out ?? 'na', l_mins: L?.mins ?? null, l_ret: r4(L?.ret), l_mfe: r4(L?.mfe), l_mae: r4(L?.mae),
        s_out: S?.out ?? 'na', s_mins: S?.mins ?? null, s_ret: r4(S?.ret), s_mfe: r4(S?.mfe), s_mae: r4(S?.mae),
      };
    });
  })).flat();
  for (let i = 0; i < out.length; i += 1000) {
    const { error: e } = await supa.from('cs_micro_min').upsert(out.slice(i, i + 1000), { onConflict: 'symbol,t' });
    if (e) throw new Error(`cs_micro_min (etiqueta): ${e.message}`);
  }
  return { job: 'label', pending: data?.length ?? 0, labeled: out.length, na: out.filter((r) => r.l_out === 'na').length, errors: errs, ms: Date.now() - now };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  try {
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const job = new URL(req.url).searchParams.get('job');
    return json({ ok: true, version: MICRO_VERSION, ...(job === 'label' ? await label(supa) : await collect(supa)) });
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message ?? e) }, 500);
  }
});
