// Testes do range trading com dados sintéticos (sem rede). deno test -A backtest/
import { assert, assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import { BYBIT_VIP0, type LabTrade } from '../lab/core.ts';
import { toCols } from './data.ts';
import { buildShared, clampStop, levFor, runVariant, simulateBook, VARIANTS } from './core.ts';

const M3 = 180_000, M15 = 900_000, T0 = Date.UTC(2025, 0, 1);
// intervalo sintético 100–103: mínimos de 15 min a 99,95 nas velas 10, 22, 34, 46…; máximos a 103,05 nas 16, 28, 40…
function series(n15 = 70) {
  const m = (i: number) => 101.5 - 1.5 * Math.cos(2 * Math.PI * (i - 10) / 12);
  const raw: number[][] = [];
  for (let i = 0; i < n15; i++) {
    const o = m(i - 1), c = m(i), h = Math.max(o, c) + 0.05, l = Math.min(o, c) - 0.05, t = T0 + i * M15;
    raw.push([t, o, o, o, o], [t + M3, o, h, o, h], [t + 2 * M3, h, h, l, l], [t + 3 * M3, l, Math.max(l, c), l, c], [t + 4 * M3, c, c, c, c]);
  }
  return raw;
}

Deno.test('range: níveis de 15 min a partir de pivôs (ativos com 2 pivôs, sem olhar para o futuro)', () => {
  const sh = buildShared(toCols(series()));
  assertEquals(sh.t15.length, 70);
  assertEquals(sh.snaps[26].filter((L) => L.type === 1).length, 0);     // 2.º pivô baixo (vela 22) só se confirma no fecho da 27
  const s = sh.snaps[27].find((L) => L.type === 1)!;
  assertAlmostEquals(s.price, 99.95, 1e-9);
  assertEquals(s.cnt, 2);
  assert(sh.snaps[33].some((L) => L.type === -1 && Math.abs(L.price - 103.05) < 1e-9));
});

Deno.test('range: furo e recuperação (C) entra e vai ao alvo; o toque (A) é apanhado pelo mesmo furo', () => {
  const raw = series();
  const j = 46 * 5 + 2;                                // a vela de 3 min com o mínimo da vela de 15 min 46
  raw[j][3] = 99.5; raw[j][4] = 100.1;                 // fura a zona (99,95 − 0,125) e fecha acima do nível
  raw[j + 1][1] = 100.1; raw[j + 1][3] = Math.min(raw[j + 1][3], 100.1);
  const k3 = toCols(raw), sh = buildShared(k3);
  const run = (id: string) => runVariant(VARIANTS.find((v) => v.id === id)!, 'X', k3, [], sh, BYBIT_VIP0, T0, T0 + 99 * M15);
  const c = run('C-far-a').filter((t) => t.dir === 1);
  assertEquals(c.length, 1);
  assertEquals([c[0].entry, c[0].reason], [100.1, 'tp']);
  assert(c[0].stop0 < 99.45 && c[0].stop0 > 99.4);    // mínimo do furo − folga (máx. de 0,05% e 0,1 ATR)
  assert(c[0].grossR > 2);
  const a = run('A-far-a').filter((t) => t.dir === 1);
  assertEquals(a.length, 1);
  assertEquals([a[0].maker, a[0].reason], [true, 'stop']);
  assertAlmostEquals(a[0].stopPct, 0.4, 1e-9);         // stop alargado ao mínimo de 0,4%
});

Deno.test('range: stop mínimo/máximo e alavancagem coerente com a liquidação', () => {
  assertAlmostEquals(clampStop(100, 99.9, 1)!, 99.6, 1e-9);
  assertEquals(clampStop(100, 98, 1), null);
  assertEquals(clampStop(100, 100.5, 1), null);
  assertEquals(levFor(0.015), 25);
  assertEquals(levFor(0.004), 25);
  assert(1 / levFor(0.015) - 0.005 >= 2 * 0.015 - 1e-12 || levFor(0.015) === 25);
});

Deno.test('carteira: máximo no mesmo sentido e travão diário de −3 R', () => {
  const H = 3_600_000;
  const tr = (h: number, dir: number, r: number): LabTrade => ({ symbol: 'X', setup: 's', dir, t: T0 + h * H, entryT: T0 + h * H, exitT: T0 + (h + 1) * H, j0: 0, entry: 1, stop0: 1, exit: 1, reason: 'stop', stopPct: 0.5, grossR: r, costR: 0, fundR: 0, r });
  const b = simulateBook([tr(0, 1, 1), { ...tr(0, 1, 1), exitT: T0 + 3 * H }, { ...tr(0, 1, 1), exitT: T0 + 4 * H }]);
  assertEquals([b.taken, b.skipped], [2, 1]);          // o 3.º long ao mesmo tempo fica de fora
  const d = simulateBook([tr(1, 1, -1.5), tr(3, -1, -1.6), tr(5, 1, 2)]);
  assertEquals([d.taken, d.braked], [2, 1]);           // −3,1 R no dia: o terceiro já não entra
});
