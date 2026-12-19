// cs-bot — loop do CryptoScan (disparado por pg_cron).
// Corre o motor server-side (_shared/cs-engine.ts) sobre os perps da Bybit e:
//  1. REGISTA em cs_suggestions todos os sinais que passam a fasquia (paper),
//     com source='bot', engine_version e recalibrated — é a amostra que o
//     cs-settle pontua e que decide se há edge. Corre mesmo com killswitch
//     ligado ou sem slots: medir não arrisca dinheiro.
//  2. ENFILEIRA os melhores em cs_bot_orders ('pending_confirm') só se o
//     killswitch estiver desligado e houver slots livres. Não coloca ordens —
//     isso é a cs-order (após confirmação humana, ou auto se auto_confirm=true).
//
// Lista fixa (cs_universe, valid_to nula): hipótese principal da F2. Os seus
// ativos são sempre analisados, não passam pelo filtro diário de liquidez (já
// foram escolhidos por volume a 30 dias), os sinais levam universe=<lista> e só
// eles podem ser enfileirados para ordens. O resto do universo é só registo.
//
// enabled=false desliga tudo (nem regista).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  ENGINE_VERSION, buildConfig, isCryptoInstrument, isScannableCoin, evaluateCandidate, isSuggestion, rejectReasons, encodePair, simKnobs, sigKey, coinOf, csSetupType,
  type Candidate, type Kline, type LSR,
} from '../_shared/cs-engine.ts';
import { bybitKeysFromEnv } from '../_shared/bybit.ts';
import { GuardError, openPositionCount, pendingCount } from '../_shared/cs-guards.ts';
import { guard } from '../_shared/auth.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const BYBIT = Deno.env.get('BYBIT_BASE') ?? 'https://api.bybit.com';

// ── Fetchers públicos (cronológico: antigo → recente), iguais aos do browser ──
// Uma resposta da Bybit com retCode ≠ 0 (ex.: 10006, limite de pedidos) lança
// BybitFetchError em vez de devolver lista vazia: o par conta como falha da
// corrida (cs_bot_runs) e não como "sem sinal".
// Limite de pedidos (10006 / HTTP 429) ou falha de rede: tenta de novo até 3 vezes com espera crescente
// (≈0,5 s, 1,2 s, 2,5 s, com jitter). O IP de saída das edge functions é partilhado, por isso o limite
// pode ser atingido mesmo com pouco tráfego nosso. Outros erros (ex.: símbolo inválido) falham logo.
class BybitFetchError extends Error {}
const RETRY_MS = [500, 1200, 2500];
const net = { retries: 0 };   // contador por corrida (reposto no início de cada pedido)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function bybitPublic(url: string): Promise<any> {
  for (let a = 0; ; a++) {
    let d: any = null, status = 0;
    try { const r = await fetch(url); status = r.status; d = await r.json().catch(() => null); } catch (_e) { d = null; }
    if (d?.retCode === 0) return d;
    const limited = d?.retCode === 10006 || status === 429 || d == null;
    if (!limited || a >= RETRY_MS.length) throw new BybitFetchError(`${d?.retCode ?? status} ${d?.retMsg ?? ''}`.trim());
    net.retries++;
    await sleep(RETRY_MS[a] * (0.75 + Math.random() * 0.5));
  }
}
async function fetchKline(sym: string, interval: string, limit: number): Promise<Kline> {
  const d = await bybitPublic(`${BYBIT}/v5/market/kline?category=linear&symbol=${sym}&interval=${interval}&limit=${limit}`);
  const list = (d?.result?.list || []).slice().reverse();
  return {
    closes: list.map((k: string[]) => +k[4]), highs: list.map((k: string[]) => +k[2]),
    lows: list.map((k: string[]) => +k[3]), opens: list.map((k: string[]) => +k[1]),
    vols: list.map((k: string[]) => +k[5]),
  };
}
async function fetchFunding(sym: string): Promise<number[]> {
  const d = await bybitPublic(`${BYBIT}/v5/market/funding/history?category=linear&symbol=${sym}&limit=100`);
  return (d?.result?.list || []).map((x: any) => parseFloat(x.fundingRate) * 100).reverse();
}
async function fetchOI(sym: string): Promise<number[]> {
  const d = await bybitPublic(`${BYBIT}/v5/market/open-interest?category=linear&symbol=${sym}&intervalTime=15min&limit=96`);
  return (d?.result?.list || []).map((x: any) => +x.openInterest).filter((v: number) => v > 0).reverse();
}
// L/S ratio é opcional (sem ele o sentimento fica 'na'), mas a falha é contada:
// muda a confiança do sinal e portanto o que passa a fasquia.
async function fetchLSR(sym: string, onFail: (msg: string) => void): Promise<LSR[]> {
  try {
    const d = await bybitPublic(`${BYBIT}/v5/market/account-ratio?category=linear&symbol=${sym}&period=1h&limit=24`);
    return (d?.result?.list || []).map((x: any) => ({ buy: parseFloat(x.buyRatio), sell: parseFloat(x.sellRatio) })).reverse();
  } catch (e) { onFail(String((e as Error)?.message || e)); return []; }
}

