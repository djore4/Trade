// backtest/cascade/core.ts — Cascade Fade com entrada maker (docs/preregisto-cascade-fade.md). Puro, sem I/O.
//
// Evento numa vela de 15 min (agregada de 5 velas de 3 min completas): amplitude > k × ATR, volume > k × média
// e OI a cair em 2 h. Ordem limite contra a vela, viva 1 h a partir de 3 min depois do fecho; stop para lá do
// extremo da vela; alvo a N R (maker); 4 h de tempo máximo. Simulação a 3 min.
import { rng } from '../engine.ts';
import { liqDistance, tradeCostPct, type Fees, type LabTrade } from '../lab/core.ts';
import { levFor, type RTrade } from '../range/core.ts';
import { M3, type Cols, type OiCols } from '../range/data.ts';

export const M15 = 900_000;
const H1 = 3_600_000;

export const CP = {
  atrN: 14, volN: 20, oiLagMs: 2 * H1, oiStaleMs: M15,
  bufPct: 0.05, bufK: 0.1, minStopK: 0.5, minStop: 0.003, maxStop: 0.04,
  maxHoldMs: 4 * H1, liveBars: 20, latencyBars: 1, mmr: 0.5,
};

export interface CVariant { id: string; rangeK: number; volK: number; oiDrop: number | null; offK: number; taker: boolean; tpR: number }
const BASE: Omit<CVariant, 'id'> = { rangeK: 1.8, volK: 2.2, oiDrop: -1, offK: 0.25, taker: false, tpR: 1.5 };
export const VARIANTS: CVariant[] = [
  { id: 'cf-main', ...BASE },
  { id: 'cf-close', ...BASE, offK: 0 },
  { id: 'cf-taker', ...BASE, taker: true },
  { id: 'cf-tp1', ...BASE, tpR: 1 },
  { id: 'cf-tp25', ...BASE, tpR: 2.5 },
  { id: 'cf-nooi', ...BASE, oiDrop: null },
  { id: 'cf-strict', ...BASE, rangeK: 2.5, volK: 3, oiDrop: -2 },
];
export const MAIN_ID = 'cf-main';
export const VARIANT_NAMES: Record<string, string> = {
  'cf-main': 'Principal: limite a 0,25 ATR, alvo 1,5 R', 'cf-close': 'Limite no fecho', 'cf-taker': 'A mercado (taker)',
  'cf-tp1': 'Alvo 1 R', 'cf-tp25': 'Alvo 2,5 R', 'cf-nooi': 'Sem filtro de OI', 'cf-strict': 'Só cascatas grandes',
};

// ── velas de 15 min ──────────────────────────────────────────────────────
export interface Bars15 { t: Float64Array; o: Float64Array; h: Float64Array; l: Float64Array; c: Float64Array; v: Float64Array; j0: Int32Array; atr: Float64Array; volAvg: Float64Array; n: number }

export function build15(k3: Cols): Bars15 {
  const idx: number[] = [];
  for (let j = 0; j + 4 < k3.n; j++) {
    if (k3.t[j] % M15 !== 0) continue;
    if (k3.t[j + 4] - k3.t[j] === 4 * M3) idx.push(j);
  }
  const n = idx.length, t = new Float64Array(n), o = new Float64Array(n), h = new Float64Array(n), l = new Float64Array(n), c = new Float64Array(n), v = new Float64Array(n);
  const j0 = Int32Array.from(idx), atr = new Float64Array(n).fill(NaN), volAvg = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const j = idx[i];
    t[i] = k3.t[j]; o[i] = k3.o[j]; c[i] = k3.c[j + 4];
    let hi = -Infinity, lo = Infinity, vs = 0;
    for (let q = j; q < j + 5; q++) { if (k3.h[q] > hi) hi = k3.h[q]; if (k3.l[q] < lo) lo = k3.l[q]; vs += k3.v[q]; }
    h[i] = hi; l[i] = lo; v[i] = vs;
  }
  // ATR = média do true range das últimas 14 velas fechadas, incluindo a própria (como o csATR do f2c)
  const tr = new Float64Array(n);
  for (let i = 0; i < n; i++) tr[i] = i === 0 ? h[i] - l[i] : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
  let s = 0;
  for (let i = 0; i < n; i++) { s += tr[i]; if (i >= CP.atrN) s -= tr[i - CP.atrN]; if (i >= CP.atrN - 1) atr[i] = s / CP.atrN; }
  let vsum = 0;
  for (let i = 0; i < n; i++) { if (i >= CP.volN) { volAvg[i] = vsum / CP.volN; vsum -= v[i - CP.volN]; } vsum += v[i]; }
  return { t, o, h, l, c, v, j0, atr, volAvg, n };
}

