// backtest/lab/stats.ts — estatística robusta à dependência entre trades (puro).
import { rng } from '../engine.ts';
import { tradeCostPct, type Fees, type LabTrade } from './core.ts';

// Intervalo de 95% do R médio por bootstrap em BLOCOS de tempo (por omissão, semanas de calendário).
// Trades da mesma semana vão juntos: apanha a correlação entre moedas (tudo mexe com o BTC) e a sobreposição
// de posições, que um intervalo "por trade" ignora. Também devolve o erro-padrão e o efeito mínimo detetável
// (80% de potência, 5% bilateral ≈ 2,8 × erro-padrão).
export function blockBootstrap(tr: LabTrade[], r: (t: LabTrade) => number = (t) => t.r, blockMs = 7 * 86_400_000, B = 2000, seed = 7) {
  const blocks = new Map<number, { s: number; n: number }>();
  for (const t of tr) { const k = Math.floor(t.entryT / blockMs); const b = blocks.get(k) ?? { s: 0, n: 0 }; b.s += r(t); b.n++; blocks.set(k, b); }
  const bl = [...blocks.values()], m = bl.length;
  if (m < 5) return { lo: null, hi: null, se: null, mde: null, blocks: m };
  const R = rng(seed), means: number[] = [];
  for (let i = 0; i < B; i++) {
    let s = 0, n = 0;
    for (let j = 0; j < m; j++) { const b = bl[Math.floor(R() * m)]; s += b.s; n += b.n; }
    means.push(n ? s / n : 0);
  }
  means.sort((a, b) => a - b);
  const mu = means.reduce((a, b) => a + b, 0) / B;
  const se = Math.sqrt(means.reduce((a, b) => a + (b - mu) ** 2, 0) / (B - 1));
  return { lo: means[Math.floor(0.025 * B)], hi: means[Math.floor(0.975 * B)], se, mde: 2.8 * se, blocks: m };
}

// Cenários de custos ida e volta (% do nocional). Base ≈ taker Bybit (0,055%/lado) + slippage.
export const COST_SCENARIOS = [
  { id: 'otimista', costRT: 0.08, note: 'ordens limite (maker) com pouco slippage' },
  { id: 'base', costRT: 0.17, note: 'ordens a mercado (taker) + slippage médio' },
  { id: 'conservador', costRT: 0.30, note: 'taker + slippage alto (moedas menos líquidas, eventos)' },
] as const;

// Recalcula o resultado líquido de um trade com outro custo (o bruto e o funding não mudam).
export const withCost = (t: LabTrade, costRT: number): LabTrade => {
  const costR = costRT / t.stopPct;
  return { ...t, costR, r: t.grossR - costR - t.fundR };
};
// Cenário de custos do perfil intradiário: recalcula com comissões maker/taker por tipo de entrada/saída.
export const withFees = (t: LabTrade, fees: Fees): LabTrade => withCost(t, tradeCostPct({ costRT: 0, fees }, !!t.maker, t.reason));
// Cenários pré-definidos (% do nocional por lado): conservador = taker VIP0 com slippage alto.
export const FEE_SCENARIOS: Record<'otimista' | 'base' | 'conservador', Fees> = {
  otimista: { maker: 0.0, taker: 0.04, slip: 0.01 },
  base: { maker: 0.02, taker: 0.055, slip: 0.03 },
  conservador: { maker: 0.02, taker: 0.055, slip: 0.08 },
};
