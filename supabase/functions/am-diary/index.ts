// am-diary — DIÁRIO DE BORDO do trade atual (qualquer posição aberta na Bybit; por defeito APTUSDT): um resumo por dia, desde a abertura.
// POST { action: 'feed', symbol?: 'APTUSDT', narrate?: true }
//   -> { open, symbol, side, start, now, lev, liq, mark, avg, size, net, upl, realized, fees, funding, days[], notes[] }
//   days[] (do mais antigo para o mais recente; dia = dia civil de Lisboa):
//     { day, n, live, o, h, l, c, chg, btc, pnl, dpnl, pmin, pmax, size, avg, funding, fees, realized,
//       adds, reds, fills[{t,side,qty,px}], bars[[t,o,h,l,c,avg,pnl]], title?, body? }
// Início do trade e replay: último instante em que a posição esteve a zero, pelas execuções).
// Narrativa: cada dia COMPLETO é escrito uma vez pelo Claude (2–3 frases + título) e fica em am_diary; o dia em curso não é narrado.
// Se o trade mudar (novo início), as entradas antigas ficam na tabela mas não aparecem (chave inclui trade_start).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { guard } from '../_shared/auth.ts';
import { bybitGet } from '../_shared/bybit.ts';
import { bybitMainKeys, bybitPositions, num } from '../_shared/am-sources.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const HOUR = 3600000, DAY = 86400000, MAX_BACK_DAYS = 728;   // a Bybit guarda 2 anos de execuções (janelas de 7 dias)
const SYMBOL_RE = /^[A-Z0-9]{2,20}USDT?C?$/;

let dayFmt: Intl.DateTimeFormat | null = null;
function dayKey(t: number): string {
  try {
    dayFmt ??= new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' });
    return dayFmt.format(new Date(t));
  } catch (_e) { return new Date(t).toISOString().slice(0, 10); }
}
const r6 = (x: number) => Math.round(x * 1e6) / 1e6, r2 = (x: number) => Math.round(x * 100) / 100;