// Última leitura de OI com hora ≤ t, se não tiver mais de 15 min.
export function oiAt(oi: OiCols, t: number): number | null {
  let lo = 0, hi = oi.n;
  while (lo < hi) { const m = (lo + hi) >> 1; if (oi.t[m] <= t) lo = m + 1; else hi = m; }
  const k = lo - 1;
  if (k < 0 || t - oi.t[k] > CP.oiStaleMs) return null;
  return oi.oi[k];
}

export interface CEvent { i: number; tClose: number; dir: 1 | -1; o: number; h: number; l: number; c: number; atr: number; oiChg: number | null }

export function detectEvents(b: Bars15, oi: OiCols, v: Pick<CVariant, 'rangeK' | 'volK' | 'oiDrop'>, fromMs: number, toMs: number): CEvent[] {
  const out: CEvent[] = [];
  for (let i = 1; i < b.n; i++) {
    const tClose = b.t[i] + M15;
    if (tClose < fromMs || tClose > toMs) continue;
    const atr = b.atr[i], va = b.volAvg[i];
    if (!(atr > 0) || !(va > 0)) continue;
    if (b.h[i] - b.l[i] <= v.rangeK * atr || b.v[i] <= v.volK * va) continue;
    let oiChg: number | null = null;
    const a = oiAt(oi, tClose), z = oiAt(oi, tClose - CP.oiLagMs);
    if (a != null && z != null) oiChg = (a / z - 1) * 100;
    if (v.oiDrop != null && (oiChg == null || oiChg >= v.oiDrop)) continue;
    if (b.c[i] === b.o[i]) continue;
    out.push({ i, tClose, dir: b.c[i] < b.o[i] ? 1 : -1, o: b.o[i], h: b.h[i], l: b.l[i], c: b.c[i], atr, oiChg });
  }
  return out;
}

// ── plano da ordem ───────────────────────────────────────────────────────
export interface Plan { price: number; stop: number; tp: number; dist: number }

// price = preço limite (ou a entrada a mercado no taker). Stop pelo extremo da vela − folga e a ≥ 0,5 ATR.
export function planOrder(e: CEvent, price: number, tpR: number): Plan | null {
  const d = e.dir, buf = Math.max(CP.bufPct / 100 * e.c, CP.bufK * e.atr);
  const ext = d > 0 ? e.l - buf : e.h + buf, minS = price - d * CP.minStopK * e.atr;
  const stop = d > 0 ? Math.min(ext, minS) : Math.max(ext, minS);
  const dist = d * (price - stop);
  if (!(dist > 0) || dist / price < CP.minStop || dist / price > CP.maxStop) return null;
  return { price, stop, tp: price + d * tpR * dist, dist };
}

const fundSum = (f: { t: number; r: number }[], t0: number, t1: number) => {
  let lo = 0, hi = f.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (f[m].t <= t0) lo = m + 1; else hi = m; }
  let s = 0;
  for (let i = lo; i < f.length && f[i].t <= t1; i++) s += f[i].r;
  return s;
};

