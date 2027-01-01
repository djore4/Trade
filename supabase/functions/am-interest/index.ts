// am-interest — relatório de interesse e novos entrantes em cripto. Descreve o presente; não prevê.
//  - POST { collect: true, days?: N }  (pg_cron, diário): recolhe as fontes públicas, calcula o relatório de ontem e
//    envia Web Push só quando o estado muda e se mantém 2 relatórios seguidos;
//  - GET: último relatório + histórico para a app.
// X, YouTube e seguidores entram pela tarefa semanal (LunarCrush) através de am_interest_put.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { guard } from '../_shared/auth.ts';
import '../_shared/interest.js';
// deno-lint-ignore-file no-explicit-any
const AMI = (globalThis as any).AMI;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const UA = 'AttentionIndexResearch/0.1 (generic research client)', DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Row = { metric: string; day: string; value: number };

async function get(url: string, tries = 3): Promise<string> {
  for (let a = 1; ; a++) {
    let st = 0, ra = 0;
    try { const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) }); st = r.status; ra = Number(r.headers.get('retry-after')) || 0; if (r.ok) return await r.text(); await r.body?.cancel(); } catch (_e) { /* tenta outra vez */ }
    if (a >= tries || (st >= 400 && st < 429)) throw new Error(`${new URL(url).hostname}: ${st || 'sem resposta'}`);
    await sleep(Math.min(Math.max(ra * 1000, (st === 429 ? 8000 : 3000) * a), 30000));
  }
}

