// backtest/events/core.ts — estudo de eventos intradiário (pré-registo: docs/estudo-eventos-catalogo.md, v1).
// Puro: recebe velas de 3 min (com volume comprador agressor), funding e OI; devolve eventos com o percurso a seguir.
// Sem rede. Decide-se sempre no fecho de uma vela e entra-se na abertura da vela de 3 min seguinte.

export const M3 = 180_000, M15 = 900_000, H1 = 3_600_000, H4 = 14_400_000, DAY = 86_400_000;

export interface K3 { t: Float64Array; o: Float64Array; h: Float64Array; l: Float64Array; c: Float64Array; v: Float64Array; tb: Float64Array; n: number }
export interface Agg { t: Float64Array; o: Float64Array; h: Float64Array; l: Float64Array; c: Float64Array; v: Float64Array; tb: Float64Array; end: Int32Array; n: number }

// Agrega velas de 3 min num período maior. `end[j]` = índice da última vela de 3 min do grupo (onde se decide).
// Só grupos completos (todas as velas de 3 min presentes), para não decidir a meio de um buraco.
export function aggregate(k: K3, period: number): Agg {
  const per = period / M3;
  const tt: number[] = [], oo: number[] = [], hh: number[] = [], ll: number[] = [], cc: number[] = [], vv: number[] = [], bb: number[] = [], ee: number[] = [];
  let i = 0;
  while (i < k.n) {
    const g = Math.floor(k.t[i] / period) * period;
    let j = i, h = -Infinity, l = Infinity, v = 0, b = 0;
    while (j < k.n && k.t[j] < g + period) { if (k.h[j] > h) h = k.h[j]; if (k.l[j] < l) l = k.l[j]; v += k.v[j]; b += k.tb[j]; j++; }
    if (j - i === per && k.t[i] === g) { tt.push(g); oo.push(k.o[i]); hh.push(h); ll.push(l); cc.push(k.c[j - 1]); vv.push(v); bb.push(b); ee.push(j - 1); }
    i = j;
  }
  return { t: Float64Array.from(tt), o: Float64Array.from(oo), h: Float64Array.from(hh), l: Float64Array.from(ll), c: Float64Array.from(cc), v: Float64Array.from(vv), tb: Float64Array.from(bb), end: Int32Array.from(ee), n: tt.length };
}

