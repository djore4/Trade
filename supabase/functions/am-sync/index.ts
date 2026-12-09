// am-sync — dados da app sincronizados entre todos os dispositivos (watchlists, marcos do portefólio).
// POST { action, key, ... }:
//   get { key }               -> { data, rev }   (rev 0 e data null = ainda nada guardado)
//   put { key, data, rev }    -> grava se `rev` for a revisão atual: { ok: true, rev }
//                                senão devolve { conflict: true, data, rev } (o cliente junta e repete)
// Só chaves conhecidas, com validação própria. Usa a service role (tabela am_sync fechada).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { guard } from '../_shared/auth.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const MAX_BYTES = 200_000;
const SYM_RE = /^[A-Z0-9.=^\-]{1,24}$/;
const VALIDATORS: Record<string, (d: any) => string | null> = {
  watchlists(d) {
    if (!d || !Array.isArray(d.lists)) return 'data.lists invalido';
    if (d.lists.length > 30) return 'maximo de 30 listas';
    for (const l of d.lists) {
      if (!l || typeof l.id !== 'string' || typeof l.name !== 'string' || !Array.isArray(l.items)) return 'lista invalida';
      if (l.items.length > 300) return 'demasiados ativos numa lista';
      for (const it of l.items) {
        if ((it?.source !== 'bybit' && it?.source !== 'yahoo') || typeof it.symbol !== 'string' || !SYM_RE.test(it.symbol)) return 'ativo invalido';
      }
    }
    return null;
  },
  // marcos do portefólio (lib/milestones.js): { got: {id: ISO}, best, beArm, beFire, log: [...] }
  milestones(d) {
    if (!d || typeof d !== 'object' || !d.got || typeof d.got !== 'object') return 'data.got invalido';
    const keys = Object.keys(d.got);
    if (keys.length > 3000) return 'demasiados marcos';
    for (const k of keys) if (!/^(v|p|d|be):[0-9-]{1,12}$/.test(k) || typeof d.got[k] !== 'string') return 'marco invalido';
    if (typeof d.best !== 'number' || !isFinite(d.best)) return 'best invalido';
    for (const f of ['beArm', 'beFire']) if (d[f] != null && typeof d[f] !== 'string') return `${f} invalido`;
    if (!Array.isArray(d.log) || d.log.length > 40) return 'log invalido';
    return null;
  },
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || ''), key = String(body?.key || '');
    const validate = VALIDATORS[key];
    if (!validate) return json({ error: 'key invalida' }, 400);

    const { data: row, error } = await supa.from('am_sync').select('data, rev').eq('key', key).maybeSingle();
    if (error) return json({ error: error.message }, 400);
    const cur = { data: row?.data ?? null, rev: row?.rev ?? 0 };

    if (action === 'get') return json(cur);

    if (action === 'put') {
      const data = body?.data, rev = Number(body?.rev);
      const bad = validate(data) || (JSON.stringify(data).length > MAX_BYTES ? 'dados demasiado grandes' : null);
      if (bad) return json({ error: bad }, 400);
      if (!Number.isInteger(rev) || rev !== cur.rev) return json({ conflict: true, ...cur });
      const next = cur.rev + 1, now = new Date().toISOString();
      // grava só se ninguém gravou entretanto (rev igual); a 1.ª gravação cria a linha
      const q = row
        ? supa.from('am_sync').update({ data, rev: next, updated_at: now }).eq('key', key).eq('rev', cur.rev).select('rev')
        : supa.from('am_sync').insert({ key, data, rev: next, updated_at: now }).select('rev');
      const { data: done, error: e2 } = await q;
      if (e2 || !done?.length) {
        const { data: r2 } = await supa.from('am_sync').select('data, rev').eq('key', key).maybeSingle();
        return json({ conflict: true, data: r2?.data ?? null, rev: r2?.rev ?? 0 });
      }
      return json({ ok: true, rev: next });
    }

    return json({ error: 'action invalida' }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 400);
  }
});
