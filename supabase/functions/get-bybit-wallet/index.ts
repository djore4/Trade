import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { guard } from '../_shared/auth.ts';
import '../_shared/spot.js';

// deno-lint-ignore no-explicit-any
const AMC = (globalThis as any).AMC;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
};

async function hmacSign(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(signature))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

async function bybitRequest(path: string, query: string, apiKey: string, apiSecret: string) {
  const timestamp = Date.now().toString();
  const recvWindow = '5000';
  const signStr = `${timestamp}${apiKey}${recvWindow}${query}`;
  const signature = await hmacSign(signStr, apiSecret);
  const response = await fetch(`https://api.bybit.com${path}?${query}`, {
    headers: {
      'X-BAPI-API-KEY': apiKey,
      'X-BAPI-SIGN': signature,
      'X-BAPI-TIMESTAMP': timestamp,
      'X-BAPI-RECV-WINDOW': recvWindow,
    },
  });
  return response.json();
}

// Custo das moedas spot em carteira: { <moeda>: { qty, cost (USD), known (0..1), complete, at } }.
// A Bybit não dá o custo médio e só devolve execuções em janelas de 7 dias: percorre-as para trás até a quantidade atual ficar
// explicada (no máximo 1 ano). Guardado em pf_cache: só recalcula quando a quantidade muda (ou 1x/dia se ficou incompleto).
// Nunca trava a resposta da carteira: em erro devolve o que houver e o motivo em spotCostError.
const DAY = 86400_000, WEEK = 7 * DAY, MAX_WEEKS = 52, CK = 'bybit:spotcost';
// deno-lint-ignore no-explicit-any
async function spotCosts(wallet: any, apiKey: string, apiSecret: string): Promise<{ costs: Record<string, any>; error: string | null }> {
  // deno-lint-ignore no-explicit-any
  const costs: Record<string, any> = {};
  try {
    // deno-lint-ignore no-explicit-any
    const held = AMC.spotHoldings(wallet) as any[];
    if (!held.length) return { costs, error: null };
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: row } = await supa.from('pf_cache').select('v').eq('k', CK).maybeSingle();
    const old = row?.v ?? {}, now = Date.now();
    const fresh = held.filter((h) => {
      const c = old[h.coin];
      if (c && Math.abs(c.qty - h.qty) <= h.qty * 1e-3 && (c.complete || now - c.at < DAY)) { costs[h.coin] = c; return false; }
      return true;
    });
    if (!fresh.length) return { costs, error: null };

    // deno-lint-ignore no-explicit-any
    const execs: any[] = [], stop = now + 12_000;
    const week = async (w: number) => {
      const end = now - w * WEEK, start = end - WEEK + 1;
      let cursor = '';
      for (let page = 0; page < 10; page++) {
        const d = await bybitRequest('/v5/execution/list', `category=spot&endTime=${end}&limit=100&startTime=${start}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, apiKey, apiSecret);
        if (d?.retCode !== 0) throw new Error(`Bybit ${d?.retCode}: ${d?.retMsg}`);
        execs.push(...(d.result?.list ?? []));
        cursor = d.result?.nextPageCursor ?? '';
        if (!cursor || !(d.result?.list ?? []).length) return;
      }
    };
    // deno-lint-ignore no-explicit-any
    const solve = () => fresh.map((h) => [h, AMC.spotCost(execs, h.coin, h.qty)] as [any, any]);
    let done = solve(), timedOut = false;
    for (let w = 0; w < MAX_WEEKS && !done.every(([, c]) => c.complete); w += 4) {
      if (Date.now() > stop) { timedOut = true; break; }
      await Promise.all([0, 1, 2, 3].map((i) => week(w + i)));
      done = solve();
    }
    done.forEach(([h, c]) => { costs[h.coin] = { ...c, qty: h.qty, at: now }; });
    if (!timedOut) await supa.from('pf_cache').upsert({ k: CK, v: costs, at: new Date(now).toISOString() });
    return { costs, error: null };
  } catch (e) {
    return { costs, error: String((e as Error)?.message ?? e) };
  }
}

// Secrets: BYBIT_API_KEY, BYBIT_API_SECRET
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  { const denied = await guard(req, corsHeaders); if (denied) return denied; }

  try {
    const apiKey = Deno.env.get('BYBIT_API_KEY') ?? '';
    const apiSecret = Deno.env.get('BYBIT_API_SECRET') ?? '';

    if (!apiKey || !apiSecret) {
      return new Response(JSON.stringify({ error: 'Credenciais Bybit nao configuradas.' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500,
      });
    }

    const balanceData = await bybitRequest('/v5/account/wallet-balance', 'accountType=UNIFIED', apiKey, apiSecret);
    const spot = await spotCosts(balanceData?.result?.list?.[0], apiKey, apiSecret);

    return new Response(JSON.stringify({
      balance: balanceData,
      spotCost: spot.costs,
      spotCostError: spot.error,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    });
  }
});
