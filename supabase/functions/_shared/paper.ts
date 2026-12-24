// _shared/paper.ts — paper trading das carteiras xsm-w, tsm-w (semanais) e tsm-3d (a cada 3 dias). Puro: sem rede nem base de dados.
//
// Mesma mecânica do backtest (backtest/portfolio/core.ts): marcação diária às 00:00 UTC ao preço de abertura da
// vela de 1 h que começa nesse instante; funding liquidado no intervalo; custo sobre o nocional transacionado;
// exposição bruta 1×. Rebalanceamento semanal com os pesos de _shared/portfolio.ts.
import { logRet, rets, std, type Bar } from './features/math.ts';
import { directionalWeights, directions, scores, targetWeights, type PortConfig } from './portfolio.ts';

export const PAPER_VERSION = 'paper-2026.12.24-v3';   // v3: + tsm-3d (passou no reteste de 24/12: descoberta e spot 2018–2020)
export const COST_RT = 0.17;              // % ida e volta (cenário base do backtest)
export const DAY = 86_400_000;
export const REBAL_DAYS = 7;
// Dias entre rebalanceamentos de uma estratégia (marcação diária: stepH 24).
export const rebalDays = (cfg: PortConfig) => Math.max(1, Math.round(cfg.rebalEvery * cfg.stepH / 24));
// Piso de 10 M$/dia na Bybit (≈ 20–25 M$ na Binance, que tem 2–2,5× o volume). No backtest o que limitava era o
// top 50; com 20 M$ na Bybit o universo caía para ~23 moedas (v1, só o primeiro dia).
export const UNIVERSE = { topN: 50, floorUsd: 10e6, windowDays: 30, prefilter: 100 };

const w = { stepH: 24, rebalEvery: 7, weighting: 'ivol', q: 0.2 } as const;
export const PAPER: PortConfig[] = [
  { id: 'xsm-w', signal: 'xsmom', ...w },
  { id: 'tsm-w', signal: 'tsmom', ...w },
  { id: 'tsm-3d', signal: 'tsmom', ...w, rebalEvery: 3 },
];

export interface PPos { symbol: string; v: number; px: number }

// Aplica a variação de preço e o funding desde a marcação anterior. Devolve os pesos já relativos à nova equity.
// px: preço em t (sem preço → fica ao último conhecido). fund: soma das taxas liquidadas em (tPrev, t].
export function applyMark(pos: PPos[], px: Map<string, number>, fund: Map<string, number>) {
  let gross = 0, fpaid = 0, longRet = 0, shortRet = 0;
  const out = pos.map((p) => ({ ...p }));
  for (const p of out) {
    const x = px.get(p.symbol) ?? p.px;
    const d = p.v * (x / p.px - 1);
    gross += d; if (p.v > 0) longRet += d; else shortRet += d;
    fpaid += p.v * (fund.get(p.symbol) ?? 0);
    p.v += d; p.px = x;
  }
  const eq = 1 + gross - fpaid;
  for (const p of out) p.v /= eq;
  return { gross, fund: fpaid, longRet, shortRet, pos: out };
}

// Troca para a carteira-alvo ao preço px. Devolve o nocional transacionado (fração da equity).
export function applyRebalance(pos: PPos[], target: Map<string, number>, px: Map<string, number>) {
  let turnover = 0;
  const cur = new Map(pos.map((p) => [p.symbol, p]));
  for (const p of pos) if (!target.has(p.symbol)) turnover += Math.abs(p.v);
  const out: PPos[] = [];
  for (const [sym, wt] of target) {
    const price = px.get(sym);
    if (price == null) continue;
    turnover += Math.abs(wt - (cur.get(sym)?.v ?? 0));
    out.push({ symbol: sym, v: wt, px: price });
  }
  return { turnover, pos: out };
}

export const netOf = (gross: number, fund: number, turnover: number) => gross - fund - turnover * COST_RT / 200;

export interface Cand { symbol: string; tsm: number; sigma: number }
export function targetFor(cfg: PortConfig, c: Cand[], held: Map<string, number>): Map<string, number> {
  const syms = c.map((x) => x.symbol), sig = c.map((x) => x.sigma);
  if (cfg.signal === 'tsmom') return directionalWeights(syms, directions(c.map((x) => ({ tsm: x.tsm })), 'tsmom', Math.random), sig, cfg.weighting);
  return targetWeights(syms, scores(c.map((x) => ({ atr: 0, ret24: 0, tsm: x.tsm })), cfg.signal), sig, cfg, held);
}

export const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Universo (regra do backtest, uv-bn-2026.12.20-v1, com dados da Bybit): idade ≥ 60 dias (estado 'ativo' do
// catálogo), negociou ontem, mediana do volume diário de 30 dias ≥ piso, os 50 maiores.
export function pickUniverse(rows: { symbol: string; daily: { t: number; turnover: number }[] }[], t: number): string[] {
  const ok: { symbol: string; med: number }[] = [];
  for (const r of rows) {
    const done = r.daily.filter((d) => d.t + DAY <= t).sort((a, b) => a.t - b.t);
    const last = done.at(-1);
    if (!last || last.t !== t - DAY || !(last.turnover > 0)) continue;
    const med = median(done.slice(-UNIVERSE.windowDays).map((d) => d.turnover));
    if (med >= UNIVERSE.floorUsd) ok.push({ symbol: r.symbol, med });
  }
  return ok.sort((a, b) => b.med - a.med).slice(0, UNIVERSE.topN).map((x) => x.symbol);
}

// tsmom_vn e σ por hora no instante t, com as velas de 1 h FECHADAS até t (a última tem de começar em t − 1 h).
// Mesma fórmula do registo de features (tsmom_vn v1 e volPerHour), sem o arrastar para esta função;
// um teste garante que os valores são iguais aos do registo.
export function trendAt(closed: Bar[], t: number): { tsm: number; sigma: number } | null {
  const i = closed.length - 1, H = 3_600_000;
  if (i < 672 || closed[i].t !== t - H) return null;
  const sd = (n: number) => { const r = rets(closed, i, n); if (!r) return null; const x = std(r); return Number.isFinite(x) && x > 0 ? x : null; };
  const s672 = sd(672), s168 = sd(168);
  if (!s672 || !s168) return null;
  const tsm = [168, 336, 672].reduce((a, n) => a + logRet(closed, i, n)! / (s672 * Math.sqrt(n)), 0) / 3;
  return Number.isFinite(tsm) ? { tsm, sigma: s168 } : null;
}
