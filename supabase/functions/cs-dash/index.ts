// cs-dash — painel de leitura do CryptoScan para o tab "Análise" da app.
// Junta num só pedido: estado do bot, corridas recentes (cs_bot_runs), a amostra atual (sinais da versão do motor em vigor),
// a lista fixa (cs_universe), o histórico por versão e o registo de análises/decisões (cs_analyses), as hipóteses de investigação (cs_hypotheses),
// o resumo do universo de ativos (cs_universe_summary: catálogo + liquidez/custo por faixa), o paper trading (cs_paper_*)
// e o gestor de risco (am_risk_checks, am_settings.risk_rules, am_trades). Só leitura.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { guard } from '../_shared/auth.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const SAMPLE_START = '2026-12-19T14:00:00Z';   // início da amostra f2c (lista core-2026-12)

type Sig = { created_at: string; symbol: string; side: string; status: string; outcome_r: number | null; universe: string | null; score: number | null; stop_pct: number | null; setup: string | null };

function summarize(rows: Sig[], origin: Map<string, string>) {
  const hours = (rs: Sig[]) => new Set(rs.map((r) => r.created_at.slice(0, 13))).size;
  const stats = (rs: Sig[]) => {
    const s = rs.filter((r) => r.outcome_r != null);
    const sum = s.reduce((a, r) => a + (r.outcome_r as number), 0);
    return {
      n: rs.length, hours: hours(rs), settled: s.length, open: rs.filter((r) => r.status === 'open').length,
      avg_r: s.length ? sum / s.length : null, sum_r: s.length ? sum : null,
      win: s.length ? s.filter((r) => (r.outcome_r as number) > 0).length / s.length : null,
    };
  };
  const core = rows.filter((r) => r.universe);
  return {
    all: stats(rows),
    core: stats(core),
    rule: stats(core.filter((r) => origin.get(r.symbol) === 'rule')),
    manual: stats(core.filter((r) => origin.get(r.symbol) === 'manual')),
    broad: stats(rows.filter((r) => !r.universe)),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  try {
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    // ?sim=1&h=24 → só os valores por par das corridas recentes, para o simulador "e se…" (pedido à parte: ~3 KB por corrida).
    const q = new URL(req.url).searchParams;
    if (q.get('sim')) {
      const h = Math.min(72, Math.max(1, Number(q.get('h')) || 24));
      const { data, error } = await supa.from('cs_bot_runs').select('ran_at,pairs').not('pairs', 'is', null)
        .gte('ran_at', new Date(Date.now() - h * 3600_000).toISOString()).order('ran_at', { ascending: false }).limit(400);
      if (error) return json({ error: error.message }, 400);
      return json({ now: new Date().toISOString(), hours: h, runs: (data || []).map((r: any) => ({ t: r.ran_at, k: r.pairs.k, p: r.pairs.p })) });
    }
    const since24 = new Date(Date.now() - 86400_000).toISOString();
    // versão do motor em vigor = a da última corrida registada (o que está de facto a correr)
    const lr = await supa.from('cs_bot_runs').select('engine_version').order('ran_at', { ascending: false }).limit(1).maybeSingle();
    const ENGINE_VERSION = lr.data?.engine_version ?? '';
    const [st, runs, runs24, uni, sig, hist, an, hyp, ue, pm, pp, rk, rr, rt] = await Promise.all([
      supa.from('cs_bot_state').select('enabled,killswitch,dry_run,auto_confirm,capital,leverage,sensitivity,recalibrate,risk_pct,max_open_positions,max_daily_orders,max_daily_risk_usd,max_notional_usd').eq('id', 1).maybeSingle(),
      supa.from('cs_bot_runs').select('ran_at,engine_version,scanned,core_scanned,fetch_errors,core_fetch_errors,lsr_errors,error_samples,candidates,core_candidates,logged,enqueued,slot_note,duration_ms,retries,recovered,rejects,near').order('ran_at', { ascending: false }).limit(12),
      supa.from('cs_bot_runs').select('scanned,fetch_errors,core_fetch_errors,candidates,core_candidates,logged,retries,recovered,rejects').gte('ran_at', since24).limit(500),
      supa.from('cs_universe').select('list_name,symbol,coin,origin,med_turnover_30d,valid_from,review_at').is('valid_to', null).order('med_turnover_30d', { ascending: false }),
      supa.from('cs_suggestions').select('created_at,symbol,side,status,outcome_r,universe,score,stop_pct,setup').eq('engine_version', ENGINE_VERSION).gte('created_at', SAMPLE_START).order('created_at', { ascending: false }).limit(2000),
      supa.from('cs_suggestions').select('engine_version,source,outcome_r,created_at').limit(5000),
      supa.from('cs_analyses').select('at,kind,title,question,result,decision,metrics,status,due_at').neq('status', 'cancelada').order('at', { ascending: false }).limit(100),
      supa.from('cs_hypotheses').select('id,ord,name,family,thesis,status,gate,discovery,holdout,result,metrics,next_step,updated_at').order('ord'),
      supa.rpc('cs_universe_summary'),
      // paper trading das carteiras semanais (cs-paper): marcação diária e posições atuais
      supa.from('cs_paper_marks').select('strategy,t,gross,fund,turnover,net,equity,n_long,n_short,detail').order('t', { ascending: true }).limit(2000),
      supa.from('cs_paper_positions').select('strategy,symbol,weight,px'),
      // gestor de risco e disciplina (am-risk): últimas verificações, regras e trades reais dos últimos 30 dias
      supa.from('am_risk_checks').select('at,status,equity,lev,open,day,week,streak,violations,error').order('at', { ascending: false }).limit(12),
      supa.from('am_settings').select('value').eq('key', 'risk_rules').maybeSingle(),
      supa.from('am_trades').select('symbol,side,pnl,fees,closed_at,tag').gte('closed_at', new Date(Date.now() - 30 * 86400_000).toISOString()).order('closed_at', { ascending: false }).limit(500),
    ]);
    const err = [st, runs, runs24, uni, sig, hist, an].find((x) => x.error)?.error;
    if (err) return json({ error: err.message }, 400);

    const r24 = runs24.data || [];
    const sum = (k: string) => r24.reduce((a: number, r: any) => a + (r[k] || 0), 0);
    const last24 = {
      runs: r24.length, scanned: sum('scanned'), fetch_errors: sum('fetch_errors'), core_fetch_errors: sum('core_fetch_errors'),
      candidates: sum('candidates'), core_candidates: sum('core_candidates'), logged: sum('logged'),
      retries: sum('retries'), recovered: sum('recovered'),
      error_rate: sum('scanned') ? sum('fetch_errors') / sum('scanned') : null,
      rejects: { first: {}, any: {}, only: {}, core_first: {} } as Record<string, Record<string, number>>, rejects_runs: 0,
    };
    // Motivos de rejeição somados nas corridas das últimas 24 h que já os registam.
    for (const r of r24 as any[]) {
      if (!r.rejects) continue;
      last24.rejects_runs++;
      for (const k of Object.keys(last24.rejects)) for (const [g, n] of Object.entries(r.rejects[k] || {})) last24.rejects[k][g] = (last24.rejects[k][g] || 0) + (n as number);
    }

    const origin = new Map((uni.data || []).map((u: any) => [u.symbol, u.origin]));
    const rows = (sig.data || []) as Sig[];

    const byVer = new Map<string, { version: string; source: string; n: number; settled: number; sum: number; first: string; last: string }>();
    for (const r of (hist.data || []) as any[]) {
      const k = `${r.engine_version ?? 'pré-versão'}|${r.source ?? '?'}`;
      const g = byVer.get(k) ?? { version: r.engine_version ?? 'pré-versão', source: r.source ?? '?', n: 0, settled: 0, sum: 0, first: r.created_at, last: r.created_at };
      g.n++; if (r.outcome_r != null) { g.settled++; g.sum += r.outcome_r; }
      if (r.created_at < g.first) g.first = r.created_at; if (r.created_at > g.last) g.last = r.created_at;
      byVer.set(k, g);
    }
    const history = [...byVer.values()].map((g) => ({ ...g, avg_r: g.settled ? g.sum / g.settled : null })).sort((a, b) => a.first.localeCompare(b.first));

    return json({
      now: new Date().toISOString(),
      engine_version: ENGINE_VERSION,
      sample_start: SAMPLE_START,
      state: st.data,
      runs: runs.data || [],
      last24,
      universe: uni.data || [],
      sample: summarize(rows, origin),
      signals: rows.slice(0, 15),
      history,
      analyses: an.data || [],
      hypotheses: hyp.error ? [] : (hyp.data || []),   // tabela opcional: se faltar, o painel funciona na mesma
      universe_engine: ue.error ? null : (ue.data ?? null),   // Asset Universe Engine (cs-universe): catálogo + liquidez por faixa
      risk: rk.error ? null : { checks: rk.data || [], rules: rr.data?.value ?? null, trades: rt.error ? [] : (rt.data || []) },
      paper: pm.error ? null : { marks: (pm.data || []).map((m: any) => ({ ...m, detail: { version: m.detail?.version, rebalanced: m.detail?.rebalanced, universe_n: m.detail?.universe_n, missing_px: m.detail?.missing_px } })), positions: pp.error ? [] : (pp.data || []) },   // paper trading (cs-paper)
    });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 400);
  }
});