// Pool de concorrência simples.
async function pool<T>(items: T[], fn: (t: T) => Promise<void>, n: number): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const idx = i++; await fn(items[idx]); }
  });
  await Promise.all(workers);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  try {
    net.retries = 0;
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: st } = await supa.from('cs_bot_state').select('*').eq('id', 1).single();
    if (!st) return json({ error: 'cs_bot_state ausente — aplicar a migração.' }, 400);
    if (!st.enabled) return json({ skipped: 'disabled' });

    const cfg = buildConfig({
      sensitivity: st.sensitivity, recalibrate: st.recalibrate,
      capital: +st.capital, leverage: +st.leverage, riskPct: st.risk_pct != null ? +st.risk_pct : undefined,
    });
    if (st.min_confidence != null) cfg.minConfidence = +st.min_confidence;

    // Slots livres = teto − posições reais abertas na subconta − fila.
    // Fail-closed para ordens: killswitch, sem credenciais ou sem resposta válida
    // → 0 slots (não enfileira). O registo de sinais corre na mesma.
    let freeSlots = 0, slotNote: string | null = null;
    if (st.killswitch) slotNote = 'killswitch';
    else {
      try {
        const openPos = await openPositionCount(bybitKeysFromEnv());
        const queued = await pendingCount(supa);
        freeSlots = Math.max(0, st.max_open_positions - openPos - queued);
        if (freeSlots <= 0) slotNote = 'sem slots livres';
      } catch (e) {
        if (!(e instanceof GuardError)) throw e;
        slotNote = `guard_unavailable: ${e.message}`;
      }
    }

    // ── Universo (só cripto) ──
    // Fail-closed: sem a lista de instrumentos não se sabe o que é cripto → não analisa.
    const crypto = new Set<string>();
    let cursor = '';
    for (let page = 0; page < 5; page++) {
      const ir = await fetch(`${BYBIT}/v5/market/instruments-info?category=linear&limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      const id = await ir.json();
      const list = id?.result?.list;
      if (id?.retCode !== 0 || !Array.isArray(list)) throw new Error(`instruments-info: ${id?.retCode ?? '?'} ${id?.retMsg ?? 'resposta inválida'}`);
      for (const it of list) if (isCryptoInstrument(it.symbolType, it.baseCoin ?? coinOf(it.symbol))) crypto.add(it.symbol);
      cursor = id?.result?.nextPageCursor ?? '';
      if (!cursor) break;
    }
    if (crypto.size === 0) throw new Error('instruments-info: nenhum instrumento cripto');

    // Lista fixa ativa. Fail-closed: sem ela os sinais ficariam mal marcados.
    const { data: coreRows, error: coreErr } = await supa.from('cs_universe')
      .select('symbol, list_name').is('valid_to', null).lte('valid_from', new Date().toISOString());
    if (coreErr || !Array.isArray(coreRows)) throw new Error(`cs_universe: ${coreErr?.message ?? 'resposta inválida'}`);
    const core = new Map<string, string>(coreRows.map((r: any) => [r.symbol, r.list_name]));

    const tr = await fetch(`${BYBIT}/v5/market/tickers?category=linear`);
    const td = await tr.json();
    let uni: Candidate[] = (td?.result?.list || [])
      .filter((t: any) => /USDT$/.test(t.symbol) && isScannableCoin(coinOf(t.symbol)) && crypto.has(t.symbol))
      .map((t: any) => ({
        symbol: t.symbol, coin: coinOf(t.symbol), price: parseFloat(t.lastPrice),
        chg24: parseFloat(t.price24hPcnt) * 100, fr: parseFloat(t.fundingRate) * 100,
        turnover: parseFloat(t.turnover24h) || 0, lowLiq: false,
      }))
      .filter((c: Candidate) => c.turnover >= cfg.minTurnover && isFinite(c.price) && c.price > 0);
    uni.forEach(c => { c.lowLiq = !core.has(c.symbol) && c.turnover < cfg.healthyTurnover; });
    uni.sort((a, b) => b.turnover - a.turnover);
    const enrich = uni.slice(0, cfg.universeTop);
    for (const c of uni.slice(cfg.universeTop)) if (core.has(c.symbol)) enrich.push(c);
    // A lista core vai primeiro: se o limite apertar, são os outros pares que ficam para trás.
    enrich.sort((a, b) => Number(core.has(b.symbol)) - Number(core.has(a.symbol)) || b.turnover - a.turnover);

    const t0 = Date.now();
    let lsrErrors = 0; const errSamples: string[] = [];
    const noteErr = (sym: string, msg: string) => { if (errSamples.length < 5) errSamples.push(`${sym}: ${msg}`); };
    const scan = async (c: Candidate) => {
      c.err = false;
      try {
        const [k15, k60, fund, oi, lsr] = await Promise.all([
          fetchKline(c.symbol, '15', 200), fetchKline(c.symbol, '60', 120),
          fetchFunding(c.symbol), fetchOI(c.symbol),
          fetchLSR(c.symbol, (m) => { lsrErrors++; noteErr(c.symbol, `lsr ${m}`); }),
        ]);
        evaluateCandidate(c, { k15, k60, fund, oi, lsr }, cfg);
      } catch (e) { c.err = true; noteErr(c.symbol, String((e as Error)?.message || e)); }
    };
    // 1.ª passagem com concorrência baixa (5 pedidos por par em paralelo → ≤ 20 em voo).
    await pool(enrich, scan, Math.min(cfg.concurrency, 4));
    // 2.ª passagem só para os pares que falharam, depois de uma pausa, se houver tempo.
    const failed1 = enrich.filter(c => c.err);
    let recovered = 0;
    if (failed1.length && Date.now() - t0 < 60_000) {
      await sleep(2000);
      errSamples.length = 0;
      await pool(failed1, scan, 2);
      recovered = failed1.filter(c => !c.err).length;
    }
    const fetchErrors = enrich.filter(c => c.err).length;
    const coreErrors = enrich.filter(c => c.err && core.has(c.symbol)).length;

    // ── Diagnóstico: porque é que os pares não passam (não muda decisões) ──
    // first = 1.º filtro chumbado; any = todos os chumbados; only = único filtro chumbado
    // (se só esse fosse aliviado, o par passava); core_first = 1.º motivo só na lista core.
    const rejects: Record<string, Record<string, number>> = { first: {}, any: {}, only: {}, core_first: {} };
    const inc = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
    const nearAll: any[] = [];
    for (const c of enrich) {
      if (c.err) continue;
      const rs = rejectReasons(c, cfg);
      if (c.dir) nearAll.push({ s: c.symbol, core: core.has(c.symbol), score: +(c.score ?? 0).toFixed(1), conf: +(c.confidence ?? 0).toFixed(1),
        stop: c.plan ? +c.plan.stopPct.toFixed(2) : null, rr: c.plan ? +c.plan.blendedRR.toFixed(2) : null, why: rs });
      if (!rs.length) continue;
      inc(rejects.first, rs[0]); rs.forEach(g => inc(rejects.any, g));
      if (rs.length === 1) inc(rejects.only, rs[0]);
      if (core.has(c.symbol)) inc(rejects.core_first, rs[0]);
    }
    const near = nearAll.sort((a, b) => a.why.length - b.why.length || b.score - a.score).slice(0, 6);
    // Valores por par para o simulador "e se…" do tab Análise (cs-dash ?sim=1). Só leitura, não muda decisões.
    const pairs = { k: simKnobs(cfg), p: enrich.filter(c => !c.err).map(c => encodePair(c, core.has(c.symbol))) };

    const sug = enrich
      .filter(c => !c.err && c.dir !== 0 && isSuggestion(c, cfg))
      .sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));

    // ── Registar todos os sinais (paper) para o cs-settle pontuar ──
    // Dedup por sig_key (1 por moeda/lado/hora): passagens repetidas na mesma
    // hora não duplicam. entry = último preço do ticker no momento do scan.
    const now = new Date();
    const sigRows = sug.filter(c => c.plan).map(c => {
      const p = c.plan!;
      return {
        sig_key: sigKey(c.symbol, c.dir!, now), entry_ts: now.toISOString(), symbol: c.symbol, coin: c.coin,
        side: c.dir! > 0 ? 'long' : 'short', entry: p.entry, stop: p.stop, tp1: p.tps[0].price, tp1_r: p.tps[0].r,
        stop_pct: p.stopPct, blended_rr: p.blendedRR, score: c.score, confidence: c.confidence,
        sensitivity: cfg.sensitivity, regime: c.sigs!.regime.type, setup: csSetupType(c.sigs!, c.dir!),
        signals: {
          funding: c.sigs!.h1.on, oi: c.sigs!.h2.on, cascade: c.sigs!.h3.on,
          thrust: c.sigs!.thrust.on, breakout: c.sigs!.brk.on, structure: c.sigs!.st.on,
        },
        turnover: c.turnover, low_liq: !!c.lowLiq, leverage: p.lev,
        source: 'bot', engine_version: ENGINE_VERSION, recalibrated: !!st.recalibrate,
        universe: core.get(c.symbol) ?? null,
      };
    });
    let logged = 0, logError: string | null = null;
    if (sigRows.length) {
      const { error: lerr, count } = await supa.from('cs_suggestions')
        .upsert(sigRows, { onConflict: 'sig_key', ignoreDuplicates: true, count: 'exact' });
      if (lerr) logError = lerr.message; else logged = count ?? 0;
    }

    // ── Enfileirar até freeSlots, com dedup por sig_key ──
    let enqueued = 0; const queued: string[] = [];
    for (const c of sug) {
      if (enqueued >= freeSlots) break;
      if (!core.has(c.symbol)) continue; // só a lista fixa vai a ordens
      const p = c.plan; if (!p) continue;
      const key = sigKey(c.symbol, c.dir!);
      const { data: exists } = await supa.from('cs_bot_orders').select('id').eq('sig_key', key).maybeSingle();
      if (exists) continue;

      const status = st.auto_confirm ? 'confirmed' : 'pending_confirm';
      const { data: ins, error } = await supa.from('cs_bot_orders').insert({
        sig_key: key, entry_ts: new Date().toISOString(), symbol: c.symbol, coin: c.coin,
        side: c.dir! > 0 ? 'long' : 'short',
        entry: p.entry, stop: p.stop, tp1: p.tps[0].price, tp2: p.tps[1]?.price ?? null, tp3: p.tps[2]?.price ?? null,
        tp1_r: p.tps[0].r, stop_pct: p.stopPct, blended_rr: p.blendedRR,
        qty: p.qty, notional: p.notional, leverage: p.lev, risk_usd: p.riskUsd,
        score: c.score, confidence: c.confidence, sensitivity: cfg.sensitivity,
        regime: c.sigs!.regime.type, setup: csSetupType(c.sigs!, c.dir!),
        signals: {
          funding: c.sigs!.h1.on, oi: c.sigs!.h2.on, cascade: c.sigs!.h3.on,
          thrust: c.sigs!.thrust.on, breakout: c.sigs!.brk.on, structure: c.sigs!.st.on,
        },
        turnover: c.turnover, low_liq: !!c.lowLiq, recalibrated: !!st.recalibrate,
        status, order_link_id: key, decided_by: st.auto_confirm ? 'auto' : null,
        confirmed_at: st.auto_confirm ? new Date().toISOString() : null,
      }).select('id').single();
      if (error) continue;
      enqueued++; queued.push(key);

      // auto-confirm → dispara a colocação já.
      if (st.auto_confirm && ins?.id) {
        try {
          await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/cs-order`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}` },
            body: JSON.stringify({ order_id: ins.id }),
          });
        } catch { /* fica confirmed; a próxima passagem/retry trata */ }
      }
    }

    // Registo da corrida (falhas incluídas). Se falhar, não aborta: vai na resposta.
    const coreCandidates = sug.filter(c => core.has(c.symbol)).length;
    const { error: runErr } = await supa.from('cs_bot_runs').insert({
      engine_version: ENGINE_VERSION, scanned: enrich.length, core_scanned: enrich.filter(c => core.has(c.symbol)).length,
      fetch_errors: fetchErrors, core_fetch_errors: coreErrors, lsr_errors: lsrErrors, error_samples: errSamples,
      candidates: sug.length, core_candidates: coreCandidates, logged, enqueued, slot_note: slotNote,
      duration_ms: Date.now() - t0, retries: net.retries, recovered, rejects, near, pairs,
    });

    return json({
      fetch_errors: fetchErrors, core_fetch_errors: coreErrors, lsr_errors: lsrErrors, error_samples: errSamples,
      retries: net.retries, recovered, rejects, near, run_log_error: runErr?.message ?? null,
      scanned: enrich.length, candidates: sug.length, core_candidates: coreCandidates, logged, log_error: logError,
      freeSlots, slot_note: slotNote, enqueued, queued,
      engine_version: ENGINE_VERSION, mode: st.auto_confirm ? 'auto' : 'semi', dry_run: st.dry_run,
    });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 400);
  }
});
