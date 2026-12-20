// backtest/engine.ts — núcleo PURO do backtester do CryptoScan (sem rede nem disco).
// Passa o motor real (supabase/functions/_shared/cs-engine.ts) por séries históricas, vela a vela,
// e fecha cada sinal com a MESMA regra do cs-settle (1.º toque stop vs TP1, custos 0,17%, máx. 24 h).
//
// Sem olhar para o futuro: em cada passo só entram velas FECHADAS e dados com timestamp ≤ instante da decisão.
// Diferenças conhecidas face ao bot ao vivo (documentadas no relatório):
//  - o bot corre a :05/:20/:35/:50 com a vela de 15 m ainda aberta; aqui decide-se no fecho de cada vela;
//  - o "fundingRate" do ticker (previsto) é aproximado pelo último funding liquidado;
//  - a lista de ativos é a de hoje (enviesamento de sobrevivência em períodos antigos).
import {
  buildConfig, evaluateCandidate, csSetupType, csTradePlan,
  type Candidate, type CsConfig, type Kline, type LSR,
} from '../supabase/functions/_shared/cs-engine.ts';

export interface Bar { t: number; o: number; h: number; l: number; c: number; v: number; tb?: number } // tb: volume agressor comprador (só Binance)
export interface Series {
  symbol: string;
  k15: Bar[]; k60: Bar[];
  funding: { t: number; r: number }[];          // r em fração (0.0001 = 0,01%), como a Bybit devolve
  oi: { t: number; v: number }[];               // open interest, intervalo 15 min
  lsr: { t: number; buy: number; sell: number }[]; // rácio de contas long/short, 1 h
}
export const M15 = 900_000, H1 = 3_600_000;
export const COST_RT = 0.17;   // % ida e volta — igual ao cs-settle
export const MAX_HOLD = 96;    // velas de 15 m (24 h) — igual ao cs-settle

// Leitura do motor num instante (só as que têm direção e plano: as outras nunca são sinal).
export interface Obs {
  symbol: string; t: number; i: number; dir: number;
  score: number; conf: number; stopPct: number; flags: number; // flags: 2 custos, 4 R:R
  entry: number; stop: number; tp1: number; tp1r: number; atr: number;
  setup: string; regime: string; hasLsr: boolean; hasOi: boolean;
}
export interface Knobs { score: number; conf: number; stop: number }
export interface Outcome { r: number; hit: 'stop' | 'tp1' | 'timeout'; bars: number }

// n.º de elementos com key ≤ t (array ordenado por key ascendente)
export function countLE<T>(a: T[], t: number, key: (x: T) => number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (key(a[m]) <= t) lo = m + 1; else hi = m; }
  return lo;
}
const toKline = (b: Bar[]): Kline => ({
  closes: b.map((x) => x.c), highs: b.map((x) => x.h), lows: b.map((x) => x.l), opens: b.map((x) => x.o), vols: b.map((x) => x.v),
});

// Dados que o bot teria visto no fecho da vela i (instante t = abertura + 15 min).
export function windowAt(s: Series, i: number) {
  const t = s.k15[i].t + M15;
  const k15 = s.k15.slice(Math.max(0, i - 199), i + 1);
  const j = countLE(s.k60, t, (b) => b.t + H1);              // velas de 1 h já fechadas
  const k60 = s.k60.slice(Math.max(0, j - 120), j);
  const fN = countLE(s.funding, t, (x) => x.t);
  const fund = s.funding.slice(Math.max(0, fN - 100), fN).map((x) => x.r * 100);
  const oN = countLE(s.oi, t, (x) => x.t);
  const oi = s.oi.slice(Math.max(0, oN - 96), oN).map((x) => x.v).filter((v) => v > 0);
  const lN = countLE(s.lsr, t, (x) => x.t);
  const lsr: LSR[] = s.lsr.slice(Math.max(0, lN - 24), lN).map((x) => ({ buy: x.buy, sell: x.sell }));
  return { t, k15, k60, fund, oi, lsr };
}

export const WARMUP = 200; // velas de 15 m antes do 1.º passo (o bot pede 200)

