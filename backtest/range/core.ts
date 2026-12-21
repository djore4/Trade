// backtest/range/core.ts — range trading em 15 min com entrada em 3 min (puro: sem rede nem disco).
// Regras exatas em docs/preregisto-range-3m.md. Resumo:
//  - níveis = pivôs de 15 min (5 velas de cada lado) agrupados numa zona de ±0,25 ATR; ativos com ≥ 2 pivôs;
//    expiram 48 h depois do último pivô; morrem com um fecho de 15 min para lá de 0,5 ATR ou com 2 stops;
//  - entradas: A (limite no nível, maker), B (rejeição em 3 min), C (furo e recuperação em ≤ 5 velas de 3 min);
//    controlo "rutura": a favor da quebra do nível, alvo 2 R;
//  - stop ≥ 0,4% e ≤ 1,5%; alvo meio do intervalo ou lado oposto; ganho/risco ≥ 2; tempo máximo 6 h;
//  - contexto b: nunca contra a tendência de 1 h (EMA50 e a sua inclinação em 6 h).
import { rng } from '../engine.ts';
import { liqDistance, tradeCostPct, type Fees, type LabTrade } from '../lab/core.ts';
import { M3, type Cols } from './data.ts';

const M15 = 900_000, H1 = 3_600_000, DAY = 86_400_000;

export const RP = {
  pivotN: 5, atrN: 14, zoneK: 0.25, killK: 0.5, expireMs: 48 * H1, maxStops: 2,
  minWidth: 0.01, maxWidth: 0.06, minStop: 0.004, maxStop: 0.015, minRR: 2, maxHoldMs: 6 * H1,
  sweepBars: 5, emaN: 50, emaLagH: 6, mmr: 0.5, bufPct: 0.0005, bufAtr: 0.1, brkRR: 2,
} as const;

export type EntryKind = 'A' | 'B' | 'C' | 'brk';
export interface Variant { id: string; entry: EntryKind; target: 'mid' | 'far'; ctx: 'a' | 'b' }

export const VARIANTS: Variant[] = [
  ...(['A', 'B', 'C'] as const).flatMap((entry) => (['mid', 'far'] as const).flatMap((target) => (['a', 'b'] as const).map((ctx) =>
    ({ id: `${entry}-${target}-${ctx}`, entry, target, ctx })))),
  { id: 'brk-a', entry: 'brk', target: 'far', ctx: 'a' },
  { id: 'brk-b', entry: 'brk', target: 'far', ctx: 'b' },
];
export const MAIN_ID = 'C-far-b';

export interface Level { id: number; type: 1 | -1; sum: number; cnt: number; price: number; ext: number; last: number; dead: boolean }
export interface BrkEvent { k: number; lvl: Level; dir: 1 | -1 }

// Estado partilhado por todas as variantes (não depende dos trades).
export interface Shared {
  t15: number[]; c15: number[];          // velas de 15 min completas (t = abertura)
  atr: Float64Array;                     // ATR no fecho de cada vela de 15 min (NaN até haver 14)
  trend: Int8Array;                      // tendência de 1 h conhecida no fecho de cada vela de 15 min
  snaps: Level[][];                      // níveis ativos (≥ 2 pivôs, vivos) depois do fecho de cada vela de 15 min
  kIdx: Int32Array;                      // por vela de 3 min: índice da última vela de 15 min FECHADA no início dela
  brk: Map<number, BrkEvent[]>;          // quebras de nível ativo no fecho da vela de 15 min k
}

