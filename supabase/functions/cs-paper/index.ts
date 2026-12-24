// cs-paper — paper trading das carteiras xsm-w, tsm-w (semanais) e tsm-3d (a cada 3 dias), sem dinheiro nem ordens.
// Disparado por pg_cron todos os dias às 00:07 UTC. Em cada corrida, para cada estratégia:
//  1. marca as posições ao preço de abertura da vela de 1 h das 00:00 UTC e soma o funding liquidado desde a
//     última marcação;
//  2. se passaram ≥ N dias (7 ou 3, conforme a estratégia) desde o último rebalanceamento (ou ainda não há carteira), recalcula o universo e
//     os pesos com a regra do backtest e troca para a carteira-alvo, pagando 0,17% ida e volta sobre o nocional;
//  3. grava a marcação (cs_paper_marks) e as posições (cs_paper_positions).
// Só dados públicos da Bybit. Não toca em ordens, no cs-bot nem no cs-exec. Idempotente por dia.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { guard } from '../_shared/auth.ts';
import type { Bar } from '../_shared/features/math.ts';
import { applyMark, applyRebalance, DAY, netOf, PAPER, PAPER_VERSION, pickUniverse, rebalDays, targetFor, trendAt, UNIVERSE, type Cand, type PPos } from '../_shared/paper.ts';

const H1 = 3_600_000;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const BYBIT = Deno.env.get('BYBIT_BASE') ?? 'https://api.bybit.com';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pub(path: string): Promise<any> {
  for (let a = 0; ; a++) {
    let d: any = null, status = 0;
    try { const r = await fetch(`${BYBIT}${path}`); status = r.status; d = await r.json().catch(() => null); } catch (_e) { d = null; }
    if (d?.retCode === 0) return d.result;
    if (a >= 3 || !(d == null || d.retCode === 10006 || status === 429 || status >= 500)) throw new Error(`${path.split('?')[0]}: ${d?.retCode ?? status} ${d?.retMsg ?? ''}`);
    await sleep(600 * 2 ** a);
  }
}
async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (k < items.length) { const i = k++; out[i] = await f(items[i]); } }));
  return out;
}