// Avalia o motor em cada fecho de vela de 15 m entre fromMs e toMs.
export function evaluateSeries(s: Series, cfg: CsConfig, fromMs: number, toMs: number): Obs[] {
  const out: Obs[] = [];
  for (let i = WARMUP; i < s.k15.length; i++) {
    const w = windowAt(s, i);
    if (w.t < fromMs || w.t > toMs) continue;
    if (w.k60.length < 50) continue;
    const price = s.k15[i].c, prev = s.k15[i - 96]?.c;
    const c: Candidate = {
      symbol: s.symbol, coin: s.symbol.replace(/USDT$/, ''), price,
      chg24: prev ? (price / prev - 1) * 100 : 0,
      fr: w.fund.length ? w.fund[w.fund.length - 1] : 0,
      turnover: Number.POSITIVE_INFINITY, lowLiq: false,   // lista fixa: nunca "liquidez baixa"
    };
    evaluateCandidate(c, { k15: toKline(w.k15), k60: toKline(w.k60), fund: w.fund, oi: w.oi, lsr: w.lsr }, cfg);
    if (!c.dir || !c.plan) continue;
    const p = c.plan;
    out.push({
      symbol: s.symbol, t: w.t, i, dir: c.dir, score: c.score ?? 0, conf: c.confidence ?? 0, stopPct: p.stopPct,
      flags: (p.rejectedCost ? 2 : 0) | (p.rejectedRR ? 4 : 0),
      entry: p.entry, stop: p.stop, tp1: p.tps[0].price, tp1r: p.tps[0].r, atr: c.atr ?? 0,
      setup: csSetupType(c.sigs!, c.dir), regime: c.sigs!.regime.type, hasLsr: w.lsr.length > 0, hasOi: w.oi.length >= 25,
    });
  }
  return out;
}

// Mesma regra que isSuggestion() para a lista fixa (dir ≠ 0 e plano garantidos pela Obs).
export const passes = (o: Obs, k: Knobs) =>
  o.score >= k.score && (o.flags & 6) === 0 && o.conf >= k.conf && o.stopPct > 0 && o.stopPct <= k.stop;

// Fecho igual ao cs-settle: velas seguintes à decisão, stop verificado antes do TP1 na mesma vela,
// timeout às 24 h marcado ao fecho. null = sem velas futuras suficientes (fica de fora, como "open").
export function settle(bars: Bar[], i: number, dir: number, entry: number, stop: number, tp1: number, tp1r: number, stopPct: number): Outcome | null {
  const costR = stopPct > 0 ? COST_RT / stopPct : 0;
  const end = Math.min(bars.length, i + 1 + MAX_HOLD);
  for (let j = i + 1; j < end; j++) {
    const b = bars[j];
    if (dir > 0) {
      if (b.l <= stop) return { r: -1 - costR, hit: 'stop', bars: j - i };
      if (b.h >= tp1) return { r: tp1r - costR, hit: 'tp1', bars: j - i };
    } else {
      if (b.h >= stop) return { r: -1 - costR, hit: 'stop', bars: j - i };
      if (b.l <= tp1) return { r: tp1r - costR, hit: 'tp1', bars: j - i };
    }
  }
  if (end - (i + 1) < MAX_HOLD) return null;
  const last = bars[end - 1];
  const mtm = dir > 0 ? (last.c - entry) / (entry - stop) : (entry - last.c) / (stop - entry);
  return { r: mtm - costR, hit: 'timeout', bars: MAX_HOLD };
}

export interface Trade { symbol: string; t: number; dir: number; setup: string; regime: string; score: number; conf: number; stopPct: number; r: number; hit: string; bars: number }

