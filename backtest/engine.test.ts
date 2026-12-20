// Testes do backtester com séries sintéticas (sem rede). deno test backtest/
import { assert, assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import { buildConfig, COST_RT, evaluateSeries, H1, M15, MAX_HOLD, rng, settle, signals, stats, windowAt, type Bar, type Series, type Trade } from './engine.ts';
import { report, runBacktest } from './report.ts';

const T0 = Date.UTC(2025, 0, 1);
const flat = (n: number, p = 100, t0 = T0): Bar[] => Array.from({ length: n }, (_, i) => ({ t: t0 + i * M15, o: p, h: p, l: p, c: p, v: 1 }));

function walk(symbol: string, days: number, seed: number, vol = 0.004): Series {
  const R = rng(seed), k15: Bar[] = [];
  let p = 100;
  for (let i = 0; i < days * 96; i++) {
    const o = p; p = p * (1 + (R() - 0.5) * 2 * vol + (Math.sin(i / 300) * vol) / 4);
    const h = Math.max(o, p) * (1 + R() * vol / 2), l = Math.min(o, p) * (1 - R() * vol / 2);
    k15.push({ t: T0 + i * M15, o, h, l, c: p, v: 1000 + R() * 500 });
  }
  const k60: Bar[] = [];
  for (let i = 0; i + 4 <= k15.length; i += 4) {
    const g = k15.slice(i, i + 4);
    k60.push({ t: g[0].t, o: g[0].o, h: Math.max(...g.map((b) => b.h)), l: Math.min(...g.map((b) => b.l)), c: g[3].c, v: g.reduce((a, b) => a + b.v, 0) });
  }
  const funding = [], oi = [], lsr = [];
  for (let t = T0; t < T0 + days * 86_400_000; t += 8 * H1) funding.push({ t, r: (R() - 0.5) * 0.0006 });
  let o = 1e6;
  for (let t = T0; t < T0 + days * 86_400_000; t += M15) { o *= 1 + (R() - 0.5) * 0.01; oi.push({ t, v: o }); }
  for (let t = T0; t < T0 + days * 86_400_000; t += H1) { const b = 0.35 + R() * 0.3; lsr.push({ t, buy: b, sell: 1 - b }); }
  return { symbol, k15, k60, funding, oi, lsr };
}

Deno.test('windowAt: só velas fechadas e dados com timestamp ≤ decisão (sem olhar para o futuro)', () => {
  const s = walk('XUSDT', 10, 1);
  for (const i of [300, 301, 555, 900]) {
    const w = windowAt(s, i);
    assertEquals(w.t, s.k15[i].t + M15);
    assertEquals(w.k15[w.k15.length - 1].t, s.k15[i].t);
    assert(w.k15.length <= 200);
    const last60 = s.k60.filter((b) => b.t + H1 <= w.t).pop()!;
    assertEquals(w.k60[w.k60.length - 1].t, last60.t);
    assert(s.funding.filter((x) => x.t <= w.t).length >= w.fund.length);
    const nextF = s.funding.find((x) => x.t > w.t);
    if (nextF) assert(w.fund[w.fund.length - 1] !== nextF.r * 100 || s.funding.filter((x) => x.t <= w.t).pop()!.r === nextF.r);
  }
});

Deno.test('evaluateSeries: alterar o futuro não muda as leituras passadas', () => {
  const s = walk('XUSDT', 12, 7);
  const cfg = buildConfig({ sensitivity: 'loose' });
  const cut = T0 + 8 * 86_400_000;
  const a = evaluateSeries(s, cfg, T0, cut);
  const s2: Series = structuredClone(s);
  for (const b of s2.k15) if (b.t >= cut) { b.c *= 1.5; b.h *= 1.5; b.l *= 1.5; b.o *= 1.5; }
  for (const b of s2.k60) if (b.t >= cut) { b.c *= 1.5; b.h *= 1.5; b.l *= 1.5; b.o *= 1.5; }
  for (const f of s2.funding) if (f.t > cut) f.r = 0.01;
  const b = evaluateSeries(s2, cfg, T0, cut);
  assertEquals(b.map((o) => [o.t, o.dir, o.score]), a.map((o) => [o.t, o.dir, o.score]));
});

Deno.test('settle: stop antes do TP1 na mesma vela (como o cs-settle)', () => {
  const bars = flat(200);
  bars[11] = { ...bars[11], h: 102, l: 98 };          // toca nos dois
  const r = settle(bars, 10, 1, 100, 99, 101, 1, 1)!;
  assertEquals(r.hit, 'stop');
  assertAlmostEquals(r.r, -1 - COST_RT / 1, 1e-9);
  const s = settle(bars, 10, -1, 100, 101, 99, 1, 1)!;
  assertEquals(s.hit, 'stop');
});

Deno.test('settle: TP1, vela da decisão não conta, timeout ao fecho e null sem velas futuras', () => {
  const bars = flat(200);
  bars[10] = { ...bars[10], h: 105, l: 95 };          // vela da decisão: ignorada
  bars[15] = { ...bars[15], h: 101.5 };
  const tp = settle(bars, 10, 1, 100, 99, 101, 1.02, 1)!;
  assertEquals([tp.hit, tp.bars], ['tp1', 5]);
  assertAlmostEquals(tp.r, 1.02 - COST_RT, 1e-9);
  const b2 = flat(200); b2[10 + MAX_HOLD].c = 100.5;
  const to = settle(b2, 10, 1, 100, 99, 101, 1, 1)!;
  assertEquals(to.hit, 'timeout');
  assertAlmostEquals(to.r, 0.5 - COST_RT, 1e-9);
  assertEquals(settle(flat(50), 10, 1, 100, 99, 101, 1, 1), null);
});

Deno.test('stats: eventos agrupam sinais da mesma hora e direção; intervalo usa eventos', () => {
  const mk = (t: number, dir: number, r: number): Trade => ({ symbol: 'A', t, dir, setup: '', regime: '', score: 0, conf: 0, stopPct: 1, r, hit: 'x', bars: 1 });
  const tr = [mk(T0, 1, 1), mk(T0 + 60_000, 1, 1), mk(T0, -1, -1), mk(T0 + 2 * H1, 1, 1)];
  const s = stats(tr);
  assertEquals([s.n, s.events], [4, 3]);
  assertAlmostEquals(s.avg!, 0.5, 1e-9);
  assertAlmostEquals(s.win!, 0.75, 1e-9);
  assertAlmostEquals(s.maxDD, 1, 1e-9);
  assertAlmostEquals(s.avgCostR!, COST_RT, 1e-9);
});

Deno.test('signals: 1 por moeda/lado/hora', () => {
  const s = walk('XUSDT', 15, 3, 0.008);
  const cfg = buildConfig({ sensitivity: 'loose' });
  const obs = evaluateSeries(s, cfg, T0, T0 + 14 * 86_400_000);
  const tr = signals(obs, new Map([[s.symbol, s]]), { score: 0, conf: 0, stop: 100 });
  const keys = tr.map((t) => `${t.dir}|${Math.floor(t.t / H1)}`);
  assertEquals(new Set(keys).size, keys.length);
});

Deno.test('ponta a ponta: passeio aleatório não dá edge e o relatório gera-se', () => {
  const ser = [walk('AUSDT', 40, 11, 0.006), walk('BUSDT', 40, 12, 0.006), walk('CUSDT', 40, 13, 0.006)];
  const res = runBacktest(ser, { fromMs: T0 + 5 * 86_400_000, toMs: T0 + 39 * 86_400_000, sens: 'loose' });
  assert(res.obs > 0, 'o motor tem de produzir leituras com direção');
  assert(res.base.A.length > 50 && res.base.B.length > 50);
  const A = stats(res.base.A), B = stats(res.base.B);
  // Sem padrão nos dados, o resultado médio fica perto de -custos (nunca um edge claro).
  assert(A.avg! < 0.15 && B.avg! < 0.15, `A=${A.avg} B=${B.avg}`);
  const md = report(res);
  for (const h of ['## Veredicto', '## Robustez', 'Baseline B', '## Por símbolo']) assert(md.includes(h), h);
  assertEquals(res.grid.length, 9);
});