// Posição aberta na vela jF ao preço entry; o risco (1 R) é a distância planeada no momento da ordem.
function runExit(sym: string, setup: string, dir: 1 | -1, entry: number, p: Plan, jF: number, maker: boolean, k3: Cols,
  fund: { t: number; r: number }[], fees: Fees, evId: number, evExt: number): RTrade | null {
  const stopFrac = p.dist / p.price, lev = levFor(stopFrac), ld = liqDistance(lev, CP.mmr), liq = entry * (1 - dir * ld);
  const tE = k3.t[jF];
  for (let j = jF; j < k3.n; j++) {
    const o = k3.o[j], h = k3.h[j], l = k3.l[j];
    let exit: number | null = null, reason: LabTrade['reason'] = 'stop';
    if (dir > 0 ? l <= p.stop : h >= p.stop) {
      exit = dir > 0 ? Math.min(p.stop, o) : Math.max(p.stop, o);
      if (j === jF) exit = dir > 0 ? Math.min(p.stop, entry) : Math.max(p.stop, entry);
      if (dir > 0 ? exit <= liq : exit >= liq) { exit = entry - dir * entry / lev; reason = 'liq'; }
    } else if (j > jF && (dir > 0 ? h >= p.tp : l <= p.tp)) { exit = p.tp; reason = 'tp'; }
    else if (k3.t[j] + M3 - tE >= CP.maxHoldMs || (j + 1 < k3.n && k3.t[j + 1] - k3.t[j] > 30 * M3)) { exit = k3.c[j]; reason = 'time'; }
    if (exit == null) continue;
    const tX = k3.t[j] + M3, stopPct = stopFrac * 100;
    const grossR = dir * (exit - entry) / p.dist;
    const costR = tradeCostPct({ costRT: 0, fees }, maker, reason) / stopPct;
    const fundR = dir * fundSum(fund, tE, tX) * 100 / stopPct;
    return {
      symbol: sym, setup, dir, t: tE, entryT: tE, exitT: tX, j0: jF, entry, stop0: p.stop, exit, reason,
      ...(maker ? { maker: true } : {}), stopPct, grossR, costR, fundR, r: grossR - costR - fundR, tp: p.tp, lev, levelId: evId, lvlPrice: evExt,
    };
  }
  return null;
}

// Índice da vela de 3 min que abre em t (ou -1).
function barAt(k3: Cols, t: number, hint: number): number {
  for (let j = hint; j < k3.n && k3.t[j] <= t; j++) if (k3.t[j] === t) return j;
  return -1;
}

export interface Pending { e: CEvent; plan: Plan }

export function runVariant(v: CVariant, sym: string, k3: Cols, b: Bars15, oi: OiCols, fund: { t: number; r: number }[], fees: Fees, fromMs: number, toMs: number): RTrade[] {
  const evs = detectEvents(b, oi, v, fromMs, toMs), out: RTrade[] = [];
  let busyUntil = -Infinity;
  for (const e of evs) {
    if (e.tClose < busyUntil) continue;
    const tLive = e.tClose + CP.latencyBars * M3, jL = barAt(k3, tLive, b.j0[e.i] + 5);
    if (jL < 0) continue;
    const ext = e.dir > 0 ? e.l : e.h;
    if (v.taker) {
      const entry = k3.o[jL], plan = planOrder(e, entry, v.tpR);
      if (!plan) continue;
      const tr = runExit(sym, v.id, e.dir, entry, plan, jL, false, k3, fund, fees, e.i, ext);
      if (tr) { out.push(tr); busyUntil = tr.exitT; }
      continue;
    }
    const L = e.c - e.dir * v.offK * e.atr, plan = planOrder(e, L, v.tpR);
    if (!plan) continue;
    let jF = -1, entry = 0;
    for (let j = jL; j < Math.min(k3.n, jL + CP.liveBars); j++) {
      if (k3.t[j] - tLive >= CP.liveBars * M3) break;
      if (e.dir > 0 ? k3.l[j] < L : k3.h[j] > L) { jF = j; entry = e.dir > 0 ? Math.min(L, k3.o[j]) : Math.max(L, k3.o[j]); break; }
    }
    if (jF < 0) { busyUntil = tLive + CP.liveBars * M3; continue; }
    const tr = runExit(sym, v.id, e.dir, entry, plan, jF, true, k3, fund, fees, e.i, ext);
    if (tr) { out.push(tr); busyUntil = tr.exitT; }
  }
  return out;
}

// Controlo: mesma entrada (vela, preço, tipo de ordem), mesma distância de stop e de alvo, direção sorteada.
export function randomReplay(trs: RTrade[], k3: Cols, fund: { t: number; r: number }[], fees: Fees, seed: number): RTrade[] {
  const R = rng(seed), out: RTrade[] = [];
  for (const tr of trs) {
    const dir: 1 | -1 = R() < 0.5 ? 1 : -1, d = tr.stopPct / 100 * tr.entry, tpD = Math.abs(tr.tp - tr.entry);
    const plan: Plan = { price: tr.entry, stop: tr.entry - dir * d, tp: tr.entry + dir * tpD, dist: d };
    const x = runExit(tr.symbol, 'rnd', dir, tr.entry, plan, tr.j0, !!tr.maker, k3, fund, fees, tr.levelId, tr.lvlPrice);
    if (x) out.push(x);
  }
  return out;
}
