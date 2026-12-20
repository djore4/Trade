import { assert, assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import { asOf, parseFred } from './macro.ts';
import { btcVsMa, classify, episodes, regimeValues, welchT } from './regime.ts';

const DAY = 86_400_000, T = Date.UTC(2022, 0, 10);

Deno.test('FRED: atraso de publicação e valores em falta', () => {
  const s = parseFred('observation_date,DGS2\n2022-01-03,0.78\n2022-01-04,.\n2022-01-05,0.83\n', 1);
  assertEquals(s.length, 2);
  assertEquals(asOf(s, Date.UTC(2022, 0, 3)), null);            // ainda não publicado
  assertEquals(asOf(s, Date.UTC(2022, 0, 4)), 0.78);
  assertEquals(asOf(s, Date.UTC(2022, 0, 6)), 0.83);
  assertEquals(asOf(s, Date.UTC(2022, 3, 6)), null);             // velho demais
});

Deno.test('BTC vs média: só dias fechados; sinal certo', () => {
  const d = Array.from({ length: 250 }, (_, k) => ({ t: T + k * DAY, c: 100 + k }));
  const x = btcVsMa(d, T + 250 * DAY)!;
  assert(x > 0);
  assertAlmostEquals(x, (349 / ((150 + 349) / 2) - 1) * 100, 1e-9);
  assertEquals(btcVsMa(d, T + 249 * DAY + DAY / 2), btcVsMa(d, T + 249 * DAY));   // o dia 249 ainda não fechou
});

Deno.test('classificação, episódios e Welch', () => {
  const empty = { WALCL: [], WTREGEN: [], RRPONTSYD: [], DTWEXBGS: [], DGS2: [], VIXCLS: [], FNG: [{ t: T, v: 13 }] };
  const r = classify(regimeValues({ macro: empty, btcDaily: [] }, T + DAY, -4));
  assertEquals(r.fng, 'medo extremo'); assertEquals(r.alts_btc, 'BTC a ganhar'); assertEquals(r.dxy, null);
  assertEquals(episodes([...Array(20).fill('a'), 'b', ...Array(5).fill('a'), null, ...Array(14).fill('a')], 'a'), 2);
  assert(welchT([1, 2, 3, 4], [-1, -2, -3, -4])! > 3);
});
