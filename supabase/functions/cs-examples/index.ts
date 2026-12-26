// cs-examples — exemplos de entradas marcados no simulador do Lab (tabela cs_examples).
// POST { action }:
//   list { limit? }   -> { examples } (mais recentes primeiro)
//   save { ex }       -> { id }   ex = { symbol, tf, tfs_seen, t_dec (ms), ref_px, side, order_type, entry, stop, tps, be, lev, tags, notes, blind, outcome, extra }
//                     extra = { mode: 'revelar'|'gerir'|'duelo', mgmt: { actions, plan_only }, zoom, levels, auto_levels, similar, duel_ai_id }
//   delete { id }     -> { ok }
// Só guarda o que o utilizador marcou e o resultado calculado no browser (lib/sim.js); não fala com a Bybit nem abre ordens.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { guard } from '../_shared/auth.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const TFS = new Set(['3', '5', '15', '60', '240', 'D']);
const SYMBOL_RE = /^[A-Z0-9]{2,20}USDT$/;
const fin = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown, n: number) => String(v ?? '').slice(0, n);

function clean(ex: any): Record<string, unknown> | string {
  if (!ex || typeof ex !== 'object') return 'ex em falta';
  const symbol = String(ex.symbol || '').toUpperCase();
  if (!SYMBOL_RE.test(symbol)) return 'symbol inválido';
  if (!TFS.has(String(ex.tf))) return 'tf inválido';
  if (ex.side !== 'long' && ex.side !== 'short') return 'side inválido';
  if (ex.order_type !== 'mercado' && ex.order_type !== 'limite') return 'order_type inválido';
  if (!fin(ex.t_dec) || ex.t_dec < 1.4e12 || ex.t_dec > Date.now() + 864e5) return 't_dec inválido';
  if (!fin(ex.ref_px) || ex.ref_px <= 0 || !fin(ex.stop) || ex.stop <= 0) return 'preços inválidos';
  if (ex.entry != null && (!fin(ex.entry) || ex.entry <= 0)) return 'entry inválido';
  const tps = Array.isArray(ex.tps) ? ex.tps.slice(0, 5).filter((t: any) => fin(t?.px) && fin(t?.frac)).map((t: any) => ({ px: t.px, frac: t.frac })) : [];
  if (!tps.length) return 'tps em falta';
  const obj = (v: unknown, max: number) => {
    if (!v || typeof v !== 'object') return null;
    const raw = JSON.stringify(v);
    return raw.length <= max ? JSON.parse(raw) : undefined;
  };
  const outcome = obj(ex.outcome, 16000), extra = obj(ex.extra, 20000);
  if (outcome === undefined || extra === undefined) return 'exemplo demasiado grande';
  return {
    symbol, tf: String(ex.tf), tfs_seen: (Array.isArray(ex.tfs_seen) ? ex.tfs_seen : []).map(String).filter((t: string) => TFS.has(t)).slice(0, 6),
    t_dec: new Date(ex.t_dec).toISOString(), ref_px: ex.ref_px, side: ex.side, order_type: ex.order_type,
    entry: ex.entry ?? null, stop: ex.stop, tps, be: !!ex.be, lev: fin(ex.lev) ? ex.lev : null,
    tags: (Array.isArray(ex.tags) ? ex.tags : []).map((t: unknown) => str(t, 40)).filter(Boolean).slice(0, 12),
    notes: str(ex.notes, 2000) || null, blind: ex.blind !== false, outcome, extra,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    if (action === 'list') {
      const limit = Math.min(500, Math.max(1, Number(body?.limit) || 200));
      const { data, error } = await supa.from('cs_examples').select('*').order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return json({ examples: data });
    }
    if (action === 'save') {
      const row = clean(body?.ex);
      if (typeof row === 'string') return json({ error: row }, 400);
      const { data, error } = await supa.from('cs_examples').insert(row).select('id').single();
      if (error) throw error;
      return json({ id: data.id });
    }
    if (action === 'delete') {
      const id = Number(body?.id);
      if (!Number.isInteger(id) || id <= 0) return json({ error: 'id inválido' }, 400);
      const { error } = await supa.from('cs_examples').delete().eq('id', id);
      if (error) throw error;
      return json({ ok: true });
    }
    return json({ error: 'action desconhecida' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
