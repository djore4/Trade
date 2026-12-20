// backtest/features/scan.ts — mede, feature a feature, se há informação sobre o retorno seguinte (puro).
//
// Não é uma estratégia. É o passo antes: que variáveis valem a pena para formular hipóteses?
// Para cada instante de decisão (fecho de cada hora) e moeda calcula o snapshot de features
// (biblioteca canónica em supabase/functions/_shared/features/) e, À PARTE, os alvos: o retorno
// da abertura da vela seguinte até ao fecho daqui a h horas (h = 1, 4, 8, 24).
//
// Três leituras por feature e horizonte:
//  1. IC transversal: em cada hora, correlação de ranks (Spearman) entre a feature e o retorno seguinte
//     ajustado à volatilidade, entre moedas. Diz se ordena bem as moedas (útil para long forte / short fraca).
//  2. Spread temporal: retorno médio quando a feature está no quintil de cima vs no de baixo (quintis por moeda
//     no período inteiro — leitura exploratória). Diz se dá direção, em pontos base, para comparar com custos.
//  3. Estabilidade no tempo: o IC trimestre a trimestre. Uma feature que só funcionou num trimestre não é edge.
// Incerteza: bootstrap por blocos semanais (as moedas e as horas seguidas estão correlacionadas).
// Muitos testes → correção de Benjamini–Hochberg (taxa de falsas descobertas) sobre todos os p-valores.
import { rng } from '../engine.ts';
import {
  addCross, ALL_IDS, CROSS, FEATURES, H1, snapshot, volPerHour, type Series1h, type Snapshot,
} from '../../supabase/functions/_shared/features/registry.ts';
import { spearman } from '../../supabase/functions/_shared/features/math.ts';

export const HORIZONS = [1, 4, 8, 24] as const;
const WEEK = 7 * 86_400_000;

export interface Panel {
  ids: string[]; syms: string[];
  t: Float64Array; sym: Uint8Array;            // linhas ordenadas por t (todas as moedas de um instante juntas)
  x: Record<string, Float32Array>;             // features (NaN = sem valor)
  y: Record<number, Float32Array>;             // retorno seguinte em % (log), por horizonte
  yn: Record<number, Float32Array>;            // o mesmo, ajustado à volatilidade (unidades de σ)
  missing: Record<string, Record<string, number>>;   // contagem de motivos de falta por feature
}

// Constrói o painel: features point-in-time + alvos futuros (guardados em separado).
// Os alvos só usam velas até toMs (não espreitam o período trancado).
// member(symbol, t): universo point-in-time — só entram linhas de moedas que pertenciam ao universo em t
// (as features usam todo o histórico da moeda, que era conhecido em t; as transversais só comparam membros).
export function buildPanel(series: Series1h[], btc: Series1h | null, fromMs: number, toMs: number,
  member: (symbol: string, t: number) => boolean = () => true): Panel {
  const ids = ALL_IDS, syms = series.map((s) => s.symbol);
  const t0 = Math.ceil(fromMs / H1) * H1, nT = Math.floor((toMs + 1 - t0) / H1) + 1;
  const cap = nT * series.length;
  const P: Panel = {
    ids, syms, t: new Float64Array(cap), sym: new Uint8Array(cap), x: {}, y: {}, yn: {}, missing: {},
  };
  for (const id of ids) { P.x[id] = new Float32Array(cap).fill(NaN); P.missing[id] = {}; }
  for (const h of HORIZONS) { P.y[h] = new Float32Array(cap).fill(NaN); P.yn[h] = new Float32Array(cap).fill(NaN); }
  const idxOf = series.map((s) => new Map(s.k60.map((b, k) => [b.t, k])));
  let n = 0;
  for (let t = t0; t <= toMs + 1; t += H1) {
    const snaps: Snapshot[] = [], rows: number[] = [];
    series.forEach((s, si) => {
      if (!member(s.symbol, t)) return;
      const i = idxOf[si].get(t - H1); if (i == null) return;   // moeda sem vela fechada nesta hora (ainda não listada / buraco)
      snaps.push(snapshot(s, t, btc ? btc.k60 : null)); rows.push(n);
      P.t[n] = t; P.sym[n] = si;
      const b = s.k60, vph = volPerHour(b, i, 168);
      for (const h of HORIZONS) {
        const e = i + h;
        if (e >= b.length || b[e].t !== b[i].t + h * H1 || b[e].t + H1 > toMs + 1) continue;
        const r = Math.log(b[e].c / b[i + 1].o) * 100;
        if (!Number.isFinite(r)) continue;
        P.y[h][n] = r;
        if (vph) P.yn[h][n] = r / (vph * Math.sqrt(h));
      }
      n++;
    });
    if (!snaps.length) continue;
    addCross(snaps);
    snaps.forEach((sn, k) => {
      for (const id of ids) {
        const v = sn.values[id];
        if (typeof v === 'number') P.x[id][rows[k]] = v;
        else { const m = P.missing[id]; m[v ?? 'em_falta'] = (m[v ?? 'em_falta'] ?? 0) + 1; }
      }
    });
  }
  const trim = <A extends Float64Array | Float32Array | Uint8Array>(a: A) => a.subarray(0, n) as A;
  P.t = trim(P.t); P.sym = trim(P.sym);
  for (const id of ids) P.x[id] = trim(P.x[id]);
  for (const h of HORIZONS) { P.y[h] = trim(P.y[h]); P.yn[h] = trim(P.yn[h]); }
  return P;
}