// ── indicadores ──────────────────────────────────────────────────────────────────────────────────────────────────
export function atrWilder(a: Agg, p = 14): Float64Array {
  const out = new Float64Array(a.n).fill(NaN);
  let s = 0;
  for (let j = 1; j < a.n; j++) {
    const tr = Math.max(a.h[j] - a.l[j], Math.abs(a.h[j] - a.c[j - 1]), Math.abs(a.l[j] - a.c[j - 1]));
    if (j <= p) { s += tr; if (j === p) out[j] = s / p; } else out[j] = (out[j - 1] * (p - 1) + tr) / p;
  }
  return out;
}
export function ema(x: Float64Array, p: number): Float64Array {
  const out = new Float64Array(x.length).fill(NaN), k = 2 / (p + 1);
  let s = 0;
  for (let j = 0; j < x.length; j++) {
    if (j < p) { s += x[j]; if (j === p - 1) out[j] = s / p; } else out[j] = x[j] * k + out[j - 1] * (1 - k);
  }
  return out;
}
export function rsiWilder(c: Float64Array, p = 14): Float64Array {
  const out = new Float64Array(c.length).fill(NaN);
  let g = 0, l = 0;
  for (let j = 1; j < c.length; j++) {
    const d = c[j] - c[j - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (j <= p) { g += up; l += dn; if (j === p) { g /= p; l /= p; out[j] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } }
    else { g = (g * (p - 1) + up) / p; l = (l * (p - 1) + dn) / p; out[j] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  }
  return out;
}
// Máximo / mínimo das `w` velas ANTERIORES (exclui a atual).
export function prevMax(x: Float64Array, w: number): Float64Array {
  const out = new Float64Array(x.length).fill(NaN), dq: number[] = [];
  for (let j = 0; j < x.length; j++) {
    while (dq.length && dq[0] < j - w) dq.shift();
    if (j >= w) out[j] = x[dq[0]];
    while (dq.length && x[dq[dq.length - 1]] <= x[j]) dq.pop();
    dq.push(j);
  }
  return out;
}
export function prevMin(x: Float64Array, w: number): Float64Array {
  const neg = x.map((v) => -v), m = prevMax(neg, w);
  return m.map((v) => -v);
}
// Percentil (0–1) de cada valor face às `w` observações ANTERIORES válidas. NaN até haver `minN`.
export function rollingPct(x: Float64Array, w: number, minN = 200): Float64Array {
  const out = new Float64Array(x.length).fill(NaN), win: number[] = [], sorted: number[] = [];
  const lb = (v: number) => { let a = 0, b = sorted.length; while (a < b) { const m = (a + b) >> 1; if (sorted[m] < v) a = m + 1; else b = m; } return a; };
  for (let j = 0; j < x.length; j++) {
    const v = x[j];
    if (!Number.isFinite(v)) continue;
    if (sorted.length >= minN) {
      const lo = lb(v);
      let hi = lo; while (hi < sorted.length && sorted[hi] === v) hi++;
      out[j] = (lo + (hi - lo) / 2) / sorted.length;
    }
    win.push(v); sorted.splice(lb(v), 0, v);
    if (win.length > w) { const old = win.shift()!; sorted.splice(lb(old), 1); }
  }
  return out;
}

// Índice da última vela agregada COMPLETA no fecho da vela de 3 min k (−1 se nenhuma).
export function lastClosed(k: K3, a: Agg, period: number): Int32Array {
  const out = new Int32Array(k.n).fill(-1);
  let j = -1;
  for (let i = 0; i < k.n; i++) {
    const T = k.t[i] + M3;
    while (j + 1 < a.n && a.t[j + 1] + period <= T) j++;
    out[i] = j;
  }
  return out;
}

export const session = (t: number) => { const h = new Date(t).getUTCHours(); return h < 7 ? 0 : h < 13 ? 1 : h < 21 ? 2 : 3; };

// ── contexto ─────────────────────────────────────────────────────────────────────────────────────────────────────
export interface Ctx {
  k15: Agg; k1h: Agg; k4h: Agg;
  atr1h: Float64Array; volT: Int8Array; trend4h: Int8Array;   // por vela de 1 h / 4 h
  i1h: Int32Array; i4h: Int32Array;                            // última vela fechada, por vela de 3 min
}
export function buildCtx(k: K3): Ctx {
  const k15 = aggregate(k, M15), k1h = aggregate(k, H1), k4h = aggregate(k, H4);
  const atr1h = atrWilder(k1h), atr4h = atrWilder(k4h), e50 = ema(k4h.c, 50);
  const pct = rollingPct(atr1h, 720, 240);
  const volT = new Int8Array(k1h.n).fill(-1);
  for (let j = 0; j < k1h.n; j++) if (Number.isFinite(pct[j])) volT[j] = pct[j] < 1 / 3 ? 0 : pct[j] < 2 / 3 ? 1 : 2;
  const trend4h = new Int8Array(k4h.n).fill(-2);
  for (let j = 6; j < k4h.n; j++) {
    if (!Number.isFinite(e50[j]) || !Number.isFinite(e50[j - 6]) || !Number.isFinite(atr4h[j])) continue;
    const slope = e50[j] - e50[j - 6];
    trend4h[j] = k4h.c[j] > e50[j] && slope > 0.5 * atr4h[j] ? 1 : k4h.c[j] < e50[j] && slope < -0.5 * atr4h[j] ? -1 : 0;
  }
  return { k15, k1h, k4h, atr1h, volT, trend4h, i1h: lastClosed(k, k1h, H1), i4h: lastClosed(k, k4h, H4) };
}

// ── gatilhos ─────────────────────────────────────────────────────────────────────────────────────────────────────
export interface Ev { trig: string; k: number; dir: 1 | -1; exitAt?: number }   // k = índice da vela de 3 min onde se decide
export interface Extra { fund: { t: number; r: number }[]; oiT: Float64Array; oi: Float64Array }

export const TRIGGERS = ['A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'B3c', 'B3r', 'B4', 'C1', 'C2', 'C3', 'C4', 'C5', 'D1', 'D2', 'D3', 'E1', 'E2', 'E3', 'E4', 'F1', 'F2', 'F3'] as const;

// Pivôs de 15 m: máximo (mínimo) local numa janela de ±w velas; só ficam conhecidos w velas depois (sem olhar para a frente).
interface Piv { j: number; p: number; type: 1 | -1; known: number }
function pivots(a: Agg, w = 4): Piv[] {
  const out: Piv[] = [];
  for (let j = w; j < a.n - w; j++) {
    let isH = true, isL = true;
    for (let d = 1; d <= w; d++) {
      if (a.h[j - d] >= a.h[j] || a.h[j + d] > a.h[j]) isH = false;
      if (a.l[j - d] <= a.l[j] || a.l[j + d] < a.l[j]) isL = false;
    }
    if (isH) out.push({ j, p: a.h[j], type: 1, known: j + w });
    if (isL) out.push({ j, p: a.l[j], type: -1, known: j + w });
  }
  return out.sort((x, y) => x.known - y.known || x.j - y.j);
}

export function findEvents(k: K3, cx: Ctx, ex: Extra): Ev[] {
  const ev: Ev[] = [];
  const { k15, k1h } = cx;
  const atrAt = (i: number) => { const j = cx.i1h[i]; return j >= 0 ? cx.atr1h[j] : NaN; };
  const okEntry = (i: number) => i + 1 < k.n && k.t[i + 1] === k.t[i] + M3;
  const push = (trig: string, i: number, dir: 1 | -1, exitAt?: number) => { if (okEntry(i) && Number.isFinite(atrAt(i))) ev.push({ trig, k: i, dir, exitAt }); };

  // séries de 15 m
  const hi96 = prevMax(k15.h, 96), lo96 = prevMin(k15.l, 96);
  const rsi = rsiWilder(k15.c);
  const n15 = k15.n;
  const bbW = new Float64Array(n15).fill(NaN), bbU = new Float64Array(n15).fill(NaN), bbL = new Float64Array(n15).fill(NaN);
  for (let j = 19; j < n15; j++) {
    let s = 0, s2 = 0; for (let d = 0; d < 20; d++) { s += k15.c[j - d]; s2 += k15.c[j - d] ** 2; }
    const m = s / 20, sd = Math.sqrt(Math.max(0, s2 / 20 - m * m));
    bbU[j] = m + 2 * sd; bbL[j] = m - 2 * sd; bbW[j] = 4 * sd / m;
  }
  const bbWmin = prevMin(bbW, 480);
  const imb15 = k15.v.map((v, j) => v > 0 ? (2 * k15.tb[j] - v) / v : NaN);
  const imbPct = rollingPct(imb15, 2880);
  const z = new Float64Array(n15).fill(NaN);
  for (let j = 95; j < n15; j++) {
    let pv = 0, vv = 0, s = 0, s2 = 0;
    for (let d = 0; d < 96; d++) { const q = j - d, tp = (k15.h[q] + k15.l[q] + k15.c[q]) / 3; pv += tp * k15.v[q]; vv += k15.v[q]; s += k15.c[q]; s2 += k15.c[q] ** 2; }
    const sd = Math.sqrt(Math.max(0, s2 / 96 - (s / 96) ** 2));
    if (vv > 0 && sd > 0) z[j] = (k15.c[j] - pv / vv) / sd;
  }
  const atr15 = (j: number) => atrAt(k15.end[j]);
  const cont15 = (j: number) => j > 0 && k15.t[j] === k15.t[j - 1] + M15;

  // A1, A5, E3, C5 (todos partem de um novo extremo de 24 h no fecho de 15 m)
  const a1: { j: number; dir: 1 | -1; lvl: number }[] = [];
  const oiAt = (t: number) => { let a = 0, b = ex.oiT.length - 1; if (b < 0 || ex.oiT[0] > t) return NaN; while (a < b) { const m = (a + b + 1) >> 1; if (ex.oiT[m] <= t) a = m; else b = m - 1; } return t - ex.oiT[a] <= 15 * 60_000 ? ex.oi[a] : NaN; };
  const piv = pivots(k15);
  let pp = 0; const knownPiv: Piv[] = [];
  for (let j = 1; j < n15; j++) {
    while (pp < piv.length && piv[pp].known <= j) knownPiv.push(piv[pp++]);
    if (!cont15(j) || !Number.isFinite(hi96[j])) continue;
    const a = atr15(j); if (!Number.isFinite(a)) continue;
    const i = k15.end[j];
    const upBreak = k15.c[j] > hi96[j] && k15.c[j - 1] <= hi96[j - 1];
    const dnBreak = k15.c[j] < lo96[j] && k15.c[j - 1] >= lo96[j - 1];
    for (const [brk, dir, lvl] of [[upBreak, 1, hi96[j]], [dnBreak, -1, lo96[j]]] as [boolean, 1 | -1, number][]) {
      if (!brk) continue;
      push('A1', i, dir); a1.push({ j, dir, lvl });
      const tEnd = k15.t[j] + M15, o1 = oiAt(tEnd), o0 = oiAt(tEnd - H1);
      if (Number.isFinite(o1) && Number.isFinite(o0) && o1 / o0 - 1 >= 0.01) push('E3', i, dir);
      // C5: divergência face ao pivô anterior do mesmo lado nas últimas 24 h (≥ 8 velas antes)
      for (let q = knownPiv.length - 1; q >= 0; q--) {
        const pv = knownPiv[q];
        if (pv.j < j - 96) break;
        if (pv.type !== dir || pv.j > j - 8) continue;
        if (Number.isFinite(rsi[pv.j]) && Number.isFinite(rsi[j]) && (dir > 0 ? rsi[j] < rsi[pv.j] : rsi[j] > rsi[pv.j])) push('C5', i, (-dir) as 1 | -1);
        break;
      }
    }
  }
  // A5: reteste do nível de A1 em ≤ 8 velas de 15 m sem fechar do outro lado
  for (const b of a1) {
    for (let j = b.j + 1; j <= Math.min(n15 - 1, b.j + 8); j++) {
      const a = atr15(j); if (!Number.isFinite(a)) break;
      if (b.dir > 0 ? k15.c[j] < b.lvl : k15.c[j] > b.lvl) break;
      const touched = b.dir > 0 ? k15.l[j] <= b.lvl + 0.1 * a : k15.h[j] >= b.lvl - 0.1 * a;
      if (touched) { push('A5', k15.end[j], b.dir); break; }
    }
  }

  // A2: rutura falhada do extremo de 24 h, em velas de 3 min (nível = extremo das últimas 24 h de 15 m fechadas)
  {
    const i15 = lastClosed(k, k15, M15);
    let cool = [-Infinity, -Infinity];
    for (let i = 0; i < k.n; i++) {
      const j = i15[i]; if (j < 1) continue;
      const a = atrAt(i); if (!Number.isFinite(a)) continue;
      // o extremo de 24 h a incluir a vela j: max(hi96[j], h[j])
      const H = Math.max(hi96[j], k15.h[j]), L = Math.min(lo96[j], k15.l[j]);
      if (!Number.isFinite(H)) continue;
      for (const dir of [1, -1] as const) {
        const side = dir > 0 ? 0 : 1;
        if (k.t[i] < cool[side]) continue;
        const pierced = dir > 0 ? k.h[i] >= H + 0.1 * a : k.l[i] <= L - 0.1 * a;
        if (!pierced) continue;
        for (let q = i; q <= Math.min(k.n - 1, i + 2); q++) {
          if (dir > 0 ? k.c[q] < H : k.c[q] > L) { push('A2', q, (-dir) as 1 | -1); cool[side] = k.t[q] + 2 * H1; break; }
        }
      }
    }
  }

  // A3: rejeição do máximo/mínimo do dia UTC anterior, em 15 m (uma vez por dia e lado)
  {
    const dayHi = new Map<number, number>(), dayLo = new Map<number, number>();
    for (let j = 0; j < n15; j++) { const d = Math.floor(k15.t[j] / DAY); dayHi.set(d, Math.max(dayHi.get(d) ?? -Infinity, k15.h[j])); dayLo.set(d, Math.min(dayLo.get(d) ?? Infinity, k15.l[j])); }
    const done = new Set<string>();
    for (let j = 1; j < n15; j++) {
      if (!cont15(j)) continue;
      const d = Math.floor(k15.t[j] / DAY), pdh = dayHi.get(d - 1), pdl = dayLo.get(d - 1), a = atr15(j);
      if (pdh == null || pdl == null || !Number.isFinite(a)) continue;
      if (!done.has(d + 'h') && k15.c[j - 1] < pdh && k15.h[j] >= pdh && k15.c[j] < pdh && k15.c[j] <= k15.h[j] - 0.3 * a) { push('A3', k15.end[j], -1); done.add(d + 'h'); }
      if (!done.has(d + 'l') && k15.c[j - 1] > pdl && k15.l[j] <= pdl && k15.c[j] > pdl && k15.c[j] >= k15.l[j] + 0.3 * a) { push('A3', k15.end[j], 1); done.add(d + 'l'); }
    }
  }

  // A4: atravessa um número redondo (passo = 10^round(log10(1% do preço))) e fecha ≥ 0,2 ATR para lá
  for (let j = 1; j < n15; j++) {
    if (!cont15(j)) continue;
    const a = atr15(j); if (!Number.isFinite(a)) continue;
    const step = 10 ** Math.round(Math.log10(0.01 * k15.c[j - 1]));
    const c0 = k15.c[j - 1], c1 = k15.c[j];
    if (c1 > c0) { const m = Math.ceil(c0 / step) * step; if (m <= c1 && c1 - m >= 0.2 * a && m > c0) push('A4', k15.end[j], 1); }
    else if (c1 < c0) { const m = Math.floor(c0 / step) * step; if (m >= c1 && m - c1 >= 0.2 * a && m < c0) push('A4', k15.end[j], -1); }
  }

  // B1: squeeze das Bandas de Bollinger (largura no mínimo de 5 dias nas últimas 8 velas) e fecho fora da banda
  {
    let lastSq = -1, used = -1;
    for (let j = 1; j < n15; j++) {
      if (Number.isFinite(bbWmin[j]) && bbW[j] <= bbWmin[j]) lastSq = j;
      if (!cont15(j) || lastSq < 0 || j - lastSq > 8 || used === lastSq || !Number.isFinite(bbU[j])) continue;
      if (k15.c[j] > bbU[j]) { push('B1', k15.end[j], 1); used = lastSq; }
      else if (k15.c[j] < bbL[j]) { push('B1', k15.end[j], -1); used = lastSq; }
    }
  }

  // B2: NR7 em 1 h, depois o primeiro fecho de 15 m fora do seu máximo/mínimo nas 4 h seguintes
  {
    const j15ByT = new Map<number, number>(); for (let j = 0; j < n15; j++) j15ByT.set(k15.t[j], j);
    for (let q = 6; q < k1h.n; q++) {
      const r = k1h.h[q] - k1h.l[q];
      let nr = true; for (let d = 1; d <= 6; d++) if (k1h.h[q - d] - k1h.l[q - d] <= r) { nr = false; break; }
      if (!nr) continue;
      for (let s = 0; s < 16; s++) {
        const j = j15ByT.get(k1h.t[q] + H1 + s * M15); if (j == null) break;
        if (k15.c[j] > k1h.h[q]) { push('B2', k15.end[j], 1); break; }
        if (k15.c[j] < k1h.l[q]) { push('B2', k15.end[j], -1); break; }
      }
    }
  }

  // B3: salto de 3 min (≥ 1 ATR de 1 h, volume ≥ 5× a mediana das últimas 24 h): continuação e reversão
  {
    const W = 480; const vols: number[] = [];
    for (let i = 0; i < k.n; i++) {
      if (vols.length >= W) {
        const a = atrAt(i), mv = k.c[i] - k.o[i];
        if (Number.isFinite(a) && Math.abs(mv) >= a) {
          const med = [...vols].sort((x, y) => x - y)[W >> 1];
          if (k.v[i] >= 5 * med) { const d = (mv > 0 ? 1 : -1) as 1 | -1; push('B3c', i, d); push('B3r', i, (-d) as 1 | -1); }
        }
      }
      vols.push(k.v[i]); if (vols.length > W) vols.shift();
    }
  }

  // B4: intervalo da primeira hora de cada sessão (Ásia 00, Europa 07, EUA 13 UTC); primeiro fecho de 15 m fora dele
  {
    const j15ByT = new Map<number, number>(); for (let j = 0; j < n15; j++) j15ByT.set(k15.t[j], j);
    const d0 = Math.floor(k15.t[0] / DAY), d1 = Math.floor(k15.t[n15 - 1] / DAY);
    for (let d = d0; d <= d1; d++) for (const [startH, endH] of [[0, 7], [7, 13], [13, 21]]) {
      const t0 = d * DAY + startH * H1;
      let hi = -Infinity, lo = Infinity, ok = true;
      for (let s = 0; s < 4; s++) { const j = j15ByT.get(t0 + s * M15); if (j == null) { ok = false; break; } hi = Math.max(hi, k15.h[j]); lo = Math.min(lo, k15.l[j]); }
      if (!ok) continue;
      for (let t = t0 + H1; t < d * DAY + endH * H1; t += M15) {
        const j = j15ByT.get(t); if (j == null) break;
        if (k15.c[j] > hi) { push('B4', k15.end[j], 1); break; }
        if (k15.c[j] < lo) { push('B4', k15.end[j], -1); break; }
      }
    }
  }

  // C1: RSI(14) de 15 m < 20 (> 80) nas últimas 8 velas e volta a cruzar 25 (75)
  for (let j = 1; j < n15; j++) {
    if (!cont15(j) || !Number.isFinite(rsi[j]) || !Number.isFinite(rsi[j - 1])) continue;
    let wasLo = false, wasHi = false;
    for (let d = 1; d <= 8 && j - d >= 0; d++) { if (rsi[j - d] < 20) wasLo = true; if (rsi[j - d] > 80) wasHi = true; }
    if (wasLo && rsi[j - 1] < 25 && rsi[j] >= 25) push('C1', k15.end[j], 1);
    if (wasHi && rsi[j - 1] > 75 && rsi[j] <= 75) push('C1', k15.end[j], -1);
  }

  // C2: distância à VWAP de 24 h ≥ 2,5 desvios (primeiro cruzamento)
  for (let j = 1; j < n15; j++) {
    if (!cont15(j) || !Number.isFinite(z[j]) || !Number.isFinite(z[j - 1])) continue;
    if (z[j] >= 2.5 && z[j - 1] < 2.5) push('C2', k15.end[j], -1);
    if (z[j] <= -2.5 && z[j - 1] > -2.5) push('C2', k15.end[j], 1);
  }

  // C3 engolfo e C4 pavio, no extremo de 24 h (até 0,5 ATR dele, extremo a incluir a vela atual)
  for (let j = 1; j < n15; j++) {
    if (!cont15(j) || !Number.isFinite(hi96[j])) continue;
    const a = atr15(j); if (!Number.isFinite(a)) continue;
    const H = Math.max(hi96[j], k15.h[j]), L = Math.min(lo96[j], k15.l[j]);
    const o0 = k15.o[j - 1], c0 = k15.c[j - 1], o1 = k15.o[j], c1 = k15.c[j];
    const nearLo = k15.l[j] - L <= 0.5 * a, nearHi = H - k15.h[j] <= 0.5 * a;
    if (nearLo && c0 < o0 && c1 > o1 && o1 <= c0 && c1 >= o0) push('C3', k15.end[j], 1);
    if (nearHi && c0 > o0 && c1 < o1 && o1 >= c0 && c1 <= o0) push('C3', k15.end[j], -1);
    const rng = k15.h[j] - k15.l[j];
    if (rng > 0) {
      const lowW = Math.min(o1, c1) - k15.l[j], upW = k15.h[j] - Math.max(o1, c1);
      if (nearLo && lowW >= (2 / 3) * rng) push('C4', k15.end[j], 1);
      if (nearHi && upW >= (2 / 3) * rng) push('C4', k15.end[j], -1);
    }
  }

  // D1 topo/fundo duplo, D2 ombro-cabeça-ombro, D3 triângulo (pivôs de 15 m, conhecidos só w velas depois)
  {
    const seq: Piv[] = []; let pq = 0;
    const armed: { kind: 'D1' | 'D2' | 'D3'; dir: 1 | -1; lvl: number; until: number; key: string }[] = [];
    const usedKeys = new Set<string>();
    for (let j = 1; j < n15; j++) {
      while (pq < piv.length && piv[pq].known <= j) {
        const p = piv[pq++];
        // sequência alternada: se dois do mesmo tipo seguidos, fica o mais extremo
        const last = seq[seq.length - 1];
        if (last && last.type === p.type) { if (p.type > 0 ? p.p >= last.p : p.p <= last.p) seq[seq.length - 1] = p; }
        else seq.push(p);
        if (seq.length > 6) seq.shift();
        const a = atr15(j); if (!Number.isFinite(a)) continue;
        const s = seq, L = s.length;
        if (L >= 3) {
          const [p1, m, p2] = [s[L - 3], s[L - 2], s[L - 1]];
          if (p1.type === p2.type && Math.abs(p1.p - p2.p) <= 0.3 * a && p2.j - p1.j >= 8) {
            const key = `D1${p1.j}-${p2.j}`;
            if (!usedKeys.has(key)) armed.push({ kind: 'D1', dir: (-p2.type) as 1 | -1, lvl: m.p, until: j + 48, key });
          }
        }
        if (L >= 5) {
          const [h1, l1, h2, l2, h3] = s.slice(L - 5);
          if (h1.type === h3.type && (h2.type > 0 ? h2.p > Math.max(h1.p, h3.p) : h2.p < Math.min(h1.p, h3.p)) && Math.abs(h1.p - h3.p) <= 0.5 * a && Math.abs(l1.p - l2.p) <= 0.5 * a) {
            const key = `D2${h1.j}-${h3.j}`;
            if (!usedKeys.has(key)) armed.push({ kind: 'D2', dir: (-h3.type) as 1 | -1, lvl: (l1.p + l2.p) / 2, until: j + 48, key });
          }
        }
        if (L >= 4) {
          const q = s.slice(L - 4), hs = q.filter((x) => x.type > 0), ls = q.filter((x) => x.type < 0);
          if (hs.length === 2 && ls.length === 2 && hs[1].p < hs[0].p && ls[1].p > ls[0].p) {
            const key = `D3${q[0].j}-${q[3].j}`;
            if (!usedKeys.has(key)) { armed.push({ kind: 'D3', dir: 1, lvl: hs[1].p, until: j + 32, key: key + 'u' }); armed.push({ kind: 'D3', dir: -1, lvl: ls[1].p, until: j + 32, key: key + 'd' }); }
          }
        }
      }
      if (!cont15(j)) continue;
      for (let q = armed.length - 1; q >= 0; q--) {
        const x = armed[q];
        if (j > x.until || usedKeys.has(x.key)) { armed.splice(q, 1); continue; }
        if (x.dir > 0 ? k15.c[j] > x.lvl : k15.c[j] < x.lvl) {
          push(x.kind, k15.end[j], x.dir); usedKeys.add(x.key);
          if (x.kind === 'D3') usedKeys.add(x.key.slice(0, -1) + (x.key.endsWith('u') ? 'd' : 'u'));
          armed.splice(q, 1);
        }
      }
    }
  }

  // E1 desequilíbrio extremo (continuação) e E2 absorção (reversão), em 15 m
  for (let j = 1; j < n15; j++) {
    if (!cont15(j) || !Number.isFinite(imbPct[j])) continue;
    const a = atr15(j); if (!Number.isFinite(a)) continue;
    if (imbPct[j] >= 0.98) push('E1', k15.end[j], 1);
    if (imbPct[j] <= 0.02) push('E1', k15.end[j], -1);
    const mv = Math.abs(k15.c[j] - k15.o[j]);
    if (mv < 0.2 * a) {
      if (imbPct[j] <= 0.05) push('E2', k15.end[j], 1);
      if (imbPct[j] >= 0.95) push('E2', k15.end[j], -1);
    }
  }

  // E4: funding no 5% extremo (último liquidado, face aos 90 anteriores), 2 h antes da liquidação seguinte → contra quem paga
  {
    const fr = Float64Array.from(ex.fund.map((f) => f.r)), fp = rollingPct(fr, 90, 60);
    for (let q = 0; q + 1 < ex.fund.length; q++) {
      if (!Number.isFinite(fp[q])) continue;
      const next = ex.fund[q + 1].t, tDec = next - 2 * H1 - M3;   // decide no fecho da vela de 3 min que acaba 2 h antes
      const i = bsearchT(k, tDec); if (i < 0) continue;
      if (fp[q] >= 0.95 && ex.fund[q].r > 0) push('E4', i, -1, next);
      if (fp[q] <= 0.05 && ex.fund[q].r < 0) push('E4', i, 1, next);
    }
  }

  // F1: desequilíbrio dos primeiros 3 min de cada quarto de hora no 10% extremo (face aos 2880 quartos anteriores)
  {
    const idx: number[] = [], vals: number[] = [];
    for (let i = 0; i < k.n; i++) if (k.t[i] % M15 === 0 && k.v[i] > 0) { idx.push(i); vals.push((2 * k.tb[i] - k.v[i]) / k.v[i]); }
    const p = rollingPct(Float64Array.from(vals), 2880);
    for (let q = 0; q < idx.length; q++) {
      if (!Number.isFinite(p[q])) continue;
      if (p[q] >= 0.9) push('F1', idx[q], 1);
      if (p[q] <= 0.1) push('F1', idx[q], -1);
    }
  }

  // F2: primeira meia hora da sessão com movimento ≥ 0,5 ATR → continuação até ao fim da sessão
  {
    const d0 = Math.floor(k.t[0] / DAY), d1 = Math.floor(k.t[k.n - 1] / DAY);
    for (let d = d0; d <= d1; d++) for (const [sh, eh] of [[0, 7], [7, 13], [13, 21]]) {
      const i0 = bsearchT(k, d * DAY + sh * H1), i1 = bsearchT(k, d * DAY + sh * H1 + 27 * 60_000);
      if (i0 < 0 || i1 < 0 || i1 - i0 !== 9) continue;
      const a = atrAt(i1), mv = k.c[i1] - k.o[i0];
      if (Number.isFinite(a) && Math.abs(mv) >= 0.5 * a) push('F2', i1, (mv > 0 ? 1 : -1) as 1 | -1, d * DAY + eh * H1);
    }
  }

  // F3: às 00, 08 e 16 UTC, contra o sinal do retorno da hora anterior
  for (let q = 1; q < k1h.n; q++) {
    const T = k1h.t[q] + H1, hh = new Date(T).getUTCHours();
    if (hh % 8 !== 0 || k1h.t[q] !== k1h.t[q - 1] + H1) continue;
    const r = k1h.c[q] - k1h.o[q];
    if (r !== 0) push('F3', k1h.end[q], (r > 0 ? -1 : 1) as 1 | -1);
  }

  return ev.sort((x, y) => x.k - y.k);
}

// Índice da vela de 3 min que começa exatamente em t, ou −1.
export function bsearchT(k: K3, t: number): number {
  let a = 0, b = k.n - 1;
  while (a <= b) { const m = (a + b) >> 1; if (k.t[m] === t) return m; if (k.t[m] < t) a = m + 1; else b = m - 1; }
  return -1;
}

// ── percurso depois da entrada ──────────────────────────────────────────────────────────────────────────────────
export const TPS = [0.5, 1, 1.5, 2, 3], SLS = [0.5, 1, 1.5], TLIM = [20, 80];   // ATR, ATR, velas de 3 min (60 e 240 min)
export const N_EXIT = TPS.length * SLS.length * TLIM.length;
export const exitLabel = (x: number) => { const ti = x % 2, si = Math.floor(x / 2) % 3, pi = Math.floor(x / 6); return `alvo ${TPS[pi]} / stop ${SLS[si]} ATR / ${TLIM[ti] * 3} min`; };
export const exitIndex = (tp: number, sl: number, lim: number) => TPS.indexOf(tp) * 6 + SLS.indexOf(sl) * 2 + TLIM.indexOf(lim);

export interface Path { rg: Float32Array; riskPct: Float32Array; ret: Float32Array; mfe: number; mae: number }
// Entrada na abertura da vela i+1. R bruto (antes de custos) para cada saída da grelha; riskPct = stop em % do preço.
// Stop e alvo na mesma vela → stop. Abertura já para lá do stop → sai na abertura (pode perder mais de 1 R).
export function pathFrom(k: K3, i: number, dir: 1 | -1, atr: number): Path | null {
  const e0 = i + 1, maxB = TLIM[TLIM.length - 1];
  if (e0 + maxB - 1 >= k.n || k.t[e0 + maxB - 1] !== k.t[e0] + (maxB - 1) * M3 || !(atr > 0)) return null;
  const entry = k.o[e0];
  const slHit = new Int32Array(SLS.length).fill(-1), slPx = new Float64Array(SLS.length), tpHit = new Int32Array(TPS.length).fill(-1);
  let mfe = 0, mae = 0;
  for (let b = 0; b < maxB; b++) {
    const q = e0 + b, fav = dir > 0 ? k.h[q] - entry : entry - k.l[q], adv = dir > 0 ? k.l[q] - entry : entry - k.h[q], op = dir > 0 ? k.o[q] - entry : entry - k.o[q];
    for (let s = 0; s < SLS.length; s++) if (slHit[s] < 0 && adv <= -SLS[s] * atr) { slHit[s] = b; slPx[s] = Math.min(op, -SLS[s] * atr); }
    for (let p = 0; p < TPS.length; p++) if (tpHit[p] < 0 && fav >= TPS[p] * atr) tpHit[p] = b;
    if (fav / atr > mfe) mfe = fav / atr; if (adv / atr < mae) mae = adv / atr;
  }
  const rg = new Float32Array(N_EXIT);
  for (let p = 0; p < TPS.length; p++) for (let s = 0; s < SLS.length; s++) for (let ti = 0; ti < TLIM.length; ti++) {
    const lim = TLIM[ti], sh = slHit[s], th = tpHit[p], risk = SLS[s] * atr;
    let r: number;
    if (sh >= 0 && sh < lim && (th < 0 || sh <= th)) r = slPx[s] / risk;
    else if (th >= 0 && th < lim) r = TPS[p] / SLS[s];
    else { const cl = k.c[e0 + lim - 1]; r = (dir > 0 ? cl - entry : entry - cl) / risk; }
    rg[p * 6 + s * 2 + ti] = r;
  }
  const riskPct = Float32Array.from(SLS.map((s) => s * atr / entry * 100));
  const ret = Float32Array.from([5, 20, 80].map((b) => { const cl = k.c[e0 + b - 1]; return (dir > 0 ? cl / entry - 1 : 1 - cl / entry) * 100; }));
  return { rg, riskPct, ret, mfe, mae };
}

export const COSTS = { otimista: 0.10, base: 0.17, conservador: 0.25 } as const;
export const netR = (rg: number, riskPct: number, cost: number) => rg - cost / riskPct;

// Gerador pseudoaleatório determinístico (para as entradas ao acaso serem reprodutíveis).
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ── estatística ─────────────────────────────────────────────────────────────────────────────────────────────────
// Benjamini-Hochberg: devolve o maior p aceite (ou −1). Os p acima dele são rejeitados.
export function bhThreshold(ps: number[], q: number): number {
  const s = [...ps].sort((a, b) => a - b), m = s.length;
  let thr = -1;
  for (let i = 0; i < m; i++) if (s[i] <= (q * (i + 1)) / m) thr = s[i];
  return thr;
}
export function normSf(z: number) {   // P(Z > z)
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? p : 1 - p;
}
