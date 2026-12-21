// backtest/portfolio/core.ts — backtest de carteiras long/short entre moedas (puro: sem rede nem disco).
//
// Porquê carteiras e não sinais: o scan de features (docs/scan-features-*.md) mostrou que a informação
// útil ORDENA moedas entre si (IC transversal), mas não dá timing de uma moeda isolada. O veículo natural
// é estar long nas moedas de melhor score e short nas de pior, ao mesmo tempo, rebalanceando.
//
// Mecânica (tudo point-in-time):
//  - Marcação a cada `stepH` horas, em instantes t múltiplos de stepH (00:00 UTC para stepH = 24).
//  - Em cada marcação: (1) aplica a variação de preço desde a marcação anterior e o funding liquidado em
//    (t_prev, t]; (2) se for dia de rebalanceamento, calcula o score de cada membro do universo com as
//    features canónicas (snapshot em t: só velas fechadas até t) e troca para a carteira-alvo.
//  - Preço de execução e de marcação = abertura da vela de 1 h que começa em t (o primeiro preço negociável
//    depois de a decisão existir). Moeda sem vela nesse instante: fica ao último preço conhecido e não entra.
//  - Custos: |nocional transacionado| × custo por lado (metade do custo ida e volta).
//  - Funding: posição long paga funding positivo, short recebe (e vice-versa).
//  - Exposição bruta 1× (soma |pesos| = 1). Os resultados em vol-alvo escalam isto depois.
import { rng } from '../engine.ts';
import { FEATURES, H1, snapshot, volPerHour, type Series1h } from '../../supabase/functions/_shared/features/registry.ts';

// Sinais transversais (long nas melhores, short nas piores): lowvol, reversal, combo, random, xsmom.
// Sinais direcionais (cada moeda pela sua própria tendência; ver docs/preregisto-tendencia-regime.md):
//   tsmom = long se tsmom_vn > 0, short se < 0 · tsmom-long = só a parte long (o resto fica em dinheiro)
//   hold = sempre long (referência: o mercado) · random-ts = direção aleatória (controlo)
export type Signal = 'lowvol' | 'reversal' | 'combo' | 'random' | 'xsmom' | 'tsmom' | 'tsmom-long' | 'hold' | 'random-ts';
export const DIRECTIONAL: ReadonlySet<Signal> = new Set<Signal>(['tsmom', 'tsmom-long', 'hold', 'random-ts']);
export type Weighting = 'ivol' | 'equal';

export interface PortConfig {
  id: string;
  signal: Signal;
  stepH: number;          // horas entre marcações (24 = diária)
  rebalEvery: number;     // rebalancear a cada N marcações (1 = sempre, 7 com stepH 24 = semanal)
  weighting: Weighting;   // ivol: peso ∝ 1/σ (pernas com o mesmo risco); equal: mesmo nocional
  q: number;              // fração do universo em cada perna (0,2 = quintil)
  buffer?: number;        // histerese: uma posição mantém-se enquanto estiver nos `buffer` de cima (0 = sem)
  seed?: number;          // só para 'random' e 'random-ts'
  symbols?: string[];     // restringe o universo (ex.: só BTCUSDT)
  minN?: number;          // mínimo de moedas elegíveis para rebalancear (10 por omissão)
}

export interface Mark {
  t: number;
  gross: number;          // retorno de preço da carteira desde a marcação anterior (fração da equity)
  fund: number;           // funding pago (positivo = custo)
  turnover: number;       // nocional transacionado / equity, no rebalanceamento feito em t
  longRet: number; shortRet: number;   // contributos das pernas para `gross`
  nLong: number; nShort: number;
  btc: number | null;     // retorno do BTC no mesmo intervalo (para beta)
}

const SIG_FEATURES = FEATURES.filter((f) => f.id === 'atr_pct' || f.id === 'ret_24h');
const TREND_FEATURES = FEATURES.filter((f) => f.id === 'tsmom_vn');

export interface Row { atr: number; ret24: number; tsm: number }