// Velas de 1 h que começam em [t − n h, t] (a última, a das 00:00, ainda a decorrer: só se usa a abertura).
async function klines1h(sym: string, t: number, n: number): Promise<Bar[]> {
  const r = await pub(`/v5/market/kline?category=linear&symbol=${sym}&interval=60&start=${t - n * H1}&end=${t}&limit=1000`);
  return (r?.list ?? []).map((x: string[]) => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5] })).sort((a: Bar, b: Bar) => a.t - b.t);
}
async function priceAt(sym: string, t: number): Promise<number | null> {
  const r = await pub(`/v5/market/kline?category=linear&symbol=${sym}&interval=60&start=${t}&end=${t}&limit=1`);
  const x = (r?.list ?? []).find((k: string[]) => +k[0] === t);
  return x ? +x[1] : null;
}
async function fundingSum(sym: string, t0: number, t1: number): Promise<number> {
  const r = await pub(`/v5/market/funding/history?category=linear&symbol=${sym}&startTime=${t0 + 1}&endTime=${t1}&limit=200`);
  return (r?.list ?? []).filter((x: any) => +x.fundingRateTimestamp > t0 && +x.fundingRateTimestamp <= t1).reduce((s: number, x: any) => s + +x.fundingRate, 0);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  const t0 = Date.now(), t = Math.floor(t0 / DAY) * DAY, at = new Date(t).toISOString();
  const url = new URL(req.url), force = url.searchParams.get('force') === '1';
  try {
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: marks } = await supa.from('cs_paper_marks').select('strategy,t,equity,turnover,detail').order('t', { ascending: false }).limit(200);
    const { data: posRows } = await supa.from('cs_paper_positions').select('strategy,symbol,weight,px');
    const state = PAPER.map((cfg) => {
      const ms = (marks ?? []).filter((m: any) => m.strategy === cfg.id);
      const last = ms[0] ?? null, lastRebal = ms.find((m: any) => m.detail?.rebalanced || +m.turnover > 0) ?? null;
      const pos: PPos[] = (posRows ?? []).filter((p: any) => p.strategy === cfg.id).map((p: any) => ({ symbol: p.symbol, v: +p.weight, px: +p.px }));
      return { cfg, last, lastT: last ? Date.parse(last.t) : null, equity: last ? +last.equity : 1, lastRebalT: lastRebal ? Date.parse(lastRebal.t) : null, pos };
    });
    if (!force && state.every((s) => s.lastT === t)) return json({ ok: true, skipped: 'já marcado hoje', at });

    // 1) marcação
    const held = [...new Set(state.flatMap((s) => s.pos.map((p) => p.symbol)))];
    const px = new Map<string, number>();
    await pool(held, 8, async (sym) => { const p = await priceAt(sym, t).catch(() => null); if (p != null) px.set(sym, p); });
    const fundBy = new Map<string, Map<string, number>>();
    for (const s of state) {
      const f = new Map<string, number>();
      if (s.lastT != null && s.lastT < t) await pool(s.pos.map((p) => p.symbol), 8, async (sym) => { f.set(sym, await fundingSum(sym, s.lastT!, t).catch(() => 0)); });
      fundBy.set(s.cfg.id, f);
    }

    // 2) universo e sinais, se alguma estratégia rebalanceia hoje
    const due = state.filter((s) => s.lastRebalT == null || t - s.lastRebalT >= rebalDays(s.cfg) * DAY);
    let cands: Cand[] = [], universe: string[] = [];
    if (due.length) {
      const { data: cat } = await supa.from('cs_instrument_catalog').select('symbol').eq('state', 'ativo').eq('is_crypto', true).eq('quote_coin', 'USDT').eq('contract_type', 'LinearPerpetual');
      const ok = new Set<string>((cat ?? []).map((c: any) => c.symbol as string));
      const tk = await pub('/v5/market/tickers?category=linear');
      const pre = (tk?.list ?? []).filter((x: any) => ok.has(x.symbol)).sort((a: any, b: any) => +b.turnover24h - +a.turnover24h).slice(0, UNIVERSE.prefilter).map((x: any) => x.symbol as string);
      const daily = await pool(pre as string[], 8, async (sym: string) => {
        const r = await pub(`/v5/market/kline?category=linear&symbol=${sym}&interval=D&end=${t - 1}&limit=${UNIVERSE.windowDays + 2}`).catch(() => null);
        return { symbol: sym, daily: (r?.list ?? []).map((x: string[]) => ({ t: +x[0], turnover: +x[6] })) };
      });
      universe = pickUniverse(daily, t);
      const rows = await pool(universe, 8, async (sym): Promise<Cand | null> => {
        const k = await klines1h(sym, t, 700).catch(() => [] as Bar[]);
        const open = k.find((b) => b.t === t);
        if (open) px.set(sym, open.o);
        const tr = trendAt(k.filter((b) => b.t + H1 <= t), t);
        return tr && open ? { symbol: sym, tsm: tr.tsm, sigma: tr.sigma } : null;
      });
      cands = rows.filter((x): x is Cand => x != null);
    }

    // 3) por estratégia: marca, rebalanceia, grava
    const out: Record<string, unknown> = {};
    for (const s of state) {
      if (!force && s.lastT === t) { out[s.cfg.id] = 'já marcado'; continue; }
      const m = applyMark(s.pos, px, fundBy.get(s.cfg.id)!);
      let pos = m.pos, turnover = 0, rebal = false;
      if (due.includes(s) && cands.length >= 10) {
        const tgt = targetFor(s.cfg, cands, new Map(pos.map((p) => [p.symbol, p.v])));
        const r = applyRebalance(pos, tgt, px);
        pos = r.pos; turnover = r.turnover; rebal = true;
      }
      const first = s.lastT == null;
      const gross = first ? 0 : m.gross, fund = first ? 0 : m.fund, net = netOf(gross, fund, turnover);
      const equity = s.equity * (1 + net);
      const detail = {
        version: PAPER_VERSION, long_ret: m.longRet, short_ret: m.shortRet, btc_px: px.get('BTCUSDT') ?? null,
        missing_px: s.pos.filter((p) => !px.has(p.symbol)).map((p) => p.symbol),
        ...(rebal ? { rebalanced: true, universe_n: universe.length, cands_n: cands.length, weights: Object.fromEntries(pos.map((p) => [p.symbol, +p.v.toFixed(4)])) } : {}),
      };
      const { error: e1 } = await supa.from('cs_paper_marks').upsert({
        strategy: s.cfg.id, t: at, gross, fund, turnover, cost: turnover * 0.17 / 200, net, equity,
        n_long: pos.filter((p) => p.v > 0).length, n_short: pos.filter((p) => p.v < 0).length, detail,
      }, { onConflict: 'strategy,t' });
      if (e1) throw new Error(`marks: ${e1.message}`);
      await supa.from('cs_paper_positions').delete().eq('strategy', s.cfg.id);
      if (pos.length) {
        const { error: e2 } = await supa.from('cs_paper_positions').insert(pos.map((p) => ({ strategy: s.cfg.id, symbol: p.symbol, weight: p.v, px: p.px, updated_at: at })));
        if (e2) throw new Error(`positions: ${e2.message}`);
      }
      out[s.cfg.id] = { net: +net.toFixed(5), equity: +equity.toFixed(4), rebal, n: pos.length };
    }
    return json({ ok: true, at, ms: Date.now() - t0, universe: universe.length || undefined, cands: cands.length || undefined, out });
  } catch (e) {
    return json({ ok: false, error: (e as Error).message, at }, 500);
  }
});