export function buildShared(k3: Cols): Shared {
  // 1) velas de 15 min (só blocos de 5 velas de 3 min, alinhados)
  const t15: number[] = [], o15: number[] = [], h15: number[] = [], l15: number[] = [], c15: number[] = [];
  for (let j = 0; j < k3.n;) {
    const b = Math.floor(k3.t[j] / M15) * M15;
    let e = j; while (e < k3.n && k3.t[e] < b + M15) e++;
    if (e - j === 5) {
      let h = -Infinity, l = Infinity;
      for (let q = j; q < e; q++) { if (k3.h[q] > h) h = k3.h[q]; if (k3.l[q] < l) l = k3.l[q]; }
      t15.push(b); o15.push(k3.o[j]); h15.push(h); l15.push(l); c15.push(k3.c[e - 1]);
    }
    j = e;
  }
  const n = t15.length, N = RP.pivotN;
  // 2) ATR (média simples do true range)
  const atr = new Float64Array(n).fill(NaN), tr = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    tr[i] = i ? Math.max(h15[i] - l15[i], Math.abs(h15[i] - c15[i - 1]), Math.abs(l15[i] - c15[i - 1])) : h15[i] - l15[i];
    if (i >= RP.atrN - 1) { let s = 0; for (let q = i - RP.atrN + 1; q <= i; q++) s += tr[q]; atr[i] = s / RP.atrN; }
  }
  // 3) tendência de 1 h (blocos de 4 velas de 15 min completas)
  const th: number[] = [], ch: number[] = [];
  for (let i = 0; i < n;) {
    const b = Math.floor(t15[i] / H1) * H1;
    let e = i; while (e < n && t15[e] < b + H1) e++;
    if (e - i === 4) { th.push(b); ch.push(c15[e - 1]); }
    i = e;
  }
  const ema = new Float64Array(th.length).fill(NaN), a = 2 / (RP.emaN + 1);
  for (let h = 0; h < th.length; h++) {
    if (h === RP.emaN - 1) { let s = 0; for (let q = 0; q < RP.emaN; q++) s += ch[q]; ema[h] = s / RP.emaN; }
    else if (h >= RP.emaN) ema[h] = a * ch[h] + (1 - a) * ema[h - 1];
  }
  const trendH = new Int8Array(th.length);
  for (let h = RP.emaN - 1 + RP.emaLagH; h < th.length; h++) {
    if (ch[h] > ema[h] && ema[h] > ema[h - RP.emaLagH]) trendH[h] = 1;
    else if (ch[h] < ema[h] && ema[h] < ema[h - RP.emaLagH]) trendH[h] = -1;
  }
  const trend = new Int8Array(n);
  for (let i = 0, h = -1; i < n; i++) {
    const close = t15[i] + M15;
    while (h + 1 < th.length && th[h + 1] + H1 <= close) h++;
    trend[i] = h >= 0 ? trendH[h] : 0;
  }
  // 4) níveis
  let alive: Level[] = [], nextId = 1;
  const snaps: Level[][] = new Array(n), brk = new Map<number, BrkEvent[]>();
  for (let i = 0; i < n; i++) {
    const A = atr[i], close = t15[i] + M15;
    if (isFinite(A)) {
      // mortes por fecho para lá do nível (antes de juntar o pivô novo); quebra de nível ativo = evento de rutura
      for (const L of alive) {
        if (L.type === 1 ? c15[i] < L.price - RP.killK * A : c15[i] > L.price + RP.killK * A) {
          L.dead = true;
          if (L.cnt >= 2) { const ev = brk.get(i) ?? []; ev.push({ k: i, lvl: L, dir: L.type === 1 ? -1 : 1 }); brk.set(i, ev); }
        }
      }
      // pivô da vela i−N confirmado agora
      const p = i - N;
      if (p >= N) {
        let lo = true, hi = true;
        for (let q = p - N; q < p; q++) { if (!(l15[p] < l15[q])) lo = false; if (!(h15[p] > h15[q])) hi = false; }
        for (let q = p + 1; q <= i; q++) { if (!(l15[p] <= l15[q])) lo = false; if (!(h15[p] >= h15[q])) hi = false; }
        const z = RP.zoneK * A, tp = t15[p] + M15;
        for (const [ok, type, px] of [[lo, 1, l15[p]], [hi, -1, h15[p]]] as [boolean, 1 | -1, number][]) {
          if (!ok) continue;
          let best: Level | null = null;
          for (const L of alive) if (!L.dead && L.type === type && Math.abs(L.price - px) <= z && (!best || Math.abs(L.price - px) < Math.abs(best.price - px))) best = L;
          if (best) {
            best.sum += px; best.cnt++; best.price = best.sum / best.cnt; best.last = tp;
            best.ext = type === 1 ? Math.min(best.ext, px) : Math.max(best.ext, px);
          } else alive.push({ id: nextId++, type, sum: px, cnt: 1, price: px, ext: px, last: tp, dead: false });
        }
      }
      for (const L of alive) if (!L.dead && L.last + RP.expireMs < close) L.dead = true;
      alive = alive.filter((L) => !L.dead);
    }
    // instantâneo imutável (preço/pivôs podem mudar depois: copia)
    snaps[i] = alive.filter((L) => L.cnt >= 2).map((L) => ({ ...L }));
  }
  // 5) por vela de 3 min, a última vela de 15 min fechada no seu início
  const kIdx = new Int32Array(k3.n);
  for (let j = 0, k = -1; j < k3.n; j++) {
    while (k + 1 < n && t15[k + 1] + M15 <= k3.t[j]) k++;
    kIdx[j] = k;
  }
  return { t15, c15, atr, trend, snaps, kIdx, brk };
}

