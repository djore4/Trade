// prepost.ts — preço fora da sessão regular (pré-mercado / after-hours) das ações dos EUA, via chart do Yahoo.
// A referência é sempre o último fecho regular (meta.regularMarketPrice fora da sessão), ou seja:
//   pré-mercado  → variação face ao fecho de ontem (o gap que vai abrir)
//   after-hours  → variação face ao fecho de hoje
// As bolsas europeias não têm negociação fora de horas no Yahoo: devolvem phase 'closed'/'regular' sem pct útil.
export type Ext = { phase: 'pre' | 'regular' | 'post' | 'closed'; price: number; ref: number; pct: number; t: number };

export async function extQuote(sym: string): Promise<Ext | null> {
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=1m&includePrePost=true`,
      { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradeDesk/1.0)' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const res = (await r.json())?.chart?.result?.[0];
    const meta = res?.meta ?? {}, ts: number[] = res?.timestamp ?? [], cl: (number | null)[] = res?.indicators?.quote?.[0]?.close ?? [];
    let i = ts.length - 1;
    while (i >= 0 && !(typeof cl[i] === 'number' && cl[i]! > 0)) i--;
    const ref = Number(meta.regularMarketPrice);
    if (i < 0 || !(ref > 0)) return null;
    const t = ts[i], price = cl[i]!, P = meta.currentTradingPeriod ?? {};
    const inP = (p: { start?: number; end?: number } | undefined) => !!p && t >= Number(p.start) && t < Number(p.end);
    const phase = inP(P.pre) ? 'pre' : inP(P.regular) ? 'regular' : inP(P.post) ? 'post' : 'closed';
    // vela velha (> 30 min) não conta como preço "ao vivo"
    const live = Date.now() / 1000 - t < 1800;
    return { phase: live ? phase : 'closed', price, ref, pct: (price / ref - 1) * 100, t };
  } catch (_e) { return null; }
}

// Símbolo Yahoo → bolsa (as mesmas chaves de markets.js). Sem sufixo = EUA.
export function yahooExchange(sym: string): string | null {
  const s = String(sym || '').toUpperCase();
  if (/^[A-Z0-9\-]{1,10}$/.test(s)) return 'us';
  const m = s.match(/\.([A-Z]{1,2})$/);
  return m ? ({ DE: 'xetra', L: 'lse', PA: 'euronext', AS: 'euronext', MI: 'milan' } as Record<string, string>)[m[1]] ?? null : null;
}