// Score por moeda: maior = melhor (vai para a perna long). Recebe os valores das features no instante.
export function scores(rows: Row[] | { atr: number; ret24: number; tsm?: number }[], signal: Signal, R?: () => number): number[] {
  const n = rows.length;
  const pct = (v: number[]) => {           // percentil 0..1 (empates pela média)
    const idx = v.map((x, k) => [x, k] as const).sort((a, b) => a[0] - b[0]), out = new Array(n);
    let i = 0;
    while (i < n) { let j = i; while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++; const r = n > 1 ? ((i + j) / 2) / (n - 1) : 0.5; for (let k = i; k <= j; k++) out[idx[k][1]] = r; i = j + 1; }
    return out as number[];
  };
  if (signal === 'random') return rows.map(() => (R ?? Math.random)());
  if (signal === 'xsmom') return pct(rows.map((r) => r.tsm ?? 0));
  const lv = pct(rows.map((r) => -r.atr)), rv = pct(rows.map((r) => -r.ret24));
  if (signal === 'lowvol') return lv;
  if (signal === 'reversal') return rv;
  return lv.map((x, k) => (x + rv[k]) / 2);
}

// Pesos-alvo (com sinal) a partir dos scores. `held` = pesos atuais, para a histerese.
export function targetWeights(syms: string[], sc: number[], sigma: number[], cfg: PortConfig, held: Map<string, number>): Map<string, number> {
  const n = syms.length, k = Math.max(1, Math.round(cfg.q * n));
  const order = sc.map((s, i) => [s, i] as const).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  const rank = new Array(n); order.forEach((i, r) => { rank[i] = r; });
  const keep = cfg.buffer ? Math.max(k, Math.round(cfg.buffer * n)) : k;
  const L = new Set<number>(), S = new Set<number>();
  for (let i = 0; i < n; i++) {
    const h = held.get(syms[i]) ?? 0;
    if (rank[i] < k || (h > 0 && rank[i] < keep)) L.add(i);
    else if (rank[i] >= n - k || (h < 0 && rank[i] >= n - keep)) S.add(i);
  }
  const out = new Map<string, number>();
  if (!L.size || !S.size) return out;
  const raw = (i: number) => cfg.weighting === 'ivol' ? 1 / sigma[i] : 1;
  if (cfg.weighting === 'ivol') {
    // peso ∝ 1/σ em toda a carteira e pernas com o mesmo risco (Σ w·σ igual nos dois lados) → aproximadamente neutra ao beta
    const rl = [...L].reduce((s, i) => s + raw(i) * sigma[i], 0), rs = [...S].reduce((s, i) => s + raw(i) * sigma[i], 0);
    const cl = 1 / rl, cs = 1 / rs;
    let g = 0; for (const i of L) g += raw(i) * cl; for (const i of S) g += raw(i) * cs;
    for (const i of L) out.set(syms[i], raw(i) * cl / g);
    for (const i of S) out.set(syms[i], -raw(i) * cs / g);
  } else {
    for (const i of L) out.set(syms[i], 0.5 / L.size);
    for (const i of S) out.set(syms[i], -0.5 / S.size);
  }
  return out;
}

// Pesos direcionais: w_i = d_i·(1/σ_i) / Σ_j (1/σ_j) com d_i ∈ {−1, 0, +1} (ivol) ou d_i / n (equal).
// Com todas as direções ≠ 0 a exposição bruta é 1×; moedas com d = 0 ficam em dinheiro (bruto < 1).
export function directionalWeights(syms: string[], dir: number[], sigma: number[], weighting: Weighting): Map<string, number> {
  const raw = (i: number) => weighting === 'ivol' ? 1 / sigma[i] : 1;
  let tot = 0; for (let i = 0; i < syms.length; i++) tot += raw(i);
  const out = new Map<string, number>();
  for (let i = 0; i < syms.length; i++) if (dir[i]) out.set(syms[i], dir[i] * raw(i) / tot);
  return out;
}

export function directions(rows: { tsm: number }[], signal: Signal, R: () => number): number[] {
  return rows.map((r) => signal === 'hold' ? 1 : signal === 'random-ts' ? (R() < 0.5 ? -1 : 1)
    : signal === 'tsmom-long' ? (r.tsm > 0 ? 1 : 0) : Math.sign(r.tsm));
}

interface SymIdx { s: Series1h; byT: Map<number, number>; fk: number }

