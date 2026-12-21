// Testes do laboratório com dados sintéticos (sem rede). deno test -A backtest/
import { assert, assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import type { Bar, Series } from '../engine.ts';
import { rng } from '../engine.ts';
import { simulateAccount } from './account.ts';
import { aggregate, baseline, BYBIT_VIP0, fundingSum, liqDistance, makeView, runStrategy, runTrade, TF_MS, type LabTrade, type Strategy } from './core.ts';
import { blockBootstrap, withCost } from './stats.ts';
import { gates } from './report.ts';
import { labReport } from './report.ts';

const H1 = 3_600_000, T0 = Date.UTC(2025, 0, 1);
const flatH = (n: number, p = 100): Bar[] => Array.from({ length: n }, (_, i) => ({ t: T0 + i * H1, o: p, h: p, l: p, c: p, v: 1 }));
const ser = (k60: Bar[], funding: { t: number; r: number }[] = []): Series => ({ symbol: 'XUSDT', k15: [], k60, funding, oi: [], lsr: [] });
const O = { costRT: 0.17, entry: 'close' as const };
type Run = ReturnType<typeof runTrade>;
const ok = (x: Run) => { if (!x || 'skip' in x) throw new Error('esperava um trade'); return x; };

Deno.test('aggregate: velas de 4 h e 1 d só com blocos completos e alinhados a UTC', () => {
  const b = flatH(24 * 3 + 5).map((x, i) => ({ ...x, h: 100 + i, l: 100 - i, c: 100 + i / 10, v: 1 }));
  const h4 = aggregate(b, H1, TF_MS['4h']);
  assertEquals(h4.length, 18 + 1);              // 77 h = 19 blocos completos de 4 h
  assertEquals(h4[1], { t: T0 + 4 * H1, o: b[4].o, h: b[7].h, l: b[7].l, c: b[7].c, v: 4 });
  assertEquals(aggregate(b, H1, TF_MS['1d']).length, 3);
});

Deno.test('makeView: só dados com timestamp ≤ instante da decisão', () => {
  const b = flatH(100);
  const s = ser(b, [{ t: T0 + 8 * H1, r: 0.001 }, { t: T0 + 16 * H1, r: 0.002 }]);
  const v = makeView(s, b, 9, H1, 5, 0);             // decisão no fecho da vela 9 → t = T0 + 10 h
  assertEquals(v.t, T0 + 10 * H1);
  assertEquals(v.bars.length, 5);
  assertEquals(v.bars[4].t, b[9].t);
  assertEquals(v.funding(10).length, 1);
  assertEquals(v.k60(1000).length, 10);
});

Deno.test('runTrade: stop antes do alvo na mesma vela; gap sai à abertura', () => {
  const b = flatH(50);
  b[11] = { ...b[11], h: 103, l: 97 };
  const r = ok(runTrade(ser(b), b, H1, 10, { dir: 1, stop: 99, tp: 102, maxHoldMs: 99 * H1 }, 'x', O));
  assertEquals([r.trade.reason, r.trade.exit], ['stop', 99]);
  const g = flatH(50); g[11] = { ...g[11], o: 97, h: 97.5, l: 96, c: 97 };
  const rg = ok(runTrade(ser(g), g, H1, 10, { dir: 1, stop: 99, maxHoldMs: 99 * H1 }, 'x', O));
  assertEquals(rg.trade.exit, 97);
  assertAlmostEquals(rg.trade.grossR, -3, 1e-9);
});

Deno.test('runTrade: trailing stop acompanha o melhor preço; tempo máximo fecha ao fecho', () => {
  const b = flatH(60);
  for (let i = 11; i <= 20; i++) b[i] = { ...b[i], o: 100 + (i - 11), h: 101 + (i - 11), l: 99.5 + (i - 11), c: 100.5 + (i - 11) };
  b[21] = { ...b[21], o: 109, h: 109, l: 105, c: 106 };
  const r = ok(runTrade(ser(b), b, H1, 10, { dir: 1, stop: 98, trail: 2, maxHoldMs: 99 * H1 }, 'x', O));
  assertEquals(r.trade.reason, 'trail');
  assertEquals(r.trade.exit, 108);                  // melhor máximo 110 − 2
  const t = ok(runTrade(ser(flatH(60)), flatH(60), H1, 10, { dir: -1, stop: 101, maxHoldMs: 5 * H1 }, 'x', O));
  assertEquals([t.trade.reason, t.j], ['time', 15]);
});

Deno.test('funding: longs pagam funding positivo, shorts recebem; entra no R líquido', () => {
  const b = flatH(40);
  const f = [{ t: T0 + 12 * H1, r: 0.001 }, { t: T0 + 20 * H1, r: 0.001 }, { t: T0 + 30 * H1, r: 0.001 }];
  assertAlmostEquals(fundingSum(ser(b, f), T0 + 11 * H1, T0 + 21 * H1), 0.002, 1e-12);
  const L = ok(runTrade(ser(b, f), b, H1, 10, { dir: 1, stop: 98, maxHoldMs: 12 * H1 }, 'x', O)).trade;
  assertAlmostEquals(L.fundR, 0.002 * 100 / 2, 1e-9);        // 0,2% de funding com stop de 2% = 0,1 R
  assertAlmostEquals(L.r, L.grossR - 0.17 / 2 - 0.1, 1e-9);
  const S = ok(runTrade(ser(b, f), b, H1, 10, { dir: -1, stop: 102, maxHoldMs: 12 * H1 }, 'x', O)).trade;
  assertAlmostEquals(S.fundR, -0.1, 1e-9);
});

// Estratégia de teste: segue a direção das últimas 3 velas diárias, sai quando inverte.
const flip: Strategy = {
  id: 'test-flip', name: 'teste', hypothesis: 'teste', tf: '1d', lookback: 4, needs: [],
  decide(v) {
    const c = v.bars.map((b) => b.c), up = c[3] > c[0] ? 1 : -1;
    if (v.pos) return v.pos !== up ? 'exit' : null;
    return { dir: up as 1 | -1, stop: v.price * (1 - up * 0.05), maxHoldMs: 60 * 86_400_000, setup: up > 0 ? 'long' : 'short' };
  },
};
function walkH(days: number, seed: number): Bar[] {
  const R = rng(seed), out: Bar[] = []; let p = 100;
  for (let i = 0; i < days * 24; i++) { const o = p; p *= 1 + (R() - 0.5) * 0.01; out.push({ t: T0 + i * H1, o, h: Math.max(o, p) * 1.001, l: Math.min(o, p) * 0.999, c: p, v: 1 }); }
  return out;
}

Deno.test('runStrategy: decisões só nos fechos diários, uma posição de cada vez, saída por sinal', () => {
  const s = ser(walkH(120, 5));
  const tr = runStrategy(flip, s, T0 + 5 * 86_400_000, T0 + 119 * 86_400_000, O);
  assert(tr.length > 3);
  for (const t of tr) assertEquals(t.entryT % 86_400_000, 0);
  for (let i = 1; i < tr.length; i++) assert(tr[i].entryT >= tr[i - 1].exitT, 'sem posições sobrepostas');
  assert(tr.some((t) => t.reason === 'signal'));
  const base = baseline(tr, new Map([[s.symbol, s]]), '1d', O);
  assertEquals(base.length, tr.length);
  for (let i = 0; i < tr.length; i++) assert(base[i].exitT <= tr[i].exitT);
});

const mkT = (entryT: number, exitT: number, r: number, stopPct = 2): LabTrade => ({
  symbol: 'A', setup: 's', dir: 1, t: entryT, entryT, exitT, j0: 0, entry: 100, stop0: 98, exit: 100, reason: 'time', stopPct, grossR: r, costR: 0, fundR: 0, r,
});

Deno.test('conta: capitalização, máximo de posições, teto de alavancagem e pior queda', () => {
  const a = simulateAccount([mkT(0, 10, 1), mkT(20, 30, 1)], { capital: 1000, riskPct: 1, maxPos: 5, maxLev: 10 });
  assertAlmostEquals(a.final, 1000 * 1.01 * 1.01, 1e-9);
  const b = simulateAccount([mkT(0, 10, 1), mkT(5, 15, 1)], { capital: 1000, riskPct: 1, maxPos: 1, maxLev: 10 });
  assertEquals([b.taken, b.skipped], [1, 1]);
  // stop de 0,1% com risco de 1% pediria 10× o capital; teto de 2× corta o risco para 1/5.
  const c = simulateAccount([mkT(0, 10, 1, 0.1)], { capital: 1000, riskPct: 1, maxPos: 5, maxLev: 2 });
  assertAlmostEquals(c.final, 1000 + 10 * 0.2, 1e-9);
  const d = simulateAccount([mkT(0, 1, 10), mkT(2, 3, -20), mkT(4, 5, 5)], { capital: 1000, riskPct: 1, maxPos: 5, maxLev: 10 });
  assertAlmostEquals(d.maxDD, 1 - (1100 - 220) / 1100, 1e-9);
});

Deno.test('relatório gera-se com conta e grelha de risco', () => {
  const s = ser(walkH(200, 9));
  const tr = runStrategy(flip, s, T0 + 5 * 86_400_000, T0 + 199 * 86_400_000, O);
  const md = labReport({ strategy: flip, fromMs: T0, toMs: T0 + 199 * 86_400_000, symbols: ['XUSDT'], source: 'sintético', costRT: 0.17, holdout: false, trades: tr, base: baseline(tr, new Map([[s.symbol, s]]), '1d', O), acctOpts: { capital: 1000, riskPct: 1, maxPos: 5, maxLev: 10 } });
  for (const h of ['## Veredicto', '## Conta simulada', 'Retorno por mês', 'Sensibilidade ao risco']) assert(md.includes(h), h);
});

Deno.test('entrada na abertura da vela seguinte; sem entrada se a abertura já passou o stop ou o alvo', () => {
  const b = flatH(50);
  b[11] = { ...b[11], o: 100.5, h: 100.6, l: 100.4, c: 100.5 };
  const r = ok(runTrade(ser(b), b, H1, 10, { dir: 1, stop: 99, maxHoldMs: 3 * H1 }, 'x', { costRT: 0.17 }));
  assertEquals([r.trade.entry, r.trade.entryT], [100.5, b[11].t]);
  assertAlmostEquals(r.trade.stopPct, 1.5 / 100.5 * 100, 1e-9);
  const g = flatH(50); g[11] = { ...g[11], o: 98.5, h: 98.6, l: 98.4, c: 98.5 };
  assertEquals(runTrade(ser(g), g, H1, 10, { dir: 1, stop: 99, maxHoldMs: 3 * H1 }, 'x', { costRT: 0.17 }), { skip: true });
  const t = flatH(50); t[11] = { ...t[11], o: 102.5 };
  assertEquals(runTrade(ser(t), t, H1, 10, { dir: 1, stop: 99, tp: 102, maxHoldMs: 3 * H1 }, 'x', { costRT: 0.17 }), { skip: true });
});

Deno.test('custos: cenário recalcula o líquido sem mexer no bruto nem no funding', () => {
  const t = mkT(0, 1, 0.5);
  const c = withCost({ ...t, grossR: 0.5, fundR: 0.05 }, 0.3);
  assertAlmostEquals(c.costR, 0.15, 1e-12);
  assertAlmostEquals(c.r, 0.5 - 0.15 - 0.05, 1e-12);
});

Deno.test('bootstrap por blocos: intervalo contém a média e alarga com trades correlacionados', () => {
  const W = 7 * 86_400_000, R = rng(3);
  const indep = Array.from({ length: 400 }, (_, i) => mkT(i * W / 4, i * W / 4 + 1, R() < 0.5 ? 1 : -1));
  const a = blockBootstrap(indep);
  assert(a.lo! < 0 && a.hi! > 0);
  // mesmo resultado repetido 4× dentro de cada semana (4 moedas a mexer juntas): o intervalo tem de alargar.
  const corr = Array.from({ length: 400 }, (_, i) => { const w = Math.floor(i / 4); return mkT(w * W, w * W + 1, (Math.sin(w * 12.9898) * 43758.5453 % 1 + 1) % 1 < 0.5 ? 1 : -1); });
  const b = blockBootstrap(corr);
  assert((b.hi! - b.lo!) > 1.5 * (a.hi! - a.lo!), `${b.hi! - b.lo!} vs ${a.hi! - a.lo!}`);
  assertEquals(blockBootstrap(indep.slice(0, 3)).lo, null);
});

Deno.test('gates: lista fixa de critérios; poucos trades dá "sem leitura"', () => {
  const g = gates([mkT(0, 1, 1)], [mkT(0, 1, -1)]);
  assertEquals(g.list.length, 5);
  assert(g.verdict.includes('Sem leitura'));
});

Deno.test('intradiário: limite só enche se negociar para lá; custos maker/taker por tipo de saída', () => {
  const F = { costRT: 0, entry: 'next' as const, fees: BYBIT_VIP0 };
  const b = flatH(50);
  b[11] = { ...b[11], l: 99.5 };                     // toca 99,5 mas não passa: não enche
  const nf = runTrade(ser(b), b, H1, 10, { dir: 1, limit: 99.5, stop: 99, tp: 101, maxHoldMs: 9 * H1 }, 'x', F);
  assert(nf && 'skip' in nf);
  b[11] = { ...b[11], l: 99.4 }; b[12] = { ...b[12], h: 101.2 };
  const r = ok(runTrade(ser(b), b, H1, 10, { dir: 1, limit: 99.5, stop: 99, tp: 101, maxHoldMs: 9 * H1 }, 'x', F)).trade;
  assertEquals([r.entry, r.reason, r.maker], [99.5, 'tp', true]);
  assertAlmostEquals(r.costR, 0.04 / (0.5 / 99.5 * 100), 1e-9);      // maker + maker
  const m = flatH(50); m[12] = { ...m[12], l: 98.5 };
  const s = ok(runTrade(ser(m), m, H1, 10, { dir: 1, stop: 99, maxHoldMs: 9 * H1 }, 'x', F)).trade;
  assertAlmostEquals(s.costR, 2 * 0.085 / 1, 1e-9);                   // taker+slip nos dois lados, stop a 1%
});

Deno.test('intradiário: liquidação antes do stop perde a margem inteira', () => {
  assertAlmostEquals(liqDistance(25, 0.5), 0.035, 1e-12);
  const b = flatH(50); b[12] = { ...b[12], l: 96 };                   // −4%: passa a liquidação a 25× (−3,5%)
  const o = { costRT: 0, entry: 'next' as const, lev: 25, mmr: 0.5 };
  const r = ok(runTrade(ser(b), b, H1, 10, { dir: 1, stop: 95, maxHoldMs: 9 * H1 }, 'x', o)).trade;
  assertEquals(r.reason, 'liq');
  assertAlmostEquals(r.grossR, -(100 / 25) / 5, 1e-9);               // perde 4% do preço = margem; stop era 5%
  const ok10 = ok(runTrade(ser(b), b, H1, 10, { dir: 1, stop: 97, maxHoldMs: 9 * H1 }, 'x', o)).trade;
  assertEquals(ok10.reason, 'stop');                                   // stop a 3% fica antes da liquidação
});