export interface RTrade extends LabTrade { tp: number; lev: number; levelId: number; lvlPrice: number }

interface Pos { dir: 1 | -1; entry: number; stop: number; tp: number; tE: number; jE: number; maker: boolean; lev: number; liq: number | null; levelId: number; lvlPrice: number }

const fundSum = (f: { t: number; r: number }[], t0: number, t1: number) => {
  let lo = 0, hi = f.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (f[m].t <= t0) lo = m + 1; else hi = m; }
  let s = 0;
  for (let i = lo; i < f.length && f[i].t <= t1; i++) s += f[i].r;
  return s;
};

export const levFor = (stopFrac: number) => Math.max(1, Math.min(25, Math.floor(1 / (2 * stopFrac + RP.mmr / 100))));

function openPos(dir: 1 | -1, entry: number, stop: number, tp: number, j: number, t: number, maker: boolean, levelId: number, lvlPrice: number): Pos {
  const sf = Math.abs(entry - stop) / entry, lev = levFor(sf), ld = liqDistance(lev, RP.mmr);
  return { dir, entry, stop, tp, tE: t, jE: j, maker, lev, liq: entry * (1 - dir * ld), levelId, lvlPrice };
}

// Um passo da posição na vela j. Devolve o trade fechado ou null.
function step(p: Pos, k3: Cols, j: number, fund: { t: number; r: number }[], fees: Fees, symbol: string, setup: string): RTrade | null {
  const first = j === p.jE, d = p.dir, o = k3.o[j], h = k3.h[j], l = k3.l[j];
  let exit: number | null = null, reason: LabTrade['reason'] = 'stop';
  // Stop primeiro; se a saída (com gap) ficar para lá do preço de liquidação, perde-se a margem inteira.
  // Pela escolha da alavancagem (levFor) a liquidação fica a mais do dobro do stop: só um gap lá chega.
  if (d > 0 ? l <= p.stop : h >= p.stop) {
    exit = d > 0 ? Math.min(p.stop, o) : Math.max(p.stop, o);
    if (p.liq != null && (d > 0 ? exit <= p.liq : exit >= p.liq)) { exit = p.entry - d * p.entry / p.lev; reason = 'liq'; }
  }
  else if (!first && (d > 0 ? h >= p.tp : l <= p.tp)) { exit = p.tp; reason = 'tp'; }
  else if (k3.t[j] + M3 - p.tE >= RP.maxHoldMs) { exit = k3.c[j]; reason = 'time'; }
  if (exit == null) return null;
  const tX = k3.t[j] + M3, dist = Math.abs(p.entry - p.stop), stopPct = dist / p.entry * 100;
  const grossR = d * (exit - p.entry) / dist;
  const costR = tradeCostPct({ costRT: 0, fees }, p.maker, reason) / stopPct;
  const fundR = d * fundSum(fund, p.tE, tX) * 100 / stopPct;
  return {
    symbol, setup, dir: d, t: p.tE, entryT: p.tE, exitT: tX, j0: p.jE, entry: p.entry, stop0: p.stop, exit, reason,
    ...(p.maker ? { maker: true } : {}), stopPct, grossR, costR, fundR, r: grossR - costR - fundR, tp: p.tp, lev: p.lev, levelId: p.levelId, lvlPrice: p.lvlPrice,
  };
}

