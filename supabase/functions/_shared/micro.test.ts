import { assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import { barsFrom, bookFeatures, breakEven, labelPath, tradeAgg, type Bar1 } from './micro.ts';

Deno.test('ponto de equilíbrio: +1% / −0,5% com 0,17% de custo exige ~44,7% de acerto', () => {
  assertAlmostEquals(breakEven(), 0.67 / 1.5, 1e-12);
  assertAlmostEquals(breakEven(1, 0.5, 0), 1 / 3, 1e-12);   // sem custos, o acaso (1 em 3) empata
});

Deno.test('livro: spread, microprice, desequilíbrio e bandas só até onde o livro chega', () => {
  const bids: [number, number][] = [[99.99, 3], [99.96, 10], [99.9, 5], [99.5, 100]];
  const asks: [number, number][] = [[100.01, 1], [100.04, 2], [100.2, 50]];
  const f = bookFeatures(bids, asks)!;
  assertAlmostEquals(f.mid, 100, 1e-9);
  assertAlmostEquals(f.spread_bps, 2, 1e-9);
  assertAlmostEquals(f.imb_l1, 0.5, 1e-12);                       // (3 − 1) / 4
  assertAlmostEquals(f.micro_bps, (99.99 * 1 + 100.01 * 3) / 4 / 100 * 1e4 - 1e4, 1e-6);   // puxado para o ask
  assertAlmostEquals(f.cover_bps, 20, 1e-6);                     // o ask só chega a +0,20%
  assertAlmostEquals(f.dep.b5!, 99.99 * 3 + 99.96 * 10, 1e-6);   // 99,95 ≤ p
  assertAlmostEquals(f.dep.a5!, 100.01 * 1 + 100.04 * 2, 1e-6);
  assertAlmostEquals(f.dep.b10!, 99.99 * 3 + 99.96 * 10 + 99.9 * 5, 1e-6);
  assertEquals(f.dep.b25, null); assertEquals(f.imb.i25, null);  // para lá da cobertura → nulo, não zero
  assertEquals(bookFeatures([[100, 1]], [[99, 1]]), null);       // livro cruzado
});

Deno.test('fluxo: só o minuto pedido; cobertura cai quando a API corta no máximo', () => {
  const T = 1_000_000_000_000;
  const tr = [
    { t: T - 1000, p: 10, q: 1, side: 'Buy' as const },     // antes do minuto
    { t: T + 1000, p: 10, q: 2, side: 'Buy' as const },
    { t: T + 30_000, p: 12, q: 1, side: 'Sell' as const },
    { t: T + 60_000, p: 11, q: 9, side: 'Buy' as const },   // já é o minuto seguinte
  ];
  const a = tradeAgg(tr, T, T + 60_000, 1000);
  assertEquals(a.n, 2); assertEquals(a.buy_usd, 20); assertEquals(a.sell_usd, 12);
  assertAlmostEquals(a.vwap!, 32 / 3, 1e-12); assertEquals(a.hi, 12); assertEquals(a.lo, 10); assertEquals(a.cov, 1);
  const cut = tradeAgg(tr.slice(1), T, T + 60_000, 3);           // veio o máximo (3) e a mais antiga é T+1 s
  assertAlmostEquals(cut.cov, 59 / 60, 1e-12);
  assertEquals(tradeAgg([], T, T + 60_000, 1000).vwap, null);
});

const bars = (path: [number, number, number][], t0 = 0): Bar1[] => path.map(([h, l, c], k) => ({ t: t0 + k * 60_000, o: c, h, l, c }));
const flat = (n: number, v = 100) => Array.from({ length: n }, () => [v + 0.1, v - 0.1, v] as [number, number, number]);

Deno.test('etiqueta: alvo, stop, ambíguo, tempo e falta de velas', () => {
  const up = bars([...flat(10), [101.2, 100, 101], ...flat(49, 101)]);
  const L = labelPath(100, 1, up)!;
  assertEquals(L.out, 'tp'); assertEquals(L.mins, 11); assertEquals(L.ret, 1);
  const S = labelPath(100, -1, up)!;                               // o short leva o stop na mesma vela de 101,2
  assertEquals(S.out, 'sl'); assertEquals(S.mins, 11); assertAlmostEquals(S.mae, -1.2, 1e-9);
  const both = bars([...flat(5), [101.5, 99.3, 100], ...flat(54)]);
  assertEquals(labelPath(100, 1, both)!.out, 'amb');
  const T = labelPath(100, 1, bars([...flat(59), [100.3, 100, 100.25]]))!;
  assertEquals(T.out, 'time'); assertAlmostEquals(T.ret, 0.25, 1e-9); assertAlmostEquals(T.mfe, 0.3, 1e-9);
  assertEquals(labelPath(100, 1, bars(flat(30))), null);
  // stop do short: o preço sobe 0,5% acima do bid de entrada
  assertEquals(labelPath(100, -1, bars([[100.6, 99.9, 100.4], ...flat(59)]))!.out, 'sl');
});

Deno.test('velas: exige 60 seguidas a partir do minuto certo', () => {
  const b = bars(flat(70), 600_000);
  assertEquals(barsFrom(b, 600_000 + 5 * 60_000, 60)!.length, 60);
  assertEquals(barsFrom(b, 600_000 + 15 * 60_000, 60), null);      // não há 60 depois deste
  const gap = [...b.slice(0, 20), ...b.slice(21)];
  assertEquals(barsFrom(gap, 600_000, 60), null);                  // buraco
});
