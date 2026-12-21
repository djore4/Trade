// backtest/lab/core.ts — laboratório de estratégias (puro: sem rede nem disco).
//
// Uma estratégia é um objeto { tf, lookback, decide(view) }. O laboratório:
//  - chama decide() no FECHO de cada vela do timeframe da estratégia, só com dados já conhecidos nesse instante;
//  - abre ao preço de fecho e acompanha a posição vela a vela (15 m para estratégias de 15 m, 1 h para as restantes);
//  - fecha por stop (com gap: se abrir para lá do stop, sai à abertura), TP, trailing stop, tempo máximo
//    ou sinal da própria estratégia (decide() devolve 'exit' ou a direção contrária);
//  - desconta custos de execução e o FUNDING pago/recebido enquanto a posição está aberta.
// Uma posição de cada vez por moeda (como numa conta real).
import { countLE, rng, type Bar, type Series } from '../engine.ts';

export type TF = '15m' | '1h' | '4h' | '1d';
export const TF_MS: Record<TF, number> = { '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000 };
export type Need = 'k15' | 'funding' | 'oi' | 'lsr';

// Período TRANCADO: dados a partir desta data só se usam no veredicto final de uma hipótese já fixada
// (run.ts recusa-os sem --holdout). Atenção: o motor f2c e a pista "Cascade Fade" já foram medidos em
// dez/2025–nov/2026; para essa pista, o teste fora da amostra tem de ser em dados ANTERIORES a dez/2025.
export const HOLDOUT_FROM = Date.UTC(2026, 5, 1);

export interface Entry {
  dir: 1 | -1;
  stop: number;          // preço do stop inicial (define 1 R)
  tp?: number;           // preço do alvo (opcional)
  trail?: number;        // distância do trailing stop em preço (opcional; acompanha o melhor preço desde a entrada)
  maxHoldMs: number;     // tempo máximo em posição
  setup?: string;        // etiqueta para os relatórios
  limit?: number;        // entrada por ordem limite (maker) a este preço; sem isto entra a mercado
  fillBars?: number;     // velas do caminho em que a ordem limite fica viva (por omissão 1)
}
export type Decision = Entry | 'exit' | null;

export interface View {
  symbol: string;
  t: number;             // instante da decisão (fecho da vela)
  price: number;         // preço de fecho
  bars: Bar[];           // últimas `lookback` velas FECHADAS do timeframe da estratégia
  pos: 0 | 1 | -1;       // posição aberta nesta moeda (para regras de saída por sinal)
  k15(n: number): Bar[]; k60(n: number): Bar[];
  funding(n: number): { t: number; r: number }[];      // r em fração (0.0001 = 0,01%)
  oi(n: number): { t: number; v: number }[];
  lsr(n: number): { t: number; buy: number; sell: number }[];
}

export interface Strategy {
  id: string; name: string;
  hypothesis: string;    // uma frase: o que se espera e porquê
  tf: TF; lookback: number; needs: Need[];
  decide(v: View): Decision;
}

export interface LabTrade {
  symbol: string; setup: string; dir: number;
  t: number;             // = entryT (compatível com stats() do engine)
  entryT: number; exitT: number; j0: number;
  entry: number; stop0: number; exit: number;
  reason: 'stop' | 'trail' | 'tp' | 'time' | 'signal' | 'liq';
  maker?: boolean;       // entrou por ordem limite (maker)
  stopPct: number; grossR: number; costR: number; fundR: number; r: number;
}
// costRT: custos ida e volta em % do nocional (cenário base).
// entry: 'next' (por omissão) = entra na ABERTURA da vela seguinte ao fecho da decisão — o primeiro preço
// negociável depois de o sinal existir; 'close' = ao preço de fecho (otimista; só para comparação).
//
// Perfil intradiário (opcional; quando `fees` existe substitui costRT):
//  fees: comissões em % do nocional POR LADO + slippage das ordens a mercado. Entrada por limite = maker;
//        saída no alvo (ordem limite em repouso) = maker; stop, tempo, sinal e liquidação = taker + slippage.
//  lev/mmr: alavancagem da margem isolada e margem de manutenção (%). Se o preço tocar no preço de
//        liquidação antes do stop, perde-se a margem inteira (nocional / lev) — o trade sai com reason 'liq'.
export interface Fees { maker: number; taker: number; slip: number }
export interface SimOpts { costRT: number; entry?: 'close' | 'next'; fees?: Fees; lev?: number; mmr?: number }
export const BYBIT_VIP0: Fees = { maker: 0.02, taker: 0.055, slip: 0.03 };

// Distância até à liquidação (fração do preço de entrada) em margem isolada.
export const liqDistance = (lev: number, mmrPct: number) => Math.max(0, 1 / lev - mmrPct / 100);
// Custo ida e volta (% do nocional) de um trade.
export function tradeCostPct(o: SimOpts, maker: boolean, reason: LabTrade['reason']): number {
  if (!o.fees) return o.costRT;
  const f = o.fees, mk = f.maker, tk = f.taker + f.slip;
  return (maker ? mk : tk) + (reason === 'tp' ? mk : tk);
}

const M15 = TF_MS['15m'], H1 = TF_MS['1h'];

// Junta velas de `baseMs` em velas de `tfMs` (só blocos completos, alinhados a UTC).
export function aggregate(base: Bar[], baseMs: number, tfMs: number): Bar[] {
  if (tfMs === baseMs) return base;
  const need = tfMs / baseMs, out: Bar[] = [];
  let cur: Bar | null = null, n = 0;
  for (const b of base) {
    const k = Math.floor(b.t / tfMs) * tfMs;
    if (!cur || cur.t !== k) {
      if (cur && n === need) out.push(cur);
      cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }; n = 1;
    } else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v; n++; }
  }
  if (cur && n === need) out.push(cur);
  return out;
}

