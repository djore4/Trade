import { assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import { aggregate, bhThreshold, exitIndex, M3, M15, pathFrom, prevMax, prevMin, rollingPct, type K3 } from './core.ts';

const mk = (rowsIn: [number, number, number, number][], t0 = 0): K3 => {
  const n = rowsIn.length, f = (i: number) => Float64Array.from(rowsIn.map((r) => r[i]));
  return { t: Float64Array.from(rowsIn.map((_, i) => t0 + i * M3)), o: f(0), h: f(1), l: f(2), c: f(3), v: new Float64Array(n).fill(10), tb: new Float64Array(n).fill(6), n };
};

Deno.test('agregação: só grupos completos e alinhados; end aponta para a última vela de 3 min', () => {
  const k = mk(Array.from({ length: 12 }, (_, i) => [100 + i, 101 + i, 99 + i, 100.5 + i] as [number, number, number, number]));
  const a = aggregate(k, M15);
  assertEquals(a.n, 2); assertEquals(a.end[0], 4); assertEquals(a.o[1], 105); assertEquals(a.h[1], 110); assertEquals(a.c[1], 109.5); assertEquals(a.v[0], 50); assertEquals(a.tb[0], 30);
});

Deno.test('máximo/mínimo das velas anteriores excluem a atual', () => {
  const x = Float64Array.from([1, 5, 2, 3, 9, 1]);
  assertEquals([...prevMax(x, 3)].slice(3), [5, 5, 9]);
  assertEquals([...prevMin(x, 3)].slice(3), [1, 2, 2]);
});

Deno.test('percentil móvel usa só o passado', () => {
  const p = rollingPct(Float64Array.from([1, 2, 3, 4, 10, 0]), 4, 3);
  assertEquals(Number.isNaN(p[2]), true);
  assertAlmostEquals(p[3], 1, 1e-12);     // 4 acima de {1,2,3}
  assertAlmostEquals(p[4], 1, 1e-12);     // 10 acima de {1,2,3,4}
  assertAlmostEquals(p[5], 0, 1e-12);     // 0 abaixo de {2,3,4,10}
});

Deno.test('percurso: alvo, stop, stop e alvo na mesma vela, saída por tempo, abertura para lá do stop', () => {
  const flat = (n: number) => Array.from({ length: n }, () => [100, 100.2, 99.8, 100] as [number, number, number, number]);
  // vela 0 = decisão; entrada na abertura da vela 1 (100); ATR = 1
  const up = mk([...flat(2), [100, 101.6, 99.9, 101.5], ...flat(80)]);
  const p = pathFrom(up, 0, 1, 1)!;
  assertEquals(p.rg[exitIndex(1.5, 1, 80)], 1.5);           // alvo 1,5 ATR com stop 1 → +1,5 R
  assertEquals(p.rg[exitIndex(3, 1, 20)], 0);               // sem alvo em 60 min, fecho a 100
  const s = pathFrom(up, 0, -1, 1)!;                          // o short leva o stop de 1 ATR na vela de 101,6
  assertEquals(s.rg[exitIndex(0.5, 1, 80)], -1);
  const both = mk([...flat(2), [100, 101.2, 98.8, 100], ...flat(80)]);
  assertEquals(pathFrom(both, 0, 1, 1)!.rg[exitIndex(1, 1, 80)], -1);   // os dois na mesma vela → stop
  const gap = mk([...flat(2), [98, 98.2, 97.5, 98], ...flat(80)]);
  assertAlmostEquals(pathFrom(gap, 0, 1, 1)!.rg[exitIndex(1, 1, 80)], -2, 1e-9);   // abre 2 ATR abaixo → −2 R
  assertAlmostEquals(p.riskPct[1], 1, 1e-6);                 // stop de 1 ATR = 1% de 100
  assertEquals(pathFrom(mk(flat(40)), 0, 1, 1), null);       // faltam velas
});

Deno.test('Benjamini-Hochberg', () => {
  assertEquals(bhThreshold([0.001, 0.008, 0.039, 0.041, 0.042, 0.06, 0.074, 0.205, 0.212, 0.216], 0.05), 0.008);
  assertEquals(bhThreshold([0.5, 0.9], 0.1), -1);
});