// Stop ajustado às regras (mínimo 0,4%, máximo 1,5% → null).
export function clampStop(entry: number, stop: number, dir: 1 | -1): number | null {
  const dist = dir * (entry - stop);
  if (!(dist > 0)) return null;
  if (dist / entry > RP.maxStop) return null;
  return dist / entry < RP.minStop ? entry * (1 - dir * RP.minStop) : stop;
}

// Intervalo e alvo para uma entrada no nível L (o outro lado = nível ativo oposto mais próximo do preço).
export function planTarget(L: Level, snap: Level[], entry: number, stop: number, dir: 1 | -1, z: number, target: 'mid' | 'far'): number | null {
  let other: Level | null = null;
  for (const X of snap) {
    if (X.type !== -L.type) continue;
    if (dir > 0 ? X.price > entry && X.price > L.price && (!other || X.price < other.price) : X.price < entry && X.price < L.price && (!other || X.price > other.price)) other = X;
  }
  if (!other) return null;
  const S = Math.min(L.price, other.price), R = Math.max(L.price, other.price), w = (R - S) / S;
  if (w < RP.minWidth || w > RP.maxWidth) return null;
  const tp = target === 'mid' ? (S + R) / 2 : dir > 0 ? R - z : S + z;
  const rr = dir * (tp - entry) / Math.abs(entry - stop);
  return rr >= RP.minRR ? tp : null;
}

const ctxOk = (v: Variant, trend: number, dir: 1 | -1) => v.ctx === 'a' || !(trend === -dir);

interface LvlState { stops: number; armed: boolean; sw: number; swLow: number }

