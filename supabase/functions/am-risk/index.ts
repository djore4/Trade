// am-risk — gestor de risco e disciplina (conta principal da Bybit, perpétuos lineares). Só leitura: não abre nem fecha ordens.
// POST {} (cron a cada 5 min): lê posições, stops e trades fechados da semana, avalia as regras (_shared/risk.ts),
//   grava em am_risk_checks e envia push quando aparece uma violação nova. Regras em am_settings.risk_rules.
// Stop de uma posição: o stopLoss da posição; se não houver, a ordem condicional reduce-only do lado da perda mais afastada.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { guard } from '../_shared/auth.ts';
import { bybitGet } from '../_shared/bybit.ts';
import { bybitEquity, bybitMainKeys, bybitPositions, num, pushAll } from '../_shared/am-sources.ts';
import { type Closed, DEFAULT_RULES, evaluate, newViolations, type Position, type Rules, type Violation } from '../_shared/risk.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const now = Date.now();
  try {
    const keys = bybitMainKeys();
    if (!keys) return json({ error: 'sem chaves da Bybit' }, 400);
    const st = await supa.from('am_settings').select('value').eq('key', 'risk_rules').maybeSingle();
    const rules: Rules = { ...DEFAULT_RULES, ...(st.data?.value || {}) };

    const [eq, raw, stops] = await Promise.all([
      bybitEquity(keys).catch(() => null),
      bybitPositions(keys),
      bybitGet('/v5/order/realtime', 'category=linear&settleCoin=USDT&orderFilter=StopOrder&limit=50', keys).catch(() => null),
    ]);
    const cond = (stops?.retCode === 0 ? stops.result?.list ?? [] : []) as any[];
    const positions: Position[] = raw.map((p) => {
      const side = p.long ? 'long' : 'short';
      let stop: number | null = p.sl > 0 ? p.sl : null;
      if (stop == null) {
        const c = cond.filter((o) => o.symbol === p.symbol && (o.side === 'Sell') === p.long && num(o.triggerPrice) > 0 &&
          (o.reduceOnly || /StopLoss/.test(String(o.stopOrderType))) && (p.long ? num(o.triggerPrice) < p.mark : num(o.triggerPrice) > p.mark))
          .map((o) => num(o.triggerPrice));
        if (c.length) stop = p.long ? Math.min(...c) : Math.max(...c);
      }
      return { symbol: p.symbol, side, size: p.size, entry: p.avg, mark: p.mark, value: p.notional, stop, liq: p.liq || null, upnl: p.upl };
    });

    // trades fechados desde o início da semana (janela da Bybit: 7 dias)
    const closed: Closed[] = [];
    let cursor = '';
    for (let page = 0; page < 5; page++) {
      const q = `category=linear&startTime=${now - 7 * 86400000}&endTime=${now}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
      const d = await bybitGet('/v5/position/closed-pnl', q, keys);
      if (d?.retCode !== 0) throw new Error(`Bybit closed-pnl ${d?.retCode}: ${d?.retMsg}`);
      for (const x of d.result?.list ?? []) {
        closed.push({ symbol: String(x.symbol), side: x.side === 'Sell' ? 'long' : 'short', entry: num(x.avgEntryPrice), pnl: num(x.closedPnl), t: num(x.updatedTime) });
      }
      cursor = d.result?.nextPageCursor || '';
      if (!cursor) break;
    }

    const e = evaluate(rules, positions, closed, now, eq ? eq.equityUsd : null);
    const prev = await supa.from('am_risk_checks').select('violations').neq('status', 'erro').order('at', { ascending: false }).limit(1).maybeSingle();
    const fresh = newViolations((prev.data?.violations || []) as Violation[], e.violations);
    let pushed = 0;
    for (const v of fresh) {
      pushed += await pushAll(supa, webpush, v.level === 'bloqueio' ? '⛔ Gestor de risco: parar' : '⚠ Gestor de risco', v.text, './#bot');
    }
    const row = { at: new Date(now).toISOString(), status: e.status, equity: e.equity, lev: e.lev, open: e.open, day: e.day, week: e.week, streak: e.streak, violations: e.violations, rules, pushed };
    const ins = await supa.from('am_risk_checks').insert(row);
    if (ins.error) throw new Error(ins.error.message);
    await supa.from('am_risk_checks').delete().lt('at', new Date(now - 30 * 86400000).toISOString());
    return json({ ok: true, status: e.status, violations: e.violations.length, fresh: fresh.length, pushed, open: e.open.length });
  } catch (err) {
    const msg = String((err as Error)?.message || err);
    await supa.from('am_risk_checks').insert({ at: new Date(now).toISOString(), status: 'erro', error: msg });
    return json({ error: msg }, 400);
  }
});