// ── estatística ──────────────────────────────────────────────────────────
// Bootstrap por blocos: cada bloco traz somas; stat() calcula a estatística a partir das somas reamostradas.
function boot<B>(blocks: B[], zero: () => B, add: (a: B, b: B) => void, stat: (a: B) => number, n = 1000, seed = 11) {
  const m = blocks.length; if (m < 8) return null;
  const R = rng(seed), xs: number[] = [];
  for (let i = 0; i < n; i++) { const acc = zero(); for (let j = 0; j < m; j++) add(acc, blocks[Math.floor(R() * m)]); const v = stat(acc); if (Number.isFinite(v)) xs.push(v); }
  xs.sort((a, b) => a - b);
  const le = xs.filter((v) => v <= 0).length / xs.length, ge = xs.filter((v) => v >= 0).length / xs.length;
  return { lo: xs[Math.floor(0.025 * xs.length)], hi: xs[Math.floor(0.975 * xs.length)], p: Math.min(1, 2 * Math.min(le, ge) + 1 / xs.length) };
}
type S = { s: number; n: number };
const zS = (): S => ({ s: 0, n: 0 }), aS = (a: S, b: S) => { a.s += b.s; a.n += b.n; };

export interface ICRes { mean: number; lo: number; hi: number; p: number; nT: number; byQ: { q: string; ic: number; n: number }[]; recent: number | null; sameSign: number }
const quarter = (t: number) => { const d = new Date(t); return `${d.getUTCFullYear()}-T${Math.floor(d.getUTCMonth() / 3) + 1}`; };

// IC transversal por hora (≥ minN moedas com feature e alvo), média e incerteza por semanas.
export function crossIC(P: Panel, id: string, h: number, minN = 8): ICRes | null {
  const x = P.x[id], y = P.yn[h], weeks = new Map<number, S>(), qs = new Map<string, S>();
  let k = 0, nT = 0;
  while (k < P.t.length) {
    const t = P.t[k]; let e = k; while (e < P.t.length && P.t[e] === t) e++;
    const a: number[] = [], b: number[] = [];
    for (let r = k; r < e; r++) if (Number.isFinite(x[r]) && Number.isFinite(y[r])) { a.push(x[r]); b.push(y[r]); }
    if (a.length >= minN) {
      const ic = spearman(a, b);
      if (ic != null) {
        nT++;
        const w = Math.floor(t / WEEK); const W = weeks.get(w) ?? zS(); W.s += ic; W.n++; weeks.set(w, W);
        const q = quarter(t); const Q = qs.get(q) ?? zS(); Q.s += ic; Q.n++; qs.set(q, Q);
      }
    }
    k = e;
  }
  const bl = [...weeks.values()], tot = bl.reduce((s, b) => ({ s: s.s + b.s, n: s.n + b.n }), zS());
  const bt = boot(bl, zS, aS, (a) => a.s / a.n); if (!bt || !tot.n) return null;
  const mean = tot.s / tot.n;
  const byQ = [...qs.entries()].sort().map(([q, v]) => ({ q, ic: v.s / v.n, n: v.n })).filter((q) => q.n >= 200);
  const last = byQ.slice(-2);
  return {
    mean, lo: bt.lo, hi: bt.hi, p: bt.p, nT, byQ,
    recent: last.length ? last.reduce((s, q) => s + q.ic, 0) / last.length : null,
    sameSign: byQ.length ? byQ.filter((q) => Math.sign(q.ic) === Math.sign(mean)).length / byQ.length : 0,
  };
}