// Sinais com os limites k: 1 por moeda/lado/hora (como sigKey no bot), fechados com settle().
export function signals(obs: Obs[], seriesBy: Map<string, Series>, k: Knobs): Trade[] {
  const seen = new Set<string>(), out: Trade[] = [];
  for (const o of obs) {
    if (!passes(o, k)) continue;
    const key = `${o.symbol}|${o.dir}|${Math.floor(o.t / H1)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const res = settle(seriesBy.get(o.symbol)!.k15, o.i, o.dir, o.entry, o.stop, o.tp1, o.tp1r, o.stopPct);
    if (!res) continue;
    out.push({ symbol: o.symbol, t: o.t, dir: o.dir, setup: o.setup, regime: o.regime, score: o.score, conf: o.conf, stopPct: o.stopPct, r: res.r, hit: res.hit, bars: res.bars });
  }
  return out.sort((a, b) => a.t - b.t);
}

// Gerador pseudo-aleatório com semente (resultados reprodutíveis).
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Baselines (comparação obrigatória):
//  A) "sem filtro": leituras com direção do motor e plano válido (custos/R:R/stop ok), sem exigir score nem confiança.
//  B) "moeda ao ar": mesmos instantes de A, direção ao calhas, plano recalculado com o motor.
export function baselines(obs: Obs[], seriesBy: Map<string, Series>, k: Knobs, cfg: CsConfig, n: number, seed = 42) {
  const pool = obs.filter((o) => (o.flags & 6) === 0 && o.stopPct > 0 && o.stopPct <= k.stop);
  const R = rng(seed), pick: Obs[] = [];
  const m = Math.min(n, pool.length);
  const idx = new Set<number>();
  while (idx.size < m) idx.add(Math.floor(R() * pool.length));
  for (const j of [...idx].sort((a, b) => a - b)) pick.push(pool[j]);
  const A: Trade[] = [], B: Trade[] = [];
  for (const o of pick) {
    const s = seriesBy.get(o.symbol)!;
    const a = settle(s.k15, o.i, o.dir, o.entry, o.stop, o.tp1, o.tp1r, o.stopPct);
    if (a) A.push({ ...o, r: a.r, hit: a.hit, bars: a.bars });
    const dir = R() < 0.5 ? 1 : -1;
    const w = windowAt(s, o.i);
    const p = csTradePlan(o.entry, o.atr, dir, cfg.capital, { closes: w.k15.map((x) => x.c), highs: w.k15.map((x) => x.h), lows: w.k15.map((x) => x.l) }, cfg.leverage, o.regime, cfg);
    if (!p) continue;
    const b = settle(s.k15, o.i, dir, p.entry, p.stop, p.tps[0].price, p.tps[0].r, p.stopPct);
    if (b) B.push({ ...o, dir, stopPct: p.stopPct, r: b.r, hit: b.hit, bars: b.bars });
  }
  return { A, B };
}

export interface Stats { n: number; events: number; avg: number | null; se: number | null; seEvents: number | null; lo: number | null; hi: number | null; win: number | null; sum: number; maxDD: number; avgCostR: number | null }
// Estatística honesta: além do erro-padrão por trade, o erro-padrão por EVENTO (sinais na mesma hora
// e direção contam como uma só aposta: cripto mexe em bloco). O intervalo de 95% usa o erro por evento.
export function stats(tr: Trade[]): Stats {
  const n = tr.length;
  if (!n) return { n: 0, events: 0, avg: null, se: null, seEvents: null, lo: null, hi: null, win: null, sum: 0, maxDD: 0, avgCostR: null };
  const rs = tr.map((x) => x.r), sum = rs.reduce((a, b) => a + b, 0), avg = sum / n;
  const sd = n > 1 ? Math.sqrt(rs.reduce((a, b) => a + (b - avg) ** 2, 0) / (n - 1)) : null;
  const ev = new Map<string, number[]>();
  for (const x of tr) { const k = `${Math.floor(x.t / H1)}|${x.dir}`; (ev.get(k) ?? ev.set(k, []).get(k)!).push(x.r); }
  const em = [...ev.values()].map((v) => v.reduce((a, b) => a + b, 0) / v.length);
  const eAvg = em.reduce((a, b) => a + b, 0) / em.length;
  const eSd = em.length > 1 ? Math.sqrt(em.reduce((a, b) => a + (b - eAvg) ** 2, 0) / (em.length - 1)) : null;
  const seEvents = eSd != null ? eSd / Math.sqrt(em.length) : null;
  let cum = 0, peak = 0, dd = 0;
  for (const r of rs) { cum += r; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum); }
  return {
    n, events: em.length, avg, se: sd != null ? sd / Math.sqrt(n) : null, seEvents,
    lo: seEvents != null ? avg - 1.96 * seEvents : null, hi: seEvents != null ? avg + 1.96 * seEvents : null,
    win: tr.filter((x) => x.r > 0).length / n, sum, maxDD: dd, avgCostR: tr.reduce((a, x) => a + COST_RT / x.stopPct, 0) / n,
  };
}

export function groupBy<T>(a: T[], f: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of a) { const k = f(x); (m.get(k) ?? m.set(k, []).get(k)!).push(x); }
  return m;
}
export const quarter = (t: number) => { const d = new Date(t); return `${d.getUTCFullYear()}-T${Math.floor(d.getUTCMonth() / 3) + 1}`; };
export { buildConfig };
