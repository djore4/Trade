// am-alerts — API dos alertas do Asset Manager (chamada do browser com a publishable key).
// POST { action, ... }:
//   config                         -> { vapidPublic }
//   subscribe | unsubscribe        { subscription }   (Web Push deste dispositivo)
//   list                           -> { alerts, subscribers }
//   create { alert }               alert: { kind: 'price'|'liq', source: 'bybit'|'yahoo', symbol, label?, op?, level, repeat? }
//   rsi_sync { items:[{source,symbol,label}], level? }  alertas de sobrevenda (RSI diário) = ativos detidos; remove os que já não estão
//   delete { id } | rearm { id }
//   test                           -> envia uma notificação de teste a todos os dispositivos
//   ext { symbols }                -> { quotes: { SYM: {phase, price, ref, pct, t} } }  pré-mercado/after-hours (Yahoo, EUA)
//   list devolve também premkt: últimos avisos de pré-abertura (am_settings 'premkt')
// Usa a service role (tabelas am_* fechadas). Não devolve segredos (só a chave pública VAPID).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { guard } from '../_shared/auth.ts';
import { extQuote } from '../_shared/prepost.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const MAX_ACTIVE = 50;
const SYMBOL_RE = /^[A-Z0-9.=^\-]{1,24}$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');

    if (action === 'config') {
      const { data } = await supa.from('cs_config').select('vapid_public').eq('id', 1).maybeSingle();
      if (!data?.vapid_public) return json({ error: 'chaves VAPID nao configuradas' }, 500);
      return json({ vapidPublic: data.vapid_public });
    }

    if (action === 'subscribe' || action === 'unsubscribe') {
      const sub = body?.subscription, endpoint = sub?.endpoint;
      if (typeof endpoint !== 'string' || !endpoint.startsWith('https://')) return json({ error: 'subscription.endpoint invalido' }, 400);
      if (action === 'unsubscribe') { await supa.from('am_push_subs').delete().eq('endpoint', endpoint); return json({ ok: true }); }
      const p256dh = sub?.keys?.p256dh, auth = sub?.keys?.auth;
      if (!p256dh || !auth) return json({ error: 'subscription.keys em falta' }, 400);
      const { error } = await supa.from('am_push_subs').upsert({
        endpoint, p256dh, auth, ua: String(req.headers.get('user-agent') || '').slice(0, 300), last_ok: new Date().toISOString(), fail_count: 0,
      }, { onConflict: 'endpoint' });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    if (action === 'list') {
      const { data, error } = await supa.from('am_alerts').select('*').order('created_at', { ascending: false }).limit(100);
      if (error) return json({ error: error.message }, 400);
      const { count } = await supa.from('am_push_subs').select('endpoint', { count: 'exact', head: true });
      const { data: pm } = await supa.from('am_settings').select('value').eq('key', 'premkt').maybeSingle();
      return json({ alerts: data, subscribers: count ?? 0, premkt: (pm?.value as { last?: unknown[] } | null)?.last ?? [] });
    }

    if (action === 'ext') {
      const syms = [...new Set((Array.isArray(body?.symbols) ? body.symbols : []).map((x: unknown) => String(x || '').trim().toUpperCase())
        .filter((x: string) => SYMBOL_RE.test(x)))].slice(0, 30) as string[];
      const q = await Promise.all(syms.map(async (x) => [x, await extQuote(x)] as const));
      return json({ quotes: Object.fromEntries(q.filter(([, v]) => v)) });
    }

    if (action === 'create') {
      const a = body?.alert ?? {};
      const kind = a.kind, source = a.source, symbol = String(a.symbol || '').trim().toUpperCase(), level = Number(a.level);
      if (kind !== 'price' && kind !== 'liq') return json({ error: 'kind invalido' }, 400);
      if (source !== 'bybit' && source !== 'yahoo') return json({ error: 'source invalido' }, 400);
      if (!SYMBOL_RE.test(symbol)) return json({ error: 'simbolo invalido' }, 400);
      if (!(level > 0) || !isFinite(level)) return json({ error: 'nivel invalido' }, 400);
      if (kind === 'price' && a.op !== 'above' && a.op !== 'below') return json({ error: 'op invalido' }, 400);
      if (kind === 'liq' && (source !== 'bybit' || level >= 100)) return json({ error: 'alerta de liquidacao so para Bybit, nivel em % (<100)' }, 400);
      const { count } = await supa.from('am_alerts').select('id', { count: 'exact', head: true }).eq('active', true);
      if ((count ?? 0) >= MAX_ACTIVE) return json({ error: `maximo de ${MAX_ACTIVE} alertas ativos` }, 400);
      const row = { kind, source, symbol, label: String(a.label || symbol).slice(0, 40), op: kind === 'price' ? a.op : null, level, repeat: !!a.repeat };
      const { data, error } = await supa.from('am_alerts').insert(row).select().single();
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true, alert: data });
    }

    if (action === 'rsi_sync') {
      const level = Number(body?.level ?? 30);
      if (!(level > 0 && level < 50)) return json({ error: 'nivel invalido' }, 400);
      const raw = Array.isArray(body?.items) ? body.items.slice(0, 40) : [];
      const items = new Map<string, { source: string; symbol: string; label: string }>();
      for (const it of raw) {
        const source = it?.source, symbol = String(it?.symbol || '').trim().toUpperCase();
        if ((source !== 'bybit' && source !== 'yahoo') || !SYMBOL_RE.test(symbol)) continue;
        items.set(`${source}|${symbol}`, { source, symbol, label: String(it?.label || symbol).slice(0, 40) });
      }
      const { data: cur, error } = await supa.from('am_alerts').select('id, source, symbol, label, level').eq('kind', 'rsi');
      if (error) return json({ error: error.message }, 400);
      const have = new Map((cur ?? []).map((a) => [`${a.source}|${a.symbol}`, a]));
      const del = (cur ?? []).filter((a) => !items.has(`${a.source}|${a.symbol}`)).map((a) => a.id);
      if (del.length) await supa.from('am_alerts').delete().in('id', del);
      const add = [...items].filter(([k]) => !have.has(k)).map(([, v]) => ({ kind: 'rsi', ...v, op: 'below', level, repeat: true }));
      if (add.length) { const { error: e2 } = await supa.from('am_alerts').insert(add); if (e2) return json({ error: e2.message }, 400); }
      for (const [k, v] of items) {
        const a = have.get(k);
        if (a && (a.label !== v.label || Number(a.level) !== level)) await supa.from('am_alerts').update({ label: v.label, level }).eq('id', a.id);
      }
      return json({ ok: true, added: add.length, removed: del.length, total: items.size });
    }

    if (action === 'delete' || action === 'rearm') {
      const id = Number(body?.id);
      if (!Number.isInteger(id)) return json({ error: 'id invalido' }, 400);
      if (action === 'delete') { await supa.from('am_alerts').delete().eq('id', id); return json({ ok: true }); }
      const { error } = await supa.from('am_alerts').update({ active: true, armed: true, triggered_at: null, trigger_value: null }).eq('id', id);
      return error ? json({ error: error.message }, 400) : json({ ok: true });
    }

    if (action === 'test') {
      const { data: cfg } = await supa.from('cs_config').select('vapid_public, vapid_private, vapid_subject').eq('id', 1).maybeSingle();
      if (!cfg?.vapid_public || !cfg?.vapid_private) return json({ error: 'chaves VAPID nao configuradas' }, 500);
      webpush.setVapidDetails(cfg.vapid_subject || 'mailto:alerts@assetmanager.local', cfg.vapid_public, cfg.vapid_private);
      const { data: subs } = await supa.from('am_push_subs').select('*');
      let sent = 0; const dead: string[] = [];
      await Promise.all((subs ?? []).map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ title: 'Asset Manager', body: 'Notificações ativas neste dispositivo ✓', data: { url: './#trade' } }));
          sent++;
        } catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) dead.push(s.endpoint); }
      }));
      if (dead.length) await supa.from('am_push_subs').delete().in('endpoint', dead);
      return json({ ok: true, sent, removed: dead.length });
    }

    return json({ error: 'action invalida' }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 400);
  }
});