// Corre uma variante numa moeda. Só regista entradas com instante em [fromMs, toMs].
export function runVariant(v: Variant, symbol: string, k3: Cols, fund: { t: number; r: number }[], sh: Shared, fees: Fees, fromMs: number, toMs: number): RTrade[] {
  const out: RTrade[] = [], st = new Map<number, LvlState>();
  const S = (id: number) => { let x = st.get(id); if (!x) { x = { stops: 0, armed: false, sw: -1, swLow: 0 }; st.set(id, x); } return x; };
  let pos: Pos | null = null;
  let pend: { L: Level; dir: 1 | -1; stopRaw: number } | null = null;
  for (let j = 0; j < k3.n; j++) {
    const k = sh.kIdx[j];
    if (k < 0) continue;
    const A = sh.atr[k];
    if (!isFinite(A)) continue;
    const t = k3.t[j], inWin = t >= fromMs && t <= toMs;
    if (t > toMs && !pos) break;
    const snap = sh.snaps[k], z = RP.zoneK * A, buf = (px: number) => Math.max(RP.bufPct * px, RP.bufAtr * A);
    // 1) entrada pendente (B/C) à abertura desta vela
    if (pend && !pos) {
      const { L, dir } = pend, cur = snap.find((X) => X.id === L.id);
      if (cur && inWin && ctxOk(v, sh.trend[k], dir) && S(L.id).stops < RP.maxStops) {
        const entry = k3.o[j], stop = clampStop(entry, pend.stopRaw, dir);
        const tp = stop != null ? planTarget(cur, snap, entry, stop, dir, z, v.target) : null;
        if (stop != null && tp != null) pos = openPos(dir, entry, stop, tp, j, t, false, L.id, cur.price);
      }
    }
    pend = null;
    // 1b) rutura: entra à abertura da vela de 3 min que começa no fecho da vela de 15 min k
    if (v.entry === 'brk' && !pos && inWin && sh.t15[k] + M15 === t) {
      for (const ev of sh.brk.get(k) ?? []) {
        const dir = ev.dir, entry = k3.o[j];
        if (!ctxOk(v, sh.trend[k], dir)) continue;
        const stop = clampStop(entry, ev.lvl.price + -dir * (z + buf(entry)), dir);
        if (stop == null) continue;
        pos = openPos(dir, entry, stop, entry + dir * RP.brkRR * Math.abs(entry - stop), j, t, false, ev.lvl.id, ev.lvl.price);
        break;
      }
    }
    // 2) entrada A: ordem limite no nível, viva desde o início da vela
    if (v.entry === 'A' && !pos && inWin) {
      let best: { L: Level; entry: number; stop: number; tp: number } | null = null;
      for (const L of snap) {
        const s = S(L.id), dir: 1 | -1 = L.type === 1 ? 1 : -1, P = L.price;
        if (!s.armed || s.stops >= RP.maxStops || !ctxOk(v, sh.trend[k], dir)) continue;
        if (!(dir > 0 ? k3.l[j] < P : k3.h[j] > P)) continue;
        const raw = dir > 0 ? Math.min(L.ext, P - z) - buf(P) : Math.max(L.ext, P + z) + buf(P);
        const stop = clampStop(P, raw, dir);
        if (stop == null) continue;
        const tp = planTarget(L, snap, P, stop, dir, z, v.target);
        if (tp == null) continue;
        const entry = dir > 0 ? Math.min(P, k3.o[j]) : Math.max(P, k3.o[j]);
        if (dir > 0 ? entry <= stop : entry >= stop) continue;
        if (!best || Math.abs(P - k3.o[j]) < Math.abs(best.L.price - k3.o[j])) best = { L, entry, stop, tp };
      }
      if (best) { pos = openPos(best.L.type === 1 ? 1 : -1, best.entry, best.stop, best.tp, j, t, true, best.L.id, best.L.price); S(best.L.id).armed = false; }
    }
    // 3) gerir a posição nesta vela
    if (pos) {
      const tr = step(pos, k3, j, fund, fees, symbol, v.id);
      if (tr) {
        if (tr.reason === 'stop' || tr.reason === 'liq') S(pos.levelId).stops++;
        out.push(tr); pos = null;
      }
    }
    // 4) arme/desarme e gatilhos com o fecho desta vela (gatilhos só sem posição)
    if (v.entry === 'brk') continue;
    for (const L of snap) {
      const s = S(L.id), P = L.price, up = L.type === 1, c = k3.c[j], l = k3.l[j], h = k3.h[j];
      const crossed = up ? l < P : h > P;
      if (v.entry === 'A') { if (crossed) s.armed = false; }
      else if (!pos && !pend && inWin && s.stops < RP.maxStops) {
        const dir: 1 | -1 = up ? 1 : -1;
        if (v.entry === 'B' && s.armed) {
          const inZone = up ? l >= P - z && l <= P + z : h >= P - z && h <= P + z;
          const back = up ? c >= P && h > l && (c - l) >= (2 / 3) * (h - l) : c <= P && h > l && (h - c) >= (2 / 3) * (h - l);
          if (inZone && back) { pend = { L, dir, stopRaw: up ? l - buf(P) : h + buf(P) }; s.armed = false; }
        }
        if (v.entry === 'C') {
          if (s.sw < 0 && s.armed && (up ? l < P - z : h > P + z)) { s.sw = j; s.swLow = up ? l : h; }
          if (s.sw >= 0) {
            s.swLow = up ? Math.min(s.swLow, l) : Math.max(s.swLow, h);
            if (up ? c > P : c < P) { pend = { L, dir, stopRaw: up ? s.swLow - buf(P) : s.swLow + buf(P) }; s.armed = false; s.sw = -1; }
            else if (j - s.sw + 1 >= RP.sweepBars) { s.armed = false; s.sw = -1; }
          }
        }
      }
      if (up ? c > P + z : c < P - z) s.armed = true;
    }
  }
  return out;
}