const WB = [['en', 'Bitcoin'], ['es', 'Bitcoin'], ['pt', 'Bitcoin'], ['de', 'Bitcoin'], ['fr', 'Bitcoin'], ['it', 'Bitcoin'], ['tr', 'Bitcoin'], ['ru', 'Биткойн'], ['ja', 'ビットコイン']];
const WT = [['en', 'Cryptocurrency'], ['en', 'Coinbase'], ['en', 'Blockchain'], ['en', 'Ethereum']];
// Soma das leituras; só conta os dias em que todos os artigos têm dados
async function wiki(metric: string, arts: string[][], days: number): Promise<Row[]> {
  const sum = new Map<string, { v: number; n: number }>(), c = (t: number) => iso(t).replaceAll('-', '') + '00';
  for (const [l, a] of arts) {
    const d = JSON.parse(await get(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${l}.wikipedia/all-access/user/${encodeURIComponent(a)}/daily/${c(Date.now() - days * DAY)}/${c(Date.now() - DAY)}`, 4));
    for (const x of d.items ?? []) { const k = `${x.timestamp.slice(0, 4)}-${x.timestamp.slice(4, 6)}-${x.timestamp.slice(6, 8)}`, s = sum.get(k) ?? { v: 0, n: 0 }; s.v += x.views; s.n++; sum.set(k, s); }
    await sleep(1500);   // a Wikipedia recusa (429) rajadas de ~10 pedidos
  }
  return [...sum].filter(([, s]) => s.n === arts.length).map(([day, s]) => ({ metric, day, value: s.v }));
}
async function btc(days: number): Promise<Row[]> {
  const out: Row[] = [];
  for (let e = Date.now() - DAY, left = days; left > 0; left -= 290, e -= 290 * DAY) {
    const d = JSON.parse(await get(`https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400&start=${iso(e - (Math.min(left, 290) - 1) * DAY)}&end=${iso(e)}`));
    for (const k of d) out.push({ metric: 'btc', day: iso(k[0] * 1000), value: k[4] });
  }
  return out;
}
async function stable(days: number): Promise<Row[]> {
  const d = JSON.parse(await get('https://stablecoins.llama.fi/stablecoincharts/all'));
  return d.slice(-days).map((x: any) => ({ metric: 'stable', day: iso(Number(x.date) * 1000), value: Number(x.totalCirculatingUSD?.peggedUSD) }));
}
async function wallets(days: number): Promise<Row[]> {
  const out: Row[] = [];
  for (const a of ['btc', 'eth']) {
    const d = JSON.parse(await get(`https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=${a}&metrics=AdrBalCnt&frequency=1d&start_time=${iso(Date.now() - days * DAY)}&page_size=10000`));
    for (const x of d.data ?? []) out.push({ metric: `wal_${a}`, day: x.time.slice(0, 10), value: Number(x.AdrBalCnt) });
  }
  return out;
}
async function ranks(): Promise<Row[]> {
  const out: Row[] = [];
  for (const s of ['coinbase', 'binance', 'coinmarketcap', 'coingecko']) {
    const d = JSON.parse(await get(`https://tranco-list.eu/api/ranks/domain/${s}.com`));
    for (const x of d.ranks ?? []) out.push({ metric: `rank_${s}`, day: x.date, value: Number(x.rank) });
    await sleep(1100);   // limite do serviço: 1 pedido/s
  }
  return out;
}
// Posição hoje no top 100 grátis de Finanças; 101 = fora do top
async function apps(): Promise<Row[]> {
  const out: Row[] = [], day = iso(Date.now());
  for (const g of ['us', 'pt']) {
    const e = JSON.parse(await get(`https://itunes.apple.com/${g}/rss/topfreeapplications/limit=100/genre=6015/json`)).feed?.entry ?? [];
    if (e.length < 50) throw new Error(`App Store ${g}: lista curta (${e.length})`);
    for (const a of ['coinbase', 'binance', 'kraken']) { const i = e.findIndex((x: any) => String(x['im:name']?.label ?? '').toLowerCase().includes(a)); out.push({ metric: `app_${g}_${a}`, day, value: i < 0 ? 101 : i + 1 }); }
  }
  return out;
}
const CRY = /bitcoin|crypto|cripto|\bbtc\b|ethereum|coinbase|binance|dogecoin|solana|\bxrp\b|memecoin/i;
async function trending(): Promise<Record<string, string[]>> {
  const o: Record<string, string[]> = {};
  for (const g of ['US', 'GB', 'PT', 'BR']) { const t = [...(await get(`https://trends.google.com/trending/rss?geo=${g}`)).matchAll(/<title>([^<]+)<\/title>/g)].map((m) => m[1]).slice(1); o[g] = t.filter((x) => CRY.test(x)); }
  return o;
}

async function push(supa: any, title: string, body: string): Promise<number> {
  const { data: cfg } = await supa.from('cs_config').select('vapid_public, vapid_private, vapid_subject').eq('id', 1).maybeSingle();
  const { data: subs } = await supa.from('am_push_subs').select('*');
  if (!cfg?.vapid_public || !cfg?.vapid_private || !subs?.length) return 0;
  webpush.setVapidDetails(cfg.vapid_subject || 'mailto:alerts@assetmanager.local', cfg.vapid_public, cfg.vapid_private);
  let sent = 0;
  await Promise.all(subs.map(async (s: any) => { try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title, body, data: { url: './#portfolio' } })); sent++; } catch (_e) { /* subscrições mortas são limpas no am-alerts-check */ } }));
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  try {
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    if (!b.collect) {
      const [a, h] = await Promise.all([
        supa.from('am_interest_reports').select('day, report').order('day', { ascending: false }).limit(1).maybeSingle(),
        supa.from('am_interest_reports').select('day, state, score, seg:report->entrants->people->day, wb:report->metrics->wb->v, btc:report->btc->px').order('day', { ascending: false }).limit(1000),
      ]);
      if (a.error || h.error) throw new Error((a.error ?? h.error)!.message);
      return json({ report: a.data?.report ?? null, hist: (h.data ?? []).reverse() });
    }
    const days = Math.min(Math.max(Number(b.days) || 12, 5), 500), errors: string[] = [], counts: Record<string, number> = {};
    const jobs: [string, () => Promise<Row[]>][] = [['wb', () => wiki('wb', WB, days)], ['btc', () => btc(days)], ['stable', () => stable(days)], ['wallets', () => wallets(days)], ['ranks', ranks], ['apps', apps]];
    let trend: Record<string, string[]> | null = null;
    const res = await Promise.allSettled([...jobs.map(([, f]) => f()), trending().then((t) => { trend = t; return [] as Row[]; })]);
    // o segundo grupo da Wikipedia só depois do primeiro: um pedido de cada vez
    const wt = await Promise.allSettled([wiki('wt', WT, days)]);
    const names = [...jobs.map(([n]) => n), 'trending', 'wt'];
    for (const [i, r] of [...res, ...wt].entries()) {
      if (r.status === 'rejected') { errors.push(`${names[i]}: ${String(r.reason?.message ?? r.reason)}`); continue; }
      const rows = r.value.filter((x) => Number.isFinite(x.value) && x.value > 0); counts[names[i]] = rows.length;
      for (let k = 0; k < rows.length; k += 500) { const { error } = await supa.from('am_interest').upsert(rows.slice(k, k + 500), { onConflict: 'metric,day' }); if (error) { errors.push(`${names[i]}: ${error.message}`); break; } }
    }
    const end = iso(Date.now() - DAY);
    const { data: S, error } = await supa.rpc('am_interest_series', { p_from: iso(Date.now() - 440 * DAY) });
    if (error) throw new Error(error.message);
    const r = AMI.report(S, end); if (!r) throw new Error('sem séries');
    const last = (m: string) => { const p = (S[m] ?? []) as [string, number][]; return p.length ? { now: p[p.length - 1][1], first: p[Math.max(0, p.length - 31)][1], from: p[Math.max(0, p.length - 31)][0] } : null; };
    r.comment = AMI.comment(r); r.trending = trend; r.errors = errors;
    r.use = Object.fromEntries(['app_us_coinbase', 'app_pt_coinbase', 'app_pt_binance', 'app_pt_kraken', 'rank_coinbase', 'rank_binance', 'rank_coinmarketcap', 'rank_coingecko'].map((m) => [m, last(m)]));
    { const { error: e } = await supa.from('am_interest_reports').upsert({ day: end, state: r.state, score: r.score, report: r }); if (e) throw new Error(e.message); }

    // Notificação: estado novo, confirmado em 2 relatórios seguidos, e diferente do último comunicado
    let sent = 0;
    const { data: prev } = await supa.from('am_interest_reports').select('state').lt('day', end).order('day', { ascending: false }).limit(1).maybeSingle();
    const { data: set } = await supa.from('am_settings').select('value').eq('key', 'interest').maybeSingle();
    const told = (set?.value as any)?.state ?? null;
    if (r.state !== 'sem_dados' && r.state !== told && (told === null || prev?.state === r.state)) {
      if (told !== null) sent = await push(supa, `Interesse em cripto: ${AMI.LABEL[r.state]}`, r.comment);
      await supa.from('am_settings').upsert({ key: 'interest', value: { state: r.state, since: end }, updated_at: new Date().toISOString() });
    }
    return json({ day: end, state: r.state, score: r.score, entrants: r.entrants.verdict, counts, errors, sent });
  } catch (e) { return json({ error: String((e as Error)?.message || e) }, 500); }
});