const cut = <T>(a: T[], t: number, key: (x: T) => number, n: number) => { const m = countLE(a, t, key); return a.slice(Math.max(0, m - n), m); };

export function makeView(s: Series, sbars: Bar[], k: number, tfMs: number, lookback: number, pos: 0 | 1 | -1): View {
  const t = sbars[k].t + tfMs;
  return {
    symbol: s.symbol, t, price: sbars[k].c, pos,
    bars: sbars.slice(Math.max(0, k - lookback + 1), k + 1),
    k15: (n) => cut(s.k15, t, (b) => b.t + M15, n),
    k60: (n) => cut(s.k60, t, (b) => b.t + H1, n),
    funding: (n) => cut(s.funding, t, (x) => x.t, n),
    oi: (n) => cut(s.oi, t, (x) => x.t, n),
    lsr: (n) => cut(s.lsr, t, (x) => x.t, n),
  };
}

// Funding acumulado com timestamp em (t0, t1].
export function fundingSum(s: Series, t0: number, t1: number): number {
  const a = countLE(s.funding, t0, (x) => x.t), b = countLE(s.funding, t1, (x) => x.t);
  let sum = 0;
  for (let i = a; i < b; i++) sum += s.funding[i].r;
  return sum;
}

export interface TradeHooks {
  atClose?: (j: number, tc: number, dir: 1 | -1) => Decision;   // decisão da estratégia em cada fecho com posição aberta
  exitAtT?: number;                                              // saída forçada (usada pela baseline)
}

export type TradeRun = { trade: LabTrade; j: number; next: Entry | null } | { skip: true } | null;

// Acompanha uma posição decidida no fecho da vela j0 do `path`.
// null = sem dados suficientes (ainda aberta no fim); { skip } = não entrou (a abertura já passou o stop ou o alvo).
export function runTrade(s: Series, path: Bar[], pathMs: number, j0: number, e: Entry, setup: string, o: SimOpts, h: TradeHooks = {}): TradeRun {
  const next = (o.entry ?? 'next') === 'next', dir = e.dir, maker = e.limit != null;
  let entry: number, t0: number, jStart: number;
  if (maker) {
    // Ordem limite: só enche se o preço NEGOCIAR PARA LÁ do limite (tocar não chega: fila de espera).
    // Se a vela abrir já do lado bom, enche à abertura. Se não encher em fillBars velas, não há trade.
    const L = e.limit!, n = Math.max(1, e.fillBars ?? 1);
    if (dir > 0 ? e.stop >= L : e.stop <= L) return { skip: true };
    let jf = -1;
    for (let j = j0 + 1; j <= j0 + n && j < path.length; j++) {
      const b = path[j];
      if (dir > 0 ? b.l < L : b.h > L) { jf = j; break; }
    }
    if (jf < 0) return j0 + n >= path.length ? null : { skip: true };
    const b = path[jf];
    entry = dir > 0 ? Math.min(L, b.o) : Math.max(L, b.o); t0 = b.t; jStart = jf;
  } else {
    if (next && j0 + 1 >= path.length) return null;
    entry = next ? path[j0 + 1].o : path[j0].c; t0 = next ? path[j0 + 1].t : path[j0].t + pathMs; jStart = j0 + 1;
  }
  const dist = Math.abs(entry - e.stop);
  if (!(dist > 0) || (dir > 0 ? e.stop >= entry : e.stop <= entry)) return { skip: true };
  if (e.tp != null && (dir > 0 ? e.tp <= entry : e.tp >= entry)) return { skip: true };
  // Liquidação: só conta se ficar ANTES do stop (alavancagem alta com stop largo).
  const ld = o.lev ? liqDistance(o.lev, o.mmr ?? 0.5) : Infinity;
  const liq = ld < dist / entry ? entry * (1 - dir * ld) : null;
  let stop = e.stop, best = entry;
  for (let j = jStart; j < path.length; j++) {
    const b = path[j], tc = b.t + pathMs, fillBar = maker && j === jStart;
    let exit: number | null = null, reason: LabTrade['reason'] = 'stop', next: Entry | null = null;
    const moved = stop !== e.stop;
    if (liq != null && (dir > 0 ? b.l <= liq : b.h >= liq)) { exit = entry - dir * entry / o.lev!; reason = 'liq'; }
    else if (dir > 0 ? b.l <= stop : b.h >= stop) { exit = fillBar ? stop : dir > 0 ? Math.min(stop, b.o) : Math.max(stop, b.o); reason = moved ? 'trail' : 'stop'; }
    else if (!fillBar && e.tp != null && (dir > 0 ? b.h >= e.tp : b.l <= e.tp)) { exit = e.tp; reason = 'tp'; }
    if (exit == null && e.trail && !fillBar) {
      best = dir > 0 ? Math.max(best, b.h) : Math.min(best, b.l);
      const ts = dir > 0 ? best - e.trail : best + e.trail;
      stop = dir > 0 ? Math.max(stop, ts) : Math.min(stop, ts);
    }
    if (exit == null && (tc - t0 >= e.maxHoldMs || (h.exitAtT != null && tc >= h.exitAtT))) { exit = b.c; reason = 'time'; }
    if (exit == null && h.atClose) {
      const d = h.atClose(j, tc, dir);
      if (d === 'exit' || (d && d.dir !== dir)) { exit = b.c; reason = 'signal'; next = d && d !== 'exit' ? d : null; }
    }
    if (exit == null) continue;
    const stopPct = dist / entry * 100;
    const grossR = dir * (exit - entry) / dist;
    const costR = tradeCostPct(o, maker, reason) / stopPct;
    const fundR = dir * fundingSum(s, t0, tc) * 100 / stopPct;   // funding > 0: longs pagam
    return {
      j, next,
      trade: { symbol: s.symbol, setup, dir, t: t0, entryT: t0, exitT: tc, j0, entry, stop0: e.stop, exit, reason, ...(maker ? { maker } : {}), stopPct, grossR, costR, fundR, r: grossR - costR - fundR },
    };
  }
  return null;
}

