// backtest/audit/trancado-cauda.ts — efeito do corte de preços (tailDays) no resultado de jun–nov/2026 do xsm-w e da tsm-w.
import { HOLDOUT_FROM } from '../lab/core.ts';
import { loadUniverseSeries } from '../universe/load.ts';
import { portStats, runPortfolio, type PortConfig } from '../portfolio/core.ts';
const here = new URL('..', import.meta.url).pathname, to = Date.UTC(2026, 10, 30, 23, 59, 59), w = { stepH: 24, rebalEvery: 7, weighting: 'ivol', q: 0.2 } as const;
for (const tailDays of [2, 30]) {
  const U = await loadUniverseSeries({ fromMs: HOLDOUT_FROM, toMs: to, dyn: true, oi: false, cacheDir: `${here}.cache`, warmupDays: 40, tailDays });
  const last = new Map(U.series.map((s) => [s.symbol, s.k60.at(-1)!.t])); let frozen = 0, froW = 0, n = 0;
  const run = (c: PortConfig, tr = false) => runPortfolio(U.series, U.btc, HOLDOUT_FROM, to, c, U.member, tr ? (x) => { n++; if (last.get(x.sym)! < x.t - 86400000) { frozen++; froW += Math.abs(x.v); } } : undefined);
  const ms = run({ id: 'xsm-w', signal: 'xsmom', ...w }, true);
  const f = (c: number) => { const s = portStats(ms, c, 0.15, 24, 400); return `${c}%: líquido ${(s.annNet * 100).toFixed(1)}%/ano, Sharpe ${s.sharpe.toFixed(2)}, bruto ${(s.annGross * 100).toFixed(1)}%`; };
  const leg = (k: 'longRet' | 'shortRet') => (ms.reduce((a, m) => a + m[k], 0) / ms.length * 36500).toFixed(1);
  const xs: number[] = []; for (let s = 1; s <= 100; s++) xs.push(portStats(run({ id: 'r', signal: 'random', ...w, seed: s }), 0.17, 0.15, 24, 1).sharpe);
  const me = portStats(ms, 0.17, 0.15, 24, 1).sharpe;
  console.log(`cauda ${tailDays} d · ${f(0.17)} · ${f(0.30)} · pernas long ${leg('longRet')} short ${leg('shortRet')} · percentil ${xs.filter((x) => x < me).length} · posição-dias congelados ${frozen}/${n} (${(froW / ms.length * 100).toFixed(1)}% do nocional médio)`);
}
