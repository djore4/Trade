// am-fills — compras e vendas da POSIÇÃO ATUAL de um ativo da Trading 212 (para marcar o DCA nos gráficos).
// POST { action: 't212', ticker, qty }  -> { ticker, fills: [{ t, side: 'buy'|'sell', qty, px }], complete, cached }
//   Percorre o histórico de ordens do ticker do mais recente para o mais antigo, desfazendo cada execução à quantidade
//   atual (`qty`), até a posição chegar a zero: só ficam as execuções desde que a posição atual foi aberta.
//   A T212 limita o histórico de ordens (~6 pedidos/min): páginas de 50 com pausa e cache de 1 h em pf_cache.
// POST { action: 'realized', ticker, since } -> { ticker, pnl, ccy, n, complete, cached }
//   PnL REALIZADO (moeda da conta, câmbio e comissões incluídos) das vendas do ticker desde `since` (ISO).
//   Usa fill.walletImpact.realisedProfitLoss; sem ele, vendas − compras (netValue) no período. Cache de 6 h.
// Aceita o formato novo da API (items[].order + items[].fill) e o antigo (campos planos).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { guard } from '../_shared/auth.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const num = (v: unknown) => { const n = Number(v); return isFinite(n) ? n : 0; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const TICKER_RE = /^[A-Za-z0-9._\-]{1,40}$/;
const TTL = 3600_000, MAX_PAGES = 6;

const t212Base = () => (Deno.env.get('T212_ENV') ?? 'live').toLowerCase() === 'demo' ? 'https://demo.trading212.com/api/v0' : 'https://live.trading212.com/api/v0';
function t212Headers() {
  const k = Deno.env.get('T212_API_KEY') ?? '', s = Deno.env.get('T212_API_SECRET') ?? '';
  return { Authorization: s ? 'Basic ' + btoa(`${k}:${s}`) : k };
}
// uma execução (ou null se a ordem não foi executada)
function parseFill(x: any): { t: number; side: 'buy' | 'sell'; qty: number; px: number } | null {
  const o = x?.order ?? x, f = x?.fill ?? null;
  const status = String(o?.status ?? '').toUpperCase();
  const rawQ = f ? num(f.quantity) : num(o?.filledQuantity ?? o?.filledValue ?? 0);
  const qty = Math.abs(rawQ);
  let px = f ? num(f.price) : num(o?.fillPrice);
  if (!(px > 0) && qty > 0) px = Math.abs(num(o?.fillCost)) / qty;
  const t = Date.parse(f?.filledAt ?? o?.dateExecuted ?? o?.filledAt ?? o?.dateModified ?? o?.createdAt ?? o?.dateCreated ?? '');
  if (!(qty > 0) || !(px > 0) || !t) return null;
  if (!f && status && !['FILLED', 'PARTIALLY_FILLED'].includes(status)) return null;
  const sideRaw = String(o?.side ?? '').toUpperCase();
  const side = sideRaw ? (sideRaw === 'SELL' ? 'sell' : 'buy') : (num(o?.quantity ?? o?.filledQuantity) < 0 ? 'sell' : 'buy');
  return { t, side, qty, px };
}

