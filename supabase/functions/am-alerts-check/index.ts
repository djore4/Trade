// am-alerts-check — avalia os alertas ativos (cron de 1 em 1 minuto, via pg_net) e envia Web Push.
//  - price: Bybit (tickers lineares, 1 pedido) ou Yahoo (por símbolo) vs nivel acima/abaixo
//  - liq:   distancia % do mark a liquidacao (posicoes Bybit, pedido assinado com BYBIT_API_KEY/SECRET)
//  - rsi:   RSI(14) diário < level nos ativos detidos (de 15 em 15 min); re-arma quando volta a ≥ level + 5
//  - pré-abertura: 15 min antes da abertura de uma bolsa, se algum ativo detido nela já se mexe ≥ PREMKT_LVL% no
//    pré-mercado, um push com os maiores movimentos (uma vez por bolsa e por dia). Só EUA: as bolsas europeias não
//    têm preço fora de horas. Ativos = os mesmos que a app sincroniza para o RSI (kind='rsi', source='yahoo').
// Disparo unico por defeito; com repeat=true re-arma quando a condicao deixa de se verificar.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { guard } from '../_shared/auth.ts';
import { extQuote, yahooExchange } from '../_shared/prepost.ts';
import '../_shared/markets.js';
// deno-lint-ignore no-explicit-any
const AMK = (globalThis as any).AMK;
const PREMKT_LVL = 2, PREMKT_LEAD = 15 * 60000, PREMKT_EX = ['us'];
const pctTxt = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1).replace('.', ',')}%`;

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const fmtNum = (v: number) => v >= 100 ? v.toFixed(2) : v >= 1 ? v.toFixed(3) : v.toFixed(5);

async function hmacSign(message: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function bybitPositions(): Promise<Map<string, number>> {
  const apiKey = Deno.env.get('BYBIT_API_KEY') ?? '', secret = Deno.env.get('BYBIT_API_SECRET') ?? '';
  const dist = new Map<string, number>();
  if (!apiKey || !secret) return dist;
  for (const coin of ['USDT', 'USDC']) {
    const qs = `category=linear&settleCoin=${coin}`, ts = Date.now().toString(), rw = '5000';
    const sign = await hmacSign(`${ts}${apiKey}${rw}${qs}`, secret);
    const r = await fetch(`https://api.bybit.com/v5/position/list?${qs}`, {
      headers: { 'X-BAPI-API-KEY': apiKey, 'X-BAPI-SIGN': sign, 'X-BAPI-TIMESTAMP': ts, 'X-BAPI-RECV-WINDOW': rw }, signal: AbortSignal.timeout(8000),
    });
    const d = await r.json();
    if (d?.retCode !== 0) continue;
    for (const p of d.result?.list ?? []) {
      const mark = Number(p.markPrice), liq = Number(p.liqPrice);
      if (Number(p.size) > 0 && mark > 0 && liq > 0) dist.set(String(p.symbol), Math.abs(mark - liq) / mark * 100);
    }
  }
  return dist;
}
async function bybitTickers(): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  const r = await fetch('https://api.bybit.com/v5/market/tickers?category=linear', { signal: AbortSignal.timeout(8000) });
  const d = await r.json();
  for (const t of d?.result?.list ?? []) m.set(String(t.symbol), Number(t.lastPrice));
  return m;
}
async function yahooPrice(sym: string): Promise<number | null> {
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=1d`,
      { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradeDesk/1.0)' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const p = (await r.json())?.chart?.result?.[0]?.meta?.regularMarketPrice;
    return typeof p === 'number' && p > 0 ? p : null;
  } catch (_e) { return null; }
}

// RSI de Wilder (igual ao do gráfico da app); devolve o último valor
function rsiLast(v: number[], n = 14): number | null {
  if (v.length <= n) return null;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = v[i] - v[i - 1]; if (d >= 0) g += d; else l -= d; }
  g /= n; l /= n;
  for (let i = n + 1; i < v.length; i++) { const d = v[i] - v[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
// fechos diários (a vela de hoje conta com o preço atual)
async function dailyCloses(source: string, sym: string): Promise<number[] | null> {
  try {
    if (source === 'bybit') {
      const r = await fetch(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${encodeURIComponent(sym)}&interval=D&limit=200`, { signal: AbortSignal.timeout(8000) });
      const d = await r.json();
      const list = (d?.result?.list ?? []) as string[][];
      return list.map((k) => Number(k[4])).filter((x) => x > 0).reverse();
    }
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1y&interval=1d`,
      { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradeDesk/1.0)' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const res = (await r.json())?.chart?.result?.[0];
    const c = ((res?.indicators?.quote?.[0]?.close ?? []) as (number | null)[]).filter((x): x is number => typeof x === 'number' && x > 0);
    const live = res?.meta?.regularMarketPrice;
    if (c.length && typeof live === 'number' && live > 0) c[c.length - 1] = live;
    return c;
  } catch (_e) { return null; }
}

Deno.serve(async (req: Request) => {
  { const denied = await guard(req, {}); if (denied) return denied; }
  try {
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: alerts, error } = await supa.from('am_alerts').select('*').eq('active', true);
    if (error) return json({ error: error.message }, 500);
    if (!alerts?.length) return json({ checked: 0, triggered: 0 });

    // preços necessários (um pedido por fonte)
    const needBybit = alerts.some((a) => a.kind === 'price' && a.source === 'bybit');
    const needLiq = alerts.some((a) => a.kind === 'liq');
    const ySyms = [...new Set(alerts.filter((a) => a.kind === 'price' && a.source === 'yahoo').map((a) => a.symbol as string))];
    const [tick, dist, yprices] = await Promise.all([
      needBybit ? bybitTickers().catch(() => new Map<string, number>()) : Promise.resolve(new Map<string, number>()),
      needLiq ? bybitPositions().catch(() => new Map<string, number>()) : Promise.resolve(new Map<string, number>()),
      Promise.all(ySyms.map(async (s) => [s, await yahooPrice(s)] as const)),
    ]);
    const yp = new Map(yprices);
    // RSI diário: só de 15 em 15 min (o cron corre a cada minuto)
    const rsiTurn = new Date().getUTCMinutes() % 15 === 0;
    const rsiAlerts = rsiTurn ? alerts.filter((a) => a.kind === 'rsi') : [];
    const rsiVal = new Map<number, { rsi: number; px: number }>();
    await Promise.all(rsiAlerts.map(async (a) => {
      const c = await dailyCloses(a.source, a.symbol);
      const v = c && c.length > 30 ? rsiLast(c) : null;
      if (v != null && isFinite(v)) rsiVal.set(a.id, { rsi: v, px: c![c!.length - 1] });
    }));

    const fired: { a: any; value: number; px?: number }[] = [];
    for (const a of alerts) {
      if (a.kind === 'rsi') {
        const rv = rsiVal.get(a.id); if (!rv) continue;
        if (rv.rsi < Number(a.level) && a.armed) fired.push({ a, value: rv.rsi, px: rv.px });
        else if (rv.rsi >= Number(a.level) + 5 && !a.armed) await supa.from('am_alerts').update({ armed: true }).eq('id', a.id);
        continue;
      }
      const value = a.kind === 'liq' ? dist.get(a.symbol) : a.source === 'bybit' ? tick.get(a.symbol) : yp.get(a.symbol);
      if (value == null || !isFinite(value)) continue;
      const cond = a.kind === 'liq' ? value <= Number(a.level) : a.op === 'above' ? value >= Number(a.level) : value <= Number(a.level);
      if (cond && a.armed) fired.push({ a, value });
      else if (!cond && !a.armed && a.repeat) await supa.from('am_alerts').update({ armed: true }).eq('id', a.id);
    }

    // ── pré-abertura (uma vez por bolsa e dia, nos 15 min antes da abertura) ──
    const pre: { title: string; body: string }[] = [];
    const now = Date.now();
    const due = PREMKT_EX.filter((k) => { const s = AMK.status(k, now); return s.phase === 'pre' && s.at - now <= PREMKT_LEAD; });
    if (due.length) {
      const { data: row } = await supa.from('am_settings').select('value').eq('key', 'premkt').maybeSingle();
      const st = (row?.value ?? {}) as { sent?: Record<string, string>; last?: unknown[] };
      const sentDay = st.sent ?? {};
      let changed = false;
      for (const k of due) {
        const p = AMK.parts(now, AMK.EX[k].tz), day = `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
        if (sentDay[k] === day) continue;
        const held = alerts.filter((a) => a.kind === 'rsi' && a.source === 'yahoo' && yahooExchange(a.symbol) === k);
        if (!held.length) { sentDay[k] = day; changed = true; continue; }
        const q = await Promise.all(held.map(async (a) => ({ a, q: await extQuote(a.symbol) })));
        const ok = q.filter((x) => x.q && x.q.phase === 'pre');
        if (ok.length < Math.ceil(held.length / 2)) continue;          // dados insuficientes: tenta no minuto seguinte
        sentDay[k] = day; changed = true;
        const movers = ok.map((x) => ({ label: String(x.a.label || x.a.symbol), sym: x.a.symbol, pct: x.q!.pct }))
          .filter((m) => Math.abs(m.pct) >= PREMKT_LVL).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
        if (!movers.length) continue;
        const mins = Math.max(1, Math.round((AMK.status(k, now).at - now) / 60000));
        const top = movers.slice(0, 4).map((m) => `${m.label} ${pctTxt(m.pct)}`).join(' · ');
        pre.push({ title: `🔔 ${AMK.EX[k].name} abre em ${mins} min`, body: `Pré-mercado: ${top}${movers.length > 4 ? ` (+${movers.length - 4})` : ''}` });
        st.last = [{ at: new Date(now).toISOString(), ex: k, name: AMK.EX[k].name, movers: movers.slice(0, 8) }, ...(st.last ?? [])].slice(0, 10);
      }
      if (changed) await supa.from('am_settings').upsert({ key: 'premkt', value: { ...st, sent: sentDay }, updated_at: new Date().toISOString() });
    }

    let sent = 0;
    if (pre.length) {
      const { data: cfg } = await supa.from('cs_config').select('vapid_public, vapid_private, vapid_subject').eq('id', 1).maybeSingle();
      const { data: subs } = await supa.from('am_push_subs').select('*');
      if (cfg?.vapid_public && cfg?.vapid_private && subs?.length) {
        webpush.setVapidDetails(cfg.vapid_subject || 'mailto:alerts@assetmanager.local', cfg.vapid_public, cfg.vapid_private);
        for (const n of pre) {
          await Promise.all(subs.map(async (s) => {
            try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ ...n, data: { url: './#portfolio' } })); sent++; }
            catch (_e) { /* subscrições mortas são limpas no envio dos outros alertas */ }
          }));
        }
      }
    }
    if (fired.length) {
      const now = new Date().toISOString();
      for (const { a, value } of fired) {
        await supa.from('am_alerts').update({ triggered_at: now, trigger_value: value, armed: false, active: a.kind === 'rsi' || !!a.repeat }).eq('id', a.id);
      }
      const { data: cfg } = await supa.from('cs_config').select('vapid_public, vapid_private, vapid_subject').eq('id', 1).maybeSingle();
      const { data: subs } = await supa.from('am_push_subs').select('*');
      if (cfg?.vapid_public && cfg?.vapid_private && subs?.length) {
        webpush.setVapidDetails(cfg.vapid_subject || 'mailto:alerts@assetmanager.local', cfg.vapid_public, cfg.vapid_private);
        const dead: string[] = [];
        for (const { a, value, px } of fired) {
          const body = a.kind === 'rsi'
            ? `${a.label}: RSI diário ${value.toFixed(1)} (sobrevenda < ${Number(a.level)})${px ? ` · preço ${fmtNum(px)}` : ''}`
            : a.kind === 'liq'
            ? `${a.label}: a ${value.toFixed(1)}% da liquidação (limite ${Number(a.level)}%)`
            : `${a.label} ${a.op === 'above' ? 'subiu para' : 'desceu para'} ${fmtNum(value)} (alerta ${a.op === 'above' ? '≥' : '≤'} ${fmtNum(Number(a.level))})`;
          const payload = JSON.stringify({ title: a.kind === 'rsi' ? `📉 Sobrevenda · ${a.label}` : a.kind === 'liq' ? '⚠ Risco de liquidação' : `Alerta · ${a.label}`, body, data: { url: './#trade' } });
          await Promise.all(subs.map(async (s) => {
            try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload); sent++; }
            catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) dead.push(s.endpoint); }
          }));
        }
        if (dead.length) await supa.from('am_push_subs').delete().in('endpoint', [...new Set(dead)]);
      }
    }
    return json({ checked: alerts.length, triggered: fired.length, premarket: pre.length, sent });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