// Corre a carteira entre fromMs e toMs. member(symbol, t) = universo point-in-time.
export function runPortfolio(series: Series1h[], btc: Series1h | null, fromMs: number, toMs: number, cfg: PortConfig,
  member: (symbol: string, t: number) => boolean = () => true): Mark[] {
  const step = cfg.stepH * H1;
  const only = cfg.symbols ? new Set(cfg.symbols) : null;
  const S = new Map<string, SymIdx>(series.filter((s) => !only || only.has(s.symbol)).map((s) => [s.symbol, { s, byT: new Map(s.k60.map((b, k) => [b.t, k])), fk: 0 }]));
  const dirSig = DIRECTIONAL.has(cfg.signal), trend = dirSig || cfg.signal === 'xsmom';
  const feats = trend ? TREND_FEATURES : SIG_FEATURES;
  const R = rng(cfg.seed ?? 1);
  const price = (x: SymIdx, t: number): number | null => { const k = x.byT.get(t); return k == null ? null : x.s.k60[k].o; };
  // último preço conhecido até t (para marcar moedas sem vela em t: buraco ou retirada)
  const lastPx = (x: SymIdx, t: number): number | null => {
    const b = x.s.k60; let lo = 0, hi = b.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (b[m].t + H1 <= t) lo = m + 1; else hi = m; }
    return lo > 0 ? b[lo - 1].c : null;
  };
  const btcIdx = btc ? S.get(btc.symbol) ?? { s: btc, byT: new Map(btc.k60.map((b, k) => [b.t, k])), fk: 0 } : null;

  const pos = new Map<string, { v: number; px: number }>();   // nocional (fração da equity no fim da marcação) e preço de referência
  const out: Mark[] = [];
  let tPrev = -1, btcPrev: number | null = null, nStep = 0;
  for (let t = Math.ceil(fromMs / step) * step; t <= toMs; t += step, nStep++) {
    // 1) variação desde a marcação anterior
    let gross = 0, fund = 0, longRet = 0, shortRet = 0;
    for (const [sym, p] of pos) {
      const x = S.get(sym)!; const px = price(x, t) ?? lastPx(x, t) ?? p.px;
      const d = p.v * (px / p.px - 1);
      gross += d; if (p.v > 0) longRet += d; else shortRet += d;
      const f = x.s.funding; while (x.fk < f.length && f[x.fk].t <= tPrev) x.fk++;
      for (let k = x.fk; k < f.length && f[k].t <= t; k++) fund += p.v * f[k].r;
      p.v += d; p.px = px;
    }
    const eq = 1 + gross - fund;
    for (const p of pos.values()) p.v /= eq;                  // pesos relativos à nova equity
    const bp = btcIdx ? price(btcIdx, t) : null;
    const btcRet = bp != null && btcPrev != null ? bp / btcPrev - 1 : null;
    btcPrev = bp ?? btcPrev;

    // 2) rebalanceamento
    let turnover = 0;
    if (nStep % cfg.rebalEvery === 0) {
      const syms: string[] = [], rows: Row[] = [], sig: number[] = [];
      for (const x of S.values()) {
        if (!member(x.s.symbol, t) || price(x, t) == null) continue;
        const sn = snapshot(x.s, t, null, feats).values;
        const atr = trend ? 0 : sn.atr_pct, ret24 = trend ? 0 : sn.ret_24h, tsm = trend ? sn.tsmom_vn : 0;
        if (typeof atr !== 'number' || typeof ret24 !== 'number' || typeof tsm !== 'number') continue;
        const i = x.byT.get(t - H1); if (i == null) continue;
        const sg = volPerHour(x.s.k60, i, 168); if (!sg) continue;
        syms.push(x.s.symbol); rows.push({ atr, ret24, tsm }); sig.push(sg);
      }
      if (syms.length >= (cfg.minN ?? 10)) {
        const held = new Map([...pos].map(([k, p]) => [k, p.v]));
        const tgt = dirSig ? directionalWeights(syms, directions(rows, cfg.signal, R), sig, cfg.weighting)
          : targetWeights(syms, scores(rows, cfg.signal, R), sig, cfg, held);
        if (tgt.size || dirSig) {                       // direcional: alvo vazio = tudo em dinheiro
          for (const [sym, p] of pos) if (!tgt.has(sym)) { turnover += Math.abs(p.v); pos.delete(sym); }
          for (const [sym, w] of tgt) {
            const cur = pos.get(sym)?.v ?? 0; turnover += Math.abs(w - cur);
            pos.set(sym, { v: w, px: price(S.get(sym)!, t)! });
          }
        }
      }
    }
    if (tPrev >= 0) {
      let nl = 0, ns = 0; for (const p of pos.values()) { if (p.v > 0) nl++; else ns++; }
      out.push({ t, gross, fund, turnover, longRet, shortRet, nLong: nl, nShort: ns, btc: btcRet });
    } else if (turnover) {
      out.push({ t, gross: 0, fund: 0, turnover, longRet: 0, shortRet: 0, nLong: 0, nShort: 0, btc: null });
    }
    tPrev = t;
  }
  return out;
}

