// Motor CryptoScan f2c (o que corre hoje no cs-bot) como estratégia do laboratório.
// Serve de referência e de verificação: deve dar resultados próximos de backtest/run.ts
// (aqui só há uma posição de cada vez por moeda, e o stop com gap sai à abertura).
import { buildConfig, csSetupType, evaluateCandidate, type Candidate, type Kline } from '../../../supabase/functions/_shared/cs-engine.ts';
import type { Bar } from '../../engine.ts';
import type { Strategy } from '../core.ts';

const toKline = (b: Bar[]): Kline => ({ closes: b.map((x) => x.c), highs: b.map((x) => x.h), lows: b.map((x) => x.l), opens: b.map((x) => x.o), vols: b.map((x) => x.v) });

export function legacy(sens = 'balanced'): Strategy {
  const cfg = buildConfig({ sensitivity: sens, capital: 100, leverage: 12, riskPct: 0.75 });
  return {
    id: `legacy-${sens}`, name: `Motor CryptoScan f2c (${sens})`,
    hypothesis: 'Voto ponderado de 6 sinais (funding, OI, cascata, estrutura, thrust, breakout) + regime; alvo TP1 ≈ 1 R em 24 h.',
    tf: '15m', lookback: 200, needs: ['k15', 'funding', 'oi', 'lsr'],
    decide(v) {
      if (v.pos) return null;
      const k60 = v.k60(120);
      if (k60.length < 50) return null;
      const fund = v.funding(100).map((x) => x.r * 100);
      const prev = v.bars[v.bars.length - 97]?.c;
      const c: Candidate = {
        symbol: v.symbol, coin: v.symbol.replace(/USDT$/, ''), price: v.price,
        chg24: prev ? (v.price / prev - 1) * 100 : 0, fr: fund.length ? fund[fund.length - 1] : 0,
        turnover: Number.POSITIVE_INFINITY, lowLiq: false,
      };
      evaluateCandidate(c, {
        k15: toKline(v.bars), k60: toKline(k60), fund,
        oi: v.oi(96).map((x) => x.v).filter((x) => x > 0), lsr: v.lsr(24).map((x) => ({ buy: x.buy, sell: x.sell })),
      }, cfg);
      const p = c.plan;
      if (!c.dir || !p || p.rejected || (c.score ?? 0) < cfg.scoreThreshold || (c.confidence ?? 0) < cfg.minConfidence) return null;
      if (!(p.stopPct > 0) || p.stopPct > cfg.maxStopPct) return null;
      return { dir: c.dir > 0 ? 1 : -1, stop: p.stop, tp: p.tps[0].price, maxHoldMs: 86_400_000, setup: csSetupType(c.sigs!, c.dir) };
    },
  };
}