async function realized(body: any): Promise<Response> {
  const ticker = String(body?.ticker || ''), since = Date.parse(String(body?.since || ''));
  if (!TICKER_RE.test(ticker) || !since) return json({ error: 'ticker/since invalido' }, 400);
  if (!Deno.env.get('T212_API_KEY')) return json({ error: 'T212 nao configurada' }, 500);
  const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const K = `t212:realized:${ticker}:${new Date(since).toISOString().slice(0, 10)}`;
  const { data: c } = await supa.from('pf_cache').select('v,at').eq('k', K).maybeSingle();
  if (c?.v && Date.now() - Date.parse(c.at) < 6 * TTL && !body?.force) return json({ ticker, ...c.v, cached: true });
  const host = new URL(t212Base()).host;
  let next: string | null = `${t212Base()}/equity/history/orders?ticker=${encodeURIComponent(ticker)}&limit=50`;
  let rpl = 0, haveRpl = false, sells = 0, buys = 0, n = 0, ccy: string | null = null, complete = false, error: string | null = null;
  pages: for (let i = 0; i < MAX_PAGES && next; i++) {
    if (i) await sleep(10500);
    let r = await fetch(next, { headers: t212Headers(), signal: AbortSignal.timeout(15000) });
    if (r.status === 429) { await sleep(12000); r = await fetch(next, { headers: t212Headers(), signal: AbortSignal.timeout(15000) }); }
    if (!r.ok) { error = `T212 ${r.status}`; break; }
    const d = await r.json();
    for (const x of (d.items ?? []) as any[]) {
      const f = parseFill(x); if (!f) continue;
      if (f.t < since) { complete = true; break pages; }   // histórico vem do mais recente para o mais antigo
      const wi = x?.fill?.walletImpact ?? null;
      if (wi?.currency) ccy = String(wi.currency);
      const nv = Math.abs(num(wi?.netValue));
      if (f.side === 'sell') { n++; sells += nv; if (wi && wi.realisedProfitLoss != null) { haveRpl = true; rpl += num(wi.realisedProfitLoss); } }
      else buys += nv;
    }
    next = d.nextPagePath ? `https://${host}${d.nextPagePath}` : null;
  }
  if (!next && !error) complete = true;
  const pnl = haveRpl ? rpl : (sells > 0 && buys > 0 ? sells - buys : 0);
  const v = { pnl: Math.round(pnl * 100) / 100, ccy, n, complete, method: haveRpl ? 'realisedProfitLoss' : 'netValue', error };
  if (!error && complete) await supa.from('pf_cache').upsert({ k: K, v, at: new Date().toISOString() });
  return json({ ticker, ...v, cached: false });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    if (String(body?.action || '') === 'realized') return await realized(body);
    if (String(body?.action || '') !== 't212') return json({ error: 'action invalida' }, 400);
    const ticker = String(body?.ticker || ''), qty = num(body?.qty);
    if (!TICKER_RE.test(ticker)) return json({ error: 'ticker invalido' }, 400);
    if (!(qty > 0)) return json({ ticker, fills: [], complete: true });
    if (!Deno.env.get('T212_API_KEY')) return json({ error: 'T212 nao configurada' }, 500);

    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const K = `t212:fills:${ticker}`;
    const { data: c } = await supa.from('pf_cache').select('v,at').eq('k', K).maybeSingle();
    const tolQ = (q: number) => Math.max(1e-6, q * 1e-4);
    // cache válida se for recente e da mesma quantidade (comprar/vender muda a quantidade e obriga a recalcular)
    if (c?.v && Date.now() - Date.parse(c.at) < TTL && Math.abs(num(c.v.qty) - qty) <= tolQ(qty)) return json({ ticker, ...c.v, cached: true });

    const host = new URL(t212Base()).host;
    let next: string | null = `${t212Base()}/equity/history/orders?ticker=${encodeURIComponent(ticker)}&limit=50`;
    const out: { t: number; side: 'buy' | 'sell'; qty: number; px: number }[] = [];
    let need = qty, complete = false, error: string | null = null;
    pages: for (let i = 0; i < MAX_PAGES && next; i++) {
      if (i) await sleep(10500);
      let r = await fetch(next, { headers: t212Headers(), signal: AbortSignal.timeout(15000) });
      if (r.status === 429) { await sleep(12000); r = await fetch(next, { headers: t212Headers(), signal: AbortSignal.timeout(15000) }); }
      if (!r.ok) { error = `T212 ${r.status}`; break; }
      const d = await r.json();
      const list = ((d.items ?? []) as any[]).map(parseFill).filter(Boolean).sort((a, b) => b!.t - a!.t) as typeof out;
      for (const f of list) {
        const before = need - (f.side === 'buy' ? f.qty : -f.qty);   // quantidade ANTES desta execução
        if (before < -tolQ(qty)) { out.push({ ...f, qty: f.qty + before }); complete = true; break pages; }   // parte desta compra pertence a um ciclo anterior
        out.push(f); need = before;
        if (Math.abs(need) <= tolQ(qty)) { complete = true; break pages; }
      }
      next = d.nextPagePath ? `https://${host}${d.nextPagePath}` : null;
    }
    if (!next && !error) complete = true;   // chegou ao fim do histórico
    const v = { qty, fills: out.reverse(), complete, error };
    if (!error) await supa.from('pf_cache').upsert({ k: K, v, at: new Date().toISOString() });
    return json({ ticker, ...v, cached: false });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 400);
  }
});