export function pathOf(s: Series, tf: TF) { return tf === '15m' ? { path: s.k15, pathMs: M15 } : { path: s.k60, pathMs: H1 }; }

// Corre uma estratégia numa série, entre fromMs e toMs (instantes de decisão).
// meta.skipped conta as entradas que não aconteceram porque o preço já tinha passado o stop/alvo na abertura seguinte.
export function runStrategy(st: Strategy, s: Series, fromMs: number, toMs: number, o: SimOpts, meta: { skipped: number } = { skipped: 0 }): LabTrade[] {
  const { path, pathMs } = pathOf(s, st.tf);
  const tfMs = TF_MS[st.tf];
  const sbars = aggregate(path, pathMs, tfMs);
  const closeAt = (tc: number) => { const i = countLE(sbars, tc, (b) => b.t + tfMs) - 1; return i >= 0 && sbars[i].t + tfMs === tc ? i : -1; };
  const out: LabTrade[] = [];
  let pending: Entry | null = null;
  for (let j = 0; j < path.length; j++) {
    const tc = path[j].t + pathMs;
    if (tc < fromMs) continue;
    if (tc > toMs) break;
    let e: Entry | null = pending; pending = null;
    if (!e) {
      const k = closeAt(tc);
      if (k < 0 || k + 1 < st.lookback) continue;
      const d = st.decide(makeView(s, sbars, k, tfMs, st.lookback, 0));
      if (!d || d === 'exit') continue;
      e = d;
    }
    const res = runTrade(s, path, pathMs, j, e, e.setup ?? st.id, o, {
      atClose: (_jj, tc2, dir) => { const k2 = closeAt(tc2); return k2 < 0 ? null : st.decide(makeView(s, sbars, k2, tfMs, st.lookback, dir)); },
    });
    if (!res) break;                     // ficou aberta até ao fim dos dados
    if ('skip' in res) { meta.skipped++; continue; }
    out.push(res.trade);
    pending = res.next && res.trade.exitT <= toMs ? res.next : null;
    j = res.j - 1;                       // o ciclo volta a avaliar o fecho da vela de saída
  }
  return out;
}

// Baseline: mesmos instantes de entrada, mesma distância de stop/alvo/trailing e mesmo tempo máximo,
// direção ao calhas. As saídas por sinal passam a saída por tempo no mesmo instante do trade original.
export function baseline(trades: LabTrade[], seriesBy: Map<string, Series>, tf: TF, o: SimOpts, seed = 42, maxHoldMs = 30 * 86_400_000): LabTrade[] {
  const R = rng(seed), out: LabTrade[] = [];
  for (const tr of trades) {
    const s = seriesBy.get(tr.symbol)!;
    const { path, pathMs } = pathOf(s, tf);
    const dir: 1 | -1 = R() < 0.5 ? 1 : -1;
    const dist = Math.abs(tr.entry - tr.stop0);
    const e: Entry = { dir, stop: tr.entry - dir * dist, maxHoldMs };
    const res = runTrade(s, path, pathMs, tr.j0, e, tr.setup, o, { exitAtT: tr.exitT });
    if (res && !('skip' in res)) out.push(res.trade);
  }
  return out;
}