// Quintis por moeda (exploratório: cortes do período inteiro). Devolve o bucket 0–4 de cada linha (−1 = sem valor).
function quintiles(P: Panel, id: string): Int8Array {
  const x = P.x[id], out = new Int8Array(x.length).fill(-1);
  for (let s = 0; s < P.syms.length; s++) {
    const v: number[] = []; for (let r = 0; r < x.length; r++) if (P.sym[r] === s && Number.isFinite(x[r])) v.push(x[r]);
    if (v.length < 500) continue;
    v.sort((a, b) => a - b);
    const cut = [0.2, 0.4, 0.6, 0.8].map((q) => v[Math.floor(q * (v.length - 1))]);
    for (let r = 0; r < x.length; r++) if (P.sym[r] === s && Number.isFinite(x[r])) { let q = 0; while (q < 4 && x[r] > cut[q]) q++; out[r] = q; }
  }
  return out;
}

export interface SpreadRes { q: number[]; spread: number; lo: number; hi: number; p: number; n: number }
type S2 = { a: number; na: number; b: number; nb: number };
// Retorno médio (pb) por quintil e diferença Q5 − Q1, com incerteza por semanas.
export function tsSpread(P: Panel, id: string, h: number, buckets?: Int8Array): SpreadRes | null {
  const qb = buckets ?? quintiles(P, id), y = P.y[h];
  const sum = [0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0], weeks = new Map<number, S2>();
  for (let r = 0; r < y.length; r++) {
    const q = qb[r]; if (q < 0 || !Number.isFinite(y[r])) continue;
    sum[q] += y[r] * 100; cnt[q]++;
    if (q === 0 || q === 4) {
      const w = Math.floor(P.t[r] / WEEK), W = weeks.get(w) ?? { a: 0, na: 0, b: 0, nb: 0 };
      if (q === 4) { W.a += y[r] * 100; W.na++; } else { W.b += y[r] * 100; W.nb++; }
      weeks.set(w, W);
    }
  }
  if (cnt[0] < 200 || cnt[4] < 200) return null;
  const bt = boot([...weeks.values()], () => ({ a: 0, na: 0, b: 0, nb: 0 }),
    (a, b) => { a.a += b.a; a.na += b.na; a.b += b.b; a.nb += b.nb; }, (a) => a.a / a.na - a.b / a.nb);
  if (!bt) return null;
  const q = sum.map((s, k) => s / cnt[k]);
  return { q, spread: q[4] - q[0], lo: bt.lo, hi: bt.hi, p: bt.p, n: cnt.reduce((a, b) => a + b, 0) };
}

// Média do retorno seguinte (pb) por categoria (features categóricas).
export function catMeans(P: Panel, id: string, h: number) {
  const x = P.x[id], y = P.y[h], out: { cat: number; mean: number; lo: number; hi: number; p: number; n: number }[] = [];
  // referência: média incondicional (as categorias comparam-se com ela, não com zero)
  let all = 0, na = 0; for (let r = 0; r < y.length; r++) if (Number.isFinite(x[r]) && Number.isFinite(y[r])) { all += y[r] * 100; na++; }
  const base = na ? all / na : 0;
  for (const cat of [1, 2, 3, 4]) {
    const weeks = new Map<number, S>(); let s = 0, n = 0;
    for (let r = 0; r < y.length; r++) if (x[r] === cat && Number.isFinite(y[r])) {
      const v = y[r] * 100 - base; s += v; n++;
      const w = Math.floor(P.t[r] / WEEK), W = weeks.get(w) ?? zS(); W.s += v; W.n++; weeks.set(w, W);
    }
    const bt = boot([...weeks.values()], zS, aS, (a) => a.s / a.n);
    if (bt && n) out.push({ cat, mean: s / n, lo: bt.lo, hi: bt.hi, p: bt.p, n });
  }
  return { base, cats: out };
}

// Benjamini–Hochberg: q-valor de cada p (mesma ordem).
export function bhQ(ps: number[]): number[] {
  const m = ps.length, idx = ps.map((p, k) => [p, k] as const).sort((a, b) => a[0] - b[0]), q = new Array(m);
  let min = 1;
  for (let r = m - 1; r >= 0; r--) { const [p, k] = idx[r]; min = Math.min(min, p * m / (r + 1)); q[k] = min; }
  return q;
}

export const COIN_FEATURES = [...FEATURES.filter((f) => f.kind === 'num').map((f) => f.id), ...CROSS.filter((c) => c.scope === 'moeda').map((c) => c.id)];
export const MARKET_FEATURES = CROSS.filter((c) => c.scope === 'mercado').map((c) => c.id);
export const CAT_FEATURES = FEATURES.filter((f) => f.kind === 'cat').map((f) => f.id);