// Controlo: mesma entrada (vela, preço, tipo de ordem), mesma distância de stop e alvo, direção sorteada.
export function randomReplay(trs: RTrade[], k3: Cols, fund: { t: number; r: number }[], fees: Fees, seed: number): RTrade[] {
  const R = rng(seed), out: RTrade[] = [];
  for (const tr of trs) {
    const dir: 1 | -1 = R() < 0.5 ? 1 : -1, ds = Math.abs(tr.entry - tr.stop0), dt = Math.abs(tr.tp - tr.entry);
    const p = openPos(dir, tr.entry, tr.entry - dir * ds, tr.entry + dir * dt, tr.j0, tr.entryT, !!tr.maker, tr.levelId, tr.lvlPrice);
    for (let j = tr.j0; j < k3.n; j++) { const x = step(p, k3, j, fund, fees, tr.symbol, 'rnd'); if (x) { out.push(x); break; } }
  }
  return out;
}

// ---------- carteira ----------
export interface BookOpts { capital: number; riskPct: number; maxPos: number; maxSameDir: number; maxExpo: number; dailyStopR: number }
export const BOOK: BookOpts = { capital: 1000, riskPct: 1, maxPos: 3, maxSameDir: 2, maxExpo: 10, dailyStopR: -3 };

export function simulateBook(trades: LabTrade[], o: BookOpts = BOOK) {
  const ev: { t: number; kind: 0 | 1; i: number }[] = [];
  trades.forEach((tr, i) => ev.push({ t: tr.entryT, kind: 1, i }, { t: tr.exitT, kind: 0, i }));
  ev.sort((a, b) => a.t - b.t || a.kind - b.kind);
  let eq = o.capital, notional = 0, taken = 0, skipped = 0, liq = 0, braked = 0;
  const open = new Map<number, { risk: number; notional: number; dir: number }>(), dayR = new Map<number, number>();
  const curve: { t: number; eq: number }[] = [{ t: ev.length ? ev[0].t : 0, eq }], takenIdx: number[] = [];
  for (const e of ev) {
    const tr = trades[e.i];
    if (e.kind === 1) {
      const day = Math.floor(e.t / DAY);
      if ((dayR.get(day) ?? 0) <= o.dailyStopR) { skipped++; braked++; continue; }
      if (open.size >= o.maxPos) { skipped++; continue; }
      let same = 0; for (const p of open.values()) if (p.dir === tr.dir) same++;
      if (same >= o.maxSameDir) { skipped++; continue; }
      let risk = eq * o.riskPct / 100, nt = risk / (tr.stopPct / 100);
      const room = o.maxExpo * eq - notional;
      if (room <= 0) { skipped++; continue; }
      if (nt > room) { risk *= room / nt; nt = room; }
      open.set(e.i, { risk, notional: nt, dir: tr.dir }); notional += nt; taken++; takenIdx.push(e.i);
    } else {
      const p = open.get(e.i);
      if (!p) continue;
      open.delete(e.i); notional -= p.notional;
      eq += p.risk * tr.r;
      if (tr.reason === 'liq') liq++;
      const day = Math.floor(e.t / DAY); dayR.set(day, (dayR.get(day) ?? 0) + tr.r);
      curve.push({ t: e.t, eq: Math.max(0, eq) });
      if (eq <= 0) { eq = 0; break; }
    }
  }
  let peak = o.capital, maxDD = 0;
  for (const p of curve) { if (p.eq > peak) peak = p.eq; else maxDD = Math.max(maxDD, 1 - p.eq / peak); }
  // retornos trimestrais
  const q = new Map<string, number>();
  let base = o.capital, cur = '', last = o.capital;
  for (const p of curve.slice(1)) {
    const d = new Date(p.t), key = `${d.getUTCFullYear()}-T${Math.floor(d.getUTCMonth() / 3) + 1}`;
    if (cur && key !== cur) { q.set(cur, last / base - 1); base = last; }
    cur = key; last = p.eq;
  }
  if (cur) q.set(cur, last / base - 1);
  const span = curve.length > 1 ? (curve[curve.length - 1].t - curve[0].t) / (365 * DAY) : 0;
  return {
    final: eq, totalRet: eq / o.capital - 1, cagr: span > 0.25 && eq > 0 ? (eq / o.capital) ** (1 / span) - 1 : null,
    maxDD, taken, skipped, braked, liq, quarters: q, curve, takenIdx,
  };
}