async function pages(path: string, base: string, keys: any, notes: string[], maxPages = 80): Promise<any[]> {
  const out: any[] = []; let cursor = '';
  for (let i = 0; i < maxPages; i++) {
    let d: any = null;
    for (let t = 0; t < 4; t++) { d = await bybitGet(path, `${base}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, keys); if (d?.retCode !== 10006) break; await new Promise((r) => setTimeout(r, 1200 * (t + 1))); }
    if (d?.retCode !== 0) { notes.push(`${path}: ${d?.retCode} ${d?.retMsg}`); break; }
    out.push(...(d.result?.list ?? []));
    cursor = d.result?.nextPageCursor ?? '';
    if (!cursor) break;
  }
  return out;
}

// Velas horárias públicas [from, to], paginadas em blocos de 1000 horas.
async function hourly(symbol: string, from: number, to: number, notes: string[]) {
  const out = new Map<number, { t: number; o: number; h: number; l: number; c: number }>();
  for (let s = Math.floor(from / HOUR) * HOUR; s <= to; s += 1000 * HOUR) {
    const e = Math.min(to, s + 1000 * HOUR - 1);
    try {
      const r = await fetch(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=60&start=${s}&end=${e}&limit=1000`, { signal: AbortSignal.timeout(9000) });
      for (const x of (await r.json())?.result?.list ?? []) {
        const t = num(x[0]); out.set(t, { t, o: num(x[1]), h: num(x[2]), l: num(x[3]), c: num(x[4]) });
      }
    } catch (er) { notes.push(`velas ${symbol}: ${(er as Error).message}`); }
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

const SYSTEM = `És o redator do diário de bordo de um trader particular português. Escreves em português de Portugal (PT-PT), com o tom sóbrio e preciso de um diário de bordo: o que aconteceu ao preço, o que o trader fez e o que isso significou para a posição.
Regras:
- Usa SÓ os factos fornecidos. Não inventes notícias, eventos externos, causas macro ou níveis técnicos que não estejam nos dados.
- Para cada dia: "title" com 3 a 6 palavras, sem emojis nem pontuação final; "body" com 2 a 3 frases, no máximo 60 palavras.
- Destaca o que distingue o dia: reforços/reduções (com preço), movimento do ativo face ao BTC, variação do resultado, funding relevante, pico ou fundo do trade.
- Dá continuidade à narrativa (podes referir dias anteriores), mas sem repetir fórmulas de abertura entre dias seguidos.
- Números: vírgula decimal, "USDT" para valores, % com uma casa. Não dês conselhos nem previsões.
- Responde APENAS com um array JSON: [{"day":"AAAA-MM-DD","title":"…","body":"…"}].`;

function factLine(d: any, side: string, coin: string): string {
  const f = (x: number, k = 2) => x.toFixed(k).replace('.', ',');
  const parts = [`${d.day} (dia ${d.n})`, `${coin} ${f(d.o, 4)}→${f(d.c, 4)} (${d.chg >= 0 ? '+' : ''}${f(d.chg, 1)}%; máx ${f(d.h, 4)}, mín ${f(d.l, 4)})`];
  if (d.btc != null) parts.push(`BTC ${d.btc >= 0 ? '+' : ''}${f(d.btc, 1)}%`);
  const fl = d.fills.map((x: any) => `${x.side === 'add' ? 'reforço' : 'redução'} ${f(x.qty, 1)} ${coin} a ${f(x.px, 4)}`).join(', ');
  parts.push(fl ? `operações: ${fl}` : 'sem operações');
  parts.push(`posição ${side} no fim: ${f(d.size, 1)} ${coin}, preço médio ${f(d.avg, 4)}`);
  parts.push(`resultado do dia ${d.dpnl >= 0 ? '+' : ''}${f(d.dpnl)} USDT; acumulado ${d.pnl >= 0 ? '+' : ''}${f(d.pnl)} USDT (intradiário entre ${f(d.pmin)} e ${f(d.pmax)})`);
  if (Math.abs(d.funding) >= 0.01) parts.push(`funding ${d.funding >= 0 ? '+' : ''}${f(d.funding)} USDT`);
  if (d.realized) parts.push(`realizado ${f(d.realized)} USDT`);
  if (d.ath) parts.push('melhor fecho do trade até aqui');
  if (d.atl) parts.push('pior fecho do trade até aqui');
  return parts.join('; ');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const keys = bybitMainKeys();
    if (!keys) return json({ error: 'credenciais Bybit não configuradas' }, 500);
    const body = await req.json().catch(() => ({}));
    const want = String(body?.symbol || 'APTUSDT').toUpperCase();
    if (!SYMBOL_RE.test(want)) return json({ error: 'símbolo inválido' }, 400);
    const notes: string[] = [];
    const p = (await bybitPositions(keys)).find((x) => x.symbol === want);
    if (!p) return json({ open: false, symbol: want });
    const signed = p.long ? p.size : -p.size, now = Date.now();

    // 1) início do trade
    const execs: any[] = [];
    let need = signed, startMs: number | null = null, startExecMs = 0, firstExec: any = null, qOpen = 0;
    const tol = Math.max(0.001, Math.abs(signed) * 1e-9);
    let scanErr = false;
    outer: for (let w = 0; w * 7 < MAX_BACK_DAYS; w++) {
      const end = now - w * 7 * DAY, start = end - 7 * DAY, n0 = notes.length;
      const list = (await pages('/v5/execution/list', `category=linear&endTime=${end}&limit=100&startTime=${start}&symbol=${want}`, keys, notes))
        .filter((e) => ['Trade', 'BustTrade', 'AdlTrade'].includes(String(e.execType))).sort((a, b) => num(b.execTime) - num(a.execTime));
      // execuções em falta (erro/limite da Bybit) dariam um início errado: parar e avisar
      if (notes.length > n0) { scanErr = true; break; }
      for (const e of list) {
        const q = num(e.execQty), s = e.side === 'Buy' ? 1 : -1;
        execs.push(e);
        need -= s * q;
        const crossed = need * signed < 0;
        if (Math.abs(need) <= tol || crossed) {
          startExecMs = num(e.execTime); startMs = startExecMs;
          if (crossed) { firstExec = e; qOpen = q - Math.abs(need); startMs = startExecMs + 5; }
          break outer;
        }
      }
    }
    if (startMs == null) return json({ open: true, symbol: want, start: null, days: [], notes: [...notes, scanErr ? 'histórico de execuções da Bybit incompleto: início não determinado' : 'início não encontrado nos últimos 2 anos (limite do histórico da Bybit)'] });

    // 2) replay: estados e eventos (reforço / redução) por ordem
    const asc = execs.filter((e) => num(e.execTime) >= startExecMs).sort((a, b) => num(a.execTime) - num(b.execTime));
    let size = 0, avg = 0, realized = 0, fees = 0;
    const states: { t: number; size: number; avg: number; realized: number; fees: number }[] = [];
    const events: { t: number; oid: string; side: 'add' | 'reduce'; qty: number; px: number; real: number; fee: number }[] = [];
    for (const e of asc) {
      const qFull = num(e.execQty), q = e === firstExec ? qOpen : qFull, pr = num(e.execPrice), s = e.side === 'Buy' ? 1 : -1;
      const fee = num(e.execFee) * (qFull > 0 ? q / qFull : 1);
      let real = 0, kind: 'add' | 'reduce';
      if (size === 0 || Math.sign(size) === s) { kind = 'add'; avg = (avg * Math.abs(size) + pr * q) / (Math.abs(size) + q); size += s * q; }
      else {
        kind = 'reduce';
        const c = Math.min(q, Math.abs(size));
        real = (pr - avg) * c * Math.sign(size); realized += real;
        size += s * q;
        if (Math.abs(size) <= tol) { size = 0; avg = 0; } else if (Math.sign(size) === s) avg = pr;
      }
      fees += fee;
      states.push({ t: num(e.execTime), size, avg, realized, fees });
      events.push({ t: num(e.execTime), oid: String(e.orderId || e.execId), side: kind, qty: q, px: pr, real, fee });
    }

    // 3) funding (livro da conta de trading)
    const settle: { t: number; v: number }[] = [];
    for (let s0 = startMs; s0 < now; s0 += 7 * DAY) {
      const e0 = Math.min(s0 + 7 * DAY - 1, now);
      for (const x of await pages('/v5/account/transaction-log', `accountType=UNIFIED&endTime=${e0}&limit=50&startTime=${s0}&type=SETTLEMENT`, keys, notes))
        if (String(x.symbol) === want) settle.push({ t: num(x.transactionTime), v: num(x.change) });
    }
    settle.sort((a, b) => a.t - b.t);
    const funding = settle.reduce((a, x) => a + x.v, 0);

    // 4) velas horárias do ativo e do BTC (contexto)
    const [bars, btc] = await Promise.all([hourly(want, startMs, now, notes), hourly('BTCUSDT', startMs - DAY, now, notes)]);
    const btcClose = new Map(btc.map((b) => [b.t, b.c]));

    // 5) agregação por dia (Lisboa)
    const days: any[] = []; let cur: any = null;
    let si = -1, fi = 0, fcum = 0, prevPnl = 0, prevBtc: number | null = null, lastBtc: number | null = null;
    for (const b of btc) if (b.t + HOUR <= startMs) prevBtc = b.c;
    for (const b of bars) {
      const tEnd = b.t + HOUR;
      while (si + 1 < states.length && states[si + 1].t < tEnd) si++;
      let fday = 0;
      while (fi < settle.length && settle[fi].t < tEnd) { fcum += settle[fi].v; fday += settle[fi].v; fi++; }
      const stt = si >= 0 ? states[si] : { size: 0, avg: 0, realized: 0, fees: 0 };
      const pnl = stt.realized - stt.fees + fcum + (stt.size !== 0 ? (b.c - stt.avg) * stt.size : 0);
      const k = dayKey(Math.max(b.t, startMs));
      if (!cur || cur.day !== k) {
        if (cur) { prevPnl = cur.pnl; prevBtc = lastBtc ?? prevBtc; }
        const firstPx = cur ? b.o : (asc[0] ? num(asc[0].execPrice) : b.o);
        cur = { day: k, n: days.length + 1, o: firstPx, h: b.h, l: b.l, c: b.c, pnl0: prevPnl, btc0: prevBtc, pmin: pnl, pmax: pnl, funding: 0, bars: [] };
        days.push(cur);
      }
      cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c;
      cur.pnl = pnl; cur.pmin = Math.min(cur.pmin, pnl); cur.pmax = Math.max(cur.pmax, pnl);
      cur.funding += fday; cur.size = Math.abs(stt.size); cur.avg = stt.avg;
      const bc = btcClose.get(b.t); if (bc) lastBtc = bc;
      cur.btc1 = lastBtc;
      cur.bars.push([b.t, r6(b.o), r6(b.h), r6(b.l), r6(b.c), r6(stt.avg), r2(pnl)]);
    }
    // a última hora (em curso) usa o preço de marca e o não realizado da Bybit, para bater com a posição
    const today = dayKey(now);
    let best = -Infinity, worst = Infinity;
    for (const d of days) {
      const evs = events.filter((e) => dayKey(e.t) === d.day);
      const byOrder = new Map<string, any>();
      for (const e of evs) {
        const g = byOrder.get(e.oid + e.side) ?? { t: e.t, side: e.side, qty: 0, val: 0 };
        g.qty += e.qty; g.val += e.qty * e.px; byOrder.set(e.oid + e.side, g);
      }
      d.fills = [...byOrder.values()].map((g) => ({ t: g.t, side: g.side, qty: r6(g.qty), px: r6(g.val / g.qty) })).sort((a, b) => a.t - b.t);
      d.adds = r6(evs.filter((e) => e.side === 'add').reduce((a, e) => a + e.qty, 0));
      d.reds = r6(evs.filter((e) => e.side === 'reduce').reduce((a, e) => a + e.qty, 0));
      d.realized = r2(evs.reduce((a, e) => a + e.real, 0));
      d.fees = r2(evs.reduce((a, e) => a + e.fee, 0));
      d.live = d.day === today;
      d.chg = d.o ? (d.c / d.o - 1) * 100 : 0;
      d.btc = d.btc0 && d.btc1 ? (d.btc1 / d.btc0 - 1) * 100 : null;
      d.dpnl = d.pnl - d.pnl0;
      if (!d.live) { if (d.pnl > best) { best = d.pnl; d.ath = true; } if (d.pnl < worst) { worst = d.pnl; d.atl = true; } }
      for (const k of ['o', 'h', 'l', 'c', 'avg', 'size']) d[k] = r6(d[k]);
      for (const k of ['pnl', 'dpnl', 'pmin', 'pmax', 'funding']) d[k] = r2(d[k]);
      d.chg = r2(d.chg); if (d.btc != null) d.btc = r2(d.btc);
      delete d.pnl0; delete d.btc0; delete d.btc1;
    }
    if (days.length && days[0].n === 1) days[0].ath = days[0].atl = false;   // o primeiro dia não é "recorde"

    const net = realized - fees + funding + p.upl;
    const tradeStart = new Date(startMs).toISOString();
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    // 6) narrativa: lê o que já existe; escreve os dias completos que faltam (uma chamada para todos)
    const { data: rows, error: eRead } = await supa.from('am_diary').select('day,title,body').eq('symbol', want).eq('trade_start', tradeStart);
    if (eRead) notes.push(`am_diary: ${eRead.message}`);
    const have = new Map((rows ?? []).map((r: any) => [String(r.day), r]));
    const side = p.long ? 'long' : 'short';
    const missing = days.filter((d) => !d.live && !have.has(d.day));
    const apiKey = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
    if (missing.length && body?.narrate !== false && apiKey && !eRead) {
      try {
        const batch = missing.slice(-40);
        const ctx = days.filter((d) => have.has(d.day)).slice(-3).map((d) => `${d.day}: ${have.get(d.day).title} — ${have.get(d.day).body}`);
        const L = [`Trade: ${side} ${want} (alavancagem ${p.lev}x), aberto a ${tradeStart}.`];
        if (ctx.length) L.push('Últimas entradas já escritas (continuidade):', ...ctx);
        L.push('Factos dos dias a escrever:', ...batch.map((d) => factLine(d, side, want.replace(/(USDT|USDC|PERP|USD)$/, ''))));
        const model = Deno.env.get('DIARY_MODEL') ?? Deno.env.get('BRIEF_MODEL') ?? 'claude-sonnet-5-5';
        const r = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST', signal: AbortSignal.timeout(100000),
          headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({ model, max_tokens: Math.min(8000, 400 + batch.length * 160), system: SYSTEM, messages: [{ role: 'user', content: L.join('\n') }] }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(`Anthropic ${r.status}: ${JSON.stringify(d).slice(0, 200)}`);
        const text = String(d?.content?.find((c: any) => c.type === 'text')?.text ?? '');
        const arr = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
        const ok = new Set(batch.map((x) => x.day));
        const ins = (Array.isArray(arr) ? arr : []).filter((x: any) => ok.has(String(x?.day)) && x.title && x.body).map((x: any) => {
          const dd = batch.find((y) => y.day === x.day)!;
          return { symbol: want, trade_start: tradeStart, day: String(x.day), title: String(x.title).slice(0, 80), body: String(x.body).slice(0, 600), model,
            facts: { chg: dd.chg, btc: dd.btc, pnl: dd.pnl, dpnl: dd.dpnl, size: dd.size, avg: dd.avg, fills: dd.fills.length } };
        });
        if (ins.length) {
          const { error } = await supa.from('am_diary').upsert(ins, { onConflict: 'symbol,trade_start,day' });
          if (error) notes.push(`am_diary: ${error.message}`); else for (const x of ins) have.set(x.day, x);
        }
      } catch (er) { notes.push(`narrativa: ${(er as Error).message}`); }
    } else if (missing.length && !apiKey) notes.push('ANTHROPIC_API_KEY em falta: narrativa automática desligada');
    for (const d of days) { const r = have.get(d.day); if (r) { d.title = r.title; d.body = r.body; } }

    return json({ open: true, symbol: want, side, start: tradeStart, now, lev: p.lev, liq: p.liq, mark: p.mark, avg: p.avg, size: p.size, sl: p.sl,
      upl: p.upl, realized, fees, funding, net, fills: asc.length, days, notes });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
