import { assert, assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import { applyMark, applyRebalance, DAY, netOf, PAPER, pickUniverse, targetFor, trendAt } from './paper.ts';
import { FEATURES, H1, snapshot, volPerHour } from './features/registry.ts';

Deno.test('paper: marcação aplica preço e funding e renormaliza os pesos', () => {
  const r = applyMark([{ symbol: 'A', v: 0.5, px: 100 }, { symbol: 'B', v: -0.5, px: 10 }], new Map([['A', 110], ['B', 9]]), new Map([['A', 0.001]]));
  assertAlmostEquals(r.gross, 0.05 + 0.05);
  assertAlmostEquals(r.fund, 0.0005);
  assertAlmostEquals(r.longRet, 0.05);
  const eq = 1 + 0.1 - 0.0005;
  assertAlmostEquals(r.pos[0].v, 0.55 / eq);
  assertAlmostEquals(r.pos[1].v, -0.45 / eq);
  assertEquals(r.pos[0].px, 110);
});

Deno.test('paper: rebalanceamento conta o nocional transacionado e o custo base', () => {
  const r = applyRebalance([{ symbol: 'A', v: 0.5, px: 1 }, { symbol: 'B', v: -0.5, px: 1 }], new Map([['A', 0.3], ['C', -0.7]]), new Map([['A', 1], ['C', 2]]));
  assertAlmostEquals(r.turnover, 0.5 + 0.2 + 0.7);
  assertEquals(r.pos.length, 2);
  assertAlmostEquals(netOf(0, 0, r.turnover), -1.4 * 0.17 / 200);
});

Deno.test('paper: pesos iguais aos do backtest (xsm-w neutra, tsm-w pelo sinal)', () => {
  const c = Array.from({ length: 20 }, (_, i) => ({ symbol: `S${i}`, tsm: i - 9.5, sigma: 0.01 + i * 0.001 }));
  const x = targetFor(PAPER[0], c, new Map());
  assertEquals(x.size, 8);   // 20% de cada lado
  assert([...x.entries()].filter(([, v]) => v > 0).every(([k]) => +k.slice(1) >= 16));
  assertAlmostEquals([...x.values()].reduce((s, v) => s + Math.abs(v), 0), 1);
  const t = targetFor(PAPER[1], c, new Map());
  assertEquals(t.size, 20);
  assert((t.get('S0') ?? 0) < 0 && (t.get('S19') ?? 0) > 0);
  assertAlmostEquals([...t.values()].reduce((s, v) => s + Math.abs(v), 0), 1);
});

Deno.test('paper: universo exige ter negociado ontem e mediana ≥ 10 M$', () => {
  const t = Date.UTC(2026, 11, 21);
  const days = (usd: number, lastOk = true) => Array.from({ length: 31 }, (_, k) => ({ t: t - (31 - k) * DAY, turnover: k === 30 && !lastOk ? 0 : usd }));
  const u = pickUniverse([
    { symbol: 'BIG', daily: days(100e6) }, { symbol: 'MID', daily: days(30e6) }, { symbol: 'SMALL', daily: days(5e6) },
    { symbol: 'STOPPED', daily: days(80e6, false) },
  ], t);
  assertEquals(u, ['BIG', 'MID']);
});

Deno.test('paper: tendência e σ iguais às do registo de features', () => {
  let p = 100, seed = 3;
  const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const t = Date.UTC(2026, 11, 21), k60 = Array.from({ length: 800 }, (_, k) => {
    const o = p; p *= Math.exp((R() - 0.48) * 0.02);
    return { t: t - (800 - k) * H1, o, h: Math.max(o, p) * 1.001, l: Math.min(o, p) * 0.999, c: p, v: 1 };
  });
  const got = trendAt(k60, t)!;
  const ref = snapshot({ symbol: 'X', k60, funding: [], oi: [] }, t, null, FEATURES.filter((f) => f.id === 'tsmom_vn')).values.tsmom_vn as number;
  assertAlmostEquals(got.tsm, ref, 1e-12);
  assertAlmostEquals(got.sigma, volPerHour(k60, k60.length - 1, 168)!, 1e-12);
  assertEquals(trendAt(k60.slice(0, -1), t), null);   // última vela não é a de t − 1 h
});
