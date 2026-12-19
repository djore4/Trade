// am-widget — resumo do portefólio para o widget Android (valor, vs investido, variação 24h, alocação por ativo).
// GET (ou POST) com o código de acesso (x-am-secret).  ->  { value, cost, pnl, pct, breakeven, d24, alloc[], futures[], at, warnings[] }
// Valores em EUR. O cálculo é o de lib/summary.js (cópia em _shared/summary.js), o mesmo do separador Portefólio.
// Lê as mesmas fontes que a app (get-t212-portfolio, get-bybit-positions/-wallet, am_ppr) e o histórico de preços
// de há 24 h (Yahoo 15m para ações, Bybit 15m para futuros). Só leitura.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { guard } from '../_shared/auth.ts';
import '../_shared/summary.js';

const AMS = (globalThis as any).AMSUM;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SVC = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

async function fn(name: string, ms = 25000) {
  const r = await fetch(`${URL_}/functions/v1/${name}`, { headers: { Authorization: `Bearer ${SVC}` }, signal: AbortSignal.timeout(ms) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new Error(`${name}: ${d.error || r.status}`);
  return d;
}
type C = { t: number; o: number; c: number };
async function yahoo(sym: string, interval: string, range: string): Promise<C[]> {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}&includePrePost=false`,
    { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradeDesk/1.0)' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Yahoo ${r.status}`);
  const res = (await r.json())?.chart?.result?.[0], ts: number[] = res?.timestamp ?? [], q = res?.indicators?.quote?.[0] ?? {};
  const out: C[] = [];
  ts.forEach((t, i) => { if (q.open?.[i] != null && q.close?.[i] != null) out.push({ t, o: q.open[i], c: q.close[i] }); });
  return out;
}
async function bybitKline(symbol: string): Promise<C[]> {
  const cat = /(USDT|USDC|PERP)$/.test(symbol) || symbol.includes('-') ? 'linear' : 'inverse';
  const r = await fetch(`https://api.bybit.com/v5/market/kline?category=${cat}&symbol=${encodeURIComponent(symbol)}&interval=15&limit=110`, { signal: AbortSignal.timeout(8000) });
  const d = await r.json();
  if (d?.retCode !== 0) throw new Error(`Bybit ${d?.retCode}`);
  return (d.result?.list ?? []).map((k: string[]) => ({ t: Math.floor(Number(k[0]) / 1000), o: Number(k[1]), c: Number(k[4]) })).reverse();
}
// câmbio como a app: último fecho diário do Yahoo; sem ele, BCE (frankfurter)
async function fxRates(): Promise<{ eurusd: number | null; eurgbp: number | null }> {
  const last = async (s: string) => { const c = await yahoo(s, '1d', '5d'); return c.length ? c[c.length - 1].c : null; };
  const [u, g] = await Promise.all([last('EURUSD=X').catch(() => null), last('EURGBP=X').catch(() => null)]);
  if (u) return { eurusd: u, eurgbp: g };
  try {
    const d = await (await fetch('https://api.frankfurter.app/latest?from=EUR&to=USD,GBP', { signal: AbortSignal.timeout(6000) })).json();
    return { eurusd: d?.rates?.USD ?? null, eurgbp: d?.rates?.GBP ?? g };
  } catch (_e) { return { eurusd: null, eurgbp: g }; }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  try {
    const supa = createClient(URL_, SVC), warnings: string[] = [];
    const soft = <T>(p: PromiseLike<T>, what: string) => Promise.resolve(p).catch((e) => { warnings.push(`${what}: ${(e as Error).message}`); return null; });
    const realizedKeys = AMS.REALIZED.map((r: any) => `t212:realized:${r.ticker}:${new Date(r.since).toISOString().slice(0, 10)}`);

    const [t212, pos, wal, ppr, rlz, fx] = await Promise.all([
      soft(fn('get-t212-portfolio'), 'T212'),
      soft(fn('get-bybit-positions'), 'Bybit posições'),
      soft(fn('get-bybit-wallet'), 'Bybit carteira'),
      soft(supa.from('am_ppr').select('data').eq('id', 1).maybeSingle().then((r: any) => r.data?.data?.funds ?? []), 'PPR'),
      soft(supa.from('pf_cache').select('k,v').in('k', realizedKeys).then((r: any) => r.data ?? []), 'realizado'),
      fxRates(),
    ]);
    if (!fx.eurusd) warnings.push('câmbio EUR/USD indisponível');
    if (t212?.stale) warnings.push('T212: dados em cache (limite de pedidos)');

    const wallet = wal?.balance?.result?.list?.[0] ?? null;
    const bpos = ((pos?.result?.list ?? []) as any[]).filter((p) => Number(p.size) > 0);
    const tpos = Array.isArray(t212?.positions) ? t212.positions : null, instr = t212?.instruments ?? {};

    // preços de há 24 h (falhas individuais só deixam essa posição sem variação)
    const ago = Math.floor(Date.now() / 1000) - 86400, p24: Record<string, number> = {};
    await Promise.all([
      ...(tpos ?? []).map((p: any) => yahoo(AMS.yahooSym(p.ticker, (instr[p.ticker] || {}).shortName), '15m', '5d')
        .then((c) => { const v = AMS.priceAt(c, ago); if (v > 0) p24['t:' + p.ticker] = v; }).catch(() => {})),
      ...bpos.map((p: any) => bybitKline(String(p.symbol))
        .then((c) => { const v = AMS.priceAt(c, ago); if (v > 0) p24['f:' + p.symbol] = v; }).catch(() => {})),
    ]);

    const s = AMS.build({
      fx,
      t212: tpos ? { positions: tpos, account: t212.account || null, instruments: instr } : null,
      bybit: wallet ? { wallet, positions: bpos } : null,
      ppr: ppr ?? [],
      realized: (rlz ?? []).map((r: any) => r.v).filter((v: any) => v && v.complete),
      p24,
    });
    if (s.fxMissing) warnings.push('alguns valores fora do total por falta de câmbio');
    if (!tpos && !wallet) return json({ error: 'sem dados das corretoras', warnings }, 502);
    return json({ ...s, ccy: 'EUR', warnings });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