// ── estatística ──────────────────────────────────────────────────────────
export const netOf = (m: Mark, costRT: number) => m.gross - m.fund - m.turnover * costRT / 200;

export interface PortStats {
  n: number; years: number;
  annGross: number; annCost: number; annFund: number; annNet: number; annVol: number;
  sharpe: number; sharpeLo: number; sharpeHi: number; annNetLo: number; annNetHi: number;
  maxDD: number;          // em vol-alvo `targetVol`
  lev: number;            // alavancagem para a vol-alvo
  beta: number; corr: number;
  turnoverYr: number;
  byYear: { y: string; net: number }[];
  byQ: { q: string; net: number }[];
  posQ: number;           // fração de trimestres positivos
  curve: { t: number; eq: number }[];   // equity em vol-alvo, semanal
}

export function portStats(ms: Mark[], costRT: number, targetVol = 0.15, stepH = 24, B = 1000, seed = 5): PortStats {
  const per = 365 * 24 / stepH;
  const r = ms.map((m) => netOf(m, costRT)), n = r.length;
  const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
  const sd = (a: number[]) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1)); };
  const mu = mean(r), vol = sd(r) * Math.sqrt(per);
  // bootstrap por semanas (dias da mesma semana juntos)
  const WEEK = 7 * 86_400_000, wk = new Map<number, number[]>();
  ms.forEach((m, k) => { const w = Math.floor(m.t / WEEK); (wk.get(w) ?? wk.set(w, []).get(w)!).push(r[k]); });
  const blocks = [...wk.values()], R = rng(seed), sh: number[] = [], an: number[] = [];
  for (let b = 0; b < B && blocks.length >= 8; b++) {
    const xs: number[] = []; for (let j = 0; j < blocks.length; j++) xs.push(...blocks[Math.floor(R() * blocks.length)]);
    const m = mean(xs), s = sd(xs); an.push(m * per); sh.push(s > 0 ? m / s * Math.sqrt(per) : 0);
  }
  sh.sort((a, b) => a - b); an.sort((a, b) => a - b);
  const q = (a: number[], p: number) => a.length ? a[Math.floor(p * (a.length - 1))] : NaN;
  // vol-alvo, máximo drawdown e curva
  const lev = vol > 0 ? targetVol / vol : 0;
  let eq = 1, peak = 1, dd = 0; const curve: { t: number; eq: number }[] = [];
  ms.forEach((m, k) => { eq *= 1 + lev * r[k]; peak = Math.max(peak, eq); dd = Math.max(dd, 1 - eq / peak); if (k % 7 === 0 || k === n - 1) curve.push({ t: m.t, eq }); });
  // beta ao BTC
  const pairs = ms.map((m, k) => [r[k], m.btc] as const).filter((p) => p[1] != null) as [number, number][];
  const mx = mean(pairs.map((p) => p[1])), my = mean(pairs.map((p) => p[0]));
  let sxy = 0, sxx = 0, syy = 0; for (const [y, x] of pairs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  const by = (key: (t: number) => string) => {
    const g = new Map<string, number>(); ms.forEach((m, k) => g.set(key(m.t), (g.get(key(m.t)) ?? 0) + r[k]));
    return [...g.entries()].sort().map(([k, v]) => ({ k, v }));
  };
  const years = n / per;
  const byQ = by((t) => { const d = new Date(t); return `${d.getUTCFullYear()}-T${Math.floor(d.getUTCMonth() / 3) + 1}`; }).map((x) => ({ q: x.k, net: x.v }));
  return {
    n, years,
    annGross: mean(ms.map((m) => m.gross)) * per, annCost: mean(ms.map((m) => m.turnover * costRT / 200)) * per,
    annFund: mean(ms.map((m) => m.fund)) * per, annNet: mu * per, annVol: vol,
    sharpe: vol > 0 ? mu * per / vol : 0, sharpeLo: q(sh, 0.025), sharpeHi: q(sh, 0.975), annNetLo: q(an, 0.025), annNetHi: q(an, 0.975),
    maxDD: dd, lev, beta: sxx ? sxy / sxx : 0, corr: sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0,
    turnoverYr: mean(ms.map((m) => m.turnover)) * per,
    byYear: by((t) => String(new Date(t).getUTCFullYear())).map((x) => ({ y: x.k, net: x.v })),
    byQ, posQ: byQ.length ? byQ.filter((x) => x.net > 0).length / byQ.length : 0,
    curve,
  };
}

