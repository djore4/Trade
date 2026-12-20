// cs-universe — Asset Universe Engine, níveis 1 e 2 (disparado por pg_cron de 6 em 6 h).
//  - atualiza o catálogo de perpétuos USDT da Bybit (cs_instrument_catalog): novos, mudanças de estado, retirados;
//  - grava um snapshot de liquidez/custo de cada contrato (cs_universe_snapshots), sem sobrescrever os anteriores.
// Só dados públicos; não toca em ordens nem no cs-bot. A elegibilidade (nível 3) fica em cs_universe, por versão.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { guard } from '../_shared/auth.ts';
import { catalogFrom, DEPTH_TOP, depthUsd, snapshotFrom, vanished } from '../_shared/cs-universe.ts';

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  const t0 = Date.now(), at = new Date(Math.floor(t0 / 60_000) * 60_000).toISOString();
  try {
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    // 1) descoberta
    const inst: any[] = []; let cursor = '';
    for (let p = 0; p < 10; p++) {
      const r = await pub(`/v5/market/instruments-info?category=linear&limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      inst.push(...(r?.list ?? [])); cursor = r?.nextPageCursor ?? ''; if (!cursor) break;
    }
    const cat = catalogFrom(inst, t0);
    if (cat.length < 50) throw new Error(`catálogo suspeito: só ${cat.length} contratos`);
    const { data: prev, error: pe } = await supa.from('cs_instrument_catalog').select('symbol,state,status');
    if (pe) throw new Error(`catálogo: ${pe.message}`);
    const before = new Map((prev ?? []).map((p: any) => [p.symbol, p]));
    const nowIso = new Date(t0).toISOString();
    const rows = cat.map((c) => {
      const p: any = before.get(c.symbol);
      return { ...c, last_seen_at: nowIso, updated_at: nowIso, ...(p && p.state !== c.state ? { status_changed_at: nowIso } : {}) };
    });
    const added = cat.filter((c) => !before.has(c.symbol)).map((c) => c.symbol);
    const changed = rows.filter((r: any) => r.status_changed_at && before.has(r.symbol)).map((r) => `${r.symbol}:${(before.get(r.symbol) as any).state}→${r.state}`);
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supa.from('cs_instrument_catalog').upsert(rows.slice(i, i + 500), { onConflict: 'symbol' });
      if (error) throw new Error(`catálogo upsert: ${error.message}`);
    }
    const gone = vanished((prev ?? []) as any[], cat);
    if (gone.length) {
      const { error } = await supa.from('cs_instrument_catalog').update({ state: 'retirado', status_changed_at: nowIso, updated_at: nowIso }).in('symbol', gone);
      if (error) throw new Error(`catálogo retirados: ${error.message}`);
    }

    // 2) snapshot
    const known = new Set(cat.map((c) => c.symbol));
    const tick = ((await pub('/v5/market/tickers?category=linear'))?.list ?? []).filter((t: any) => known.has(t.symbol));
    const snaps = tick.map((t: any) => snapshotFrom(t, at));
    const top = snaps.filter((s: any) => s.turnover_24h).sort((a: any, b: any) => b.turnover_24h - a.turnover_24h).slice(0, DEPTH_TOP);
    let depthFail = 0;
    for (let i = 0; i < top.length; i += 6) {
      await Promise.all(top.slice(i, i + 6).map(async (s: any) => {
        try {
          const ob = await pub(`/v5/market/orderbook?category=linear&symbol=${s.symbol}&limit=200`);
          s.depth_05_usd = depthUsd(ob, 0.5); s.depth_1_usd = depthUsd(ob, 1);
        } catch (_e) { depthFail++; }
      }));
    }
    for (let i = 0; i < snaps.length; i += 500) {
      const { error } = await supa.from('cs_universe_snapshots').upsert(snaps.slice(i, i + 500), { onConflict: 'snapshot_at,symbol', ignoreDuplicates: true });
      if (error) throw new Error(`snapshots: ${error.message}`);
    }
    return json({ ok: true, at, catalog: cat.length, added: added.length, addedSample: added.slice(0, 20), changed, retired: gone, snapshots: snaps.length, depth: top.length - depthFail, depthFail, ms: Date.now() - t0 });
  } catch (e) {
    return json({ ok: false, error: (e as Error).message, ms: Date.now() - t0 }, 500);
  }
});
