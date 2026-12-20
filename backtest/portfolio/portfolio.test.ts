import { assert, assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import { directionalWeights, runPortfolio, scores, targetWeights, type PortConfig } from './core.ts';
import type { Series1h } from '../../supabase/functions/_shared/features/registry.ts';

const H = 3_600_000, T0 = Date.UTC(2024, 0, 1);
// Série sintética: oscilação ±amp por hora (dá volatilidade) e tendência `drift` por hora.
function mk(symbol: string, amp: number, drift: number, hours: number, funding = 0): Series1h {
  const k60 = []; let base = 100;
  for (let h = 0; h < hours; h++) {
    const o = base * (1 + (h % 2 ? amp : -amp)); base *= 1 + drift; const c = base * (1 + (h % 2 ? -amp : amp));
    k60.push({ t: T0 + h * H, o, h: Math.max(o, c) * (1 + amp / 2), l: Math.min(o, c) * (1 - amp / 2), c, v: 1000 });
  }
  const f = []; for (let h = 8; h < hours; h += 8) f.push({ t: T0 + h * H, r: funding });
  return { symbol, k60, funding: f, oi: [] };
}
const cfg = (o: Partial<PortConfig>): PortConfig => ({ id: 't', signal: 'lowvol', stepH: 24, rebalEvery: 1, weighting: 'equal', q: 0.25, ...o });

Deno.test('scores: baixa volatilidade e reversão ordenam no sentido certo', () => {
  const s = scores([{ atr: 1, ret24: 5 }, { atr: 3, ret24: -5 }, { atr: 2, ret24: 0 }], 'lowvol');
  assert(s[0] > s[2] && s[2] > s[1]);
  const r = scores([{ atr: 1, ret24: 5 }, { atr: 3, ret24: -5 }, { atr: 2, ret24: 0 }], 'reversal');
  assert(r[1] > r[2] && r[2] > r[0]);
});

Deno.test('targetWeights: bruto 1, pernas opostas; ivol dá mais nocional às menos voláteis', () => {
  const syms = ['A', 'B', 'C', 'D'], sc = [0.9, 0.6, 0.3, 0.1], sig = [1, 1, 2, 4];
  const eq = targetWeights(syms, sc, sig, cfg({ q: 0.25 }), new Map());
  assertAlmostEquals([...eq.values()].reduce((s, w) => s + Math.abs(w), 0), 1, 1e-9);
  assertEquals(eq.get('A'), 0.5); assertEquals(eq.get('D'), -0.5);
  const iv = targetWeights(syms, sc, sig, cfg({ q: 0.25, weighting: 'ivol' }), new Map());
  assert(iv.get('A')! > -iv.get('D')!, 'long de baixa vol com mais nocional');
  assertAlmostEquals(iv.get('A')! * 1, -iv.get('D')! * 4, 1e-9);   // mesmo risco nas duas pernas
});

Deno.test('histerese: uma posição mantém-se dentro do buffer', () => {
  const syms = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], sig = syms.map(() => 1);
  const sc = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2];   // A e B no topo (q=0,25 → 2)
  const held = new Map([['C', 0.25]]);
  const w = targetWeights(syms, sc, sig, cfg({ q: 0.25, buffer: 0.5 }), held);
  assert(w.has('C') && w.get('C')! > 0);
  const w2 = targetWeights(syms, sc, sig, cfg({ q: 0.25 }), held);
  assert(!w2.has('C'));
});

Deno.test('carteira ganha quando as menos voláteis sobem e as mais voláteis descem', () => {
  const hours = 24 * 40, S: Series1h[] = [];
  for (let k = 0; k < 6; k++) S.push(mk(`L${k}`, 0.002 + k * 0.0002, +0.0002, hours));
  for (let k = 0; k < 6; k++) S.push(mk(`H${k}`, 0.02 + k * 0.002, -0.0002, hours));
  const ms = runPortfolio(S, null, T0 + 10 * 24 * H, T0 + (hours - 2) * H, cfg({ signal: 'lowvol', q: 0.25 }));
  const tot = ms.reduce((s, m) => s + m.gross, 0);
  assert(tot > 0.02, `ganho ${tot}`);
  assert(ms.slice(1).every((m) => m.nLong === 3 && m.nShort === 3));
  // rebalanceamento diário sem mudança de ordem: só a deriva custa rotação depois do primeiro dia
  assert(ms.slice(1).every((m) => m.turnover < 0.05));
});

Deno.test('sem look-ahead: mudar o futuro não muda o passado', () => {
  const hours = 24 * 30, S: Series1h[] = [];
  for (let k = 0; k < 12; k++) S.push(mk(`C${k}`, 0.003 * (k + 1), (k % 3 - 1) * 0.0001, hours));
  const cut = T0 + 20 * 24 * H;
  const a = runPortfolio(S, null, T0 + 10 * 24 * H, T0 + (hours - 2) * H, cfg({ signal: 'combo' }));
  const S2 = S.map((s) => ({ ...s, k60: s.k60.map((b) => b.t >= cut ? { ...b, o: b.o * 3, c: b.c * 0.2, h: b.h * 3, l: b.l * 0.2 } : b) }));
  const b = runPortfolio(S2, null, T0 + 10 * 24 * H, T0 + (hours - 2) * H, cfg({ signal: 'combo' }));
  const before = (ms: typeof a) => ms.filter((m) => m.t < cut).map((m) => [m.gross, m.turnover]);
  assertEquals(before(a), before(b));
});

Deno.test('funding: long paga funding positivo; carteira neutra em nocional não paga se todos pagam igual', () => {
  const hours = 24 * 30, S: Series1h[] = [];
  for (let k = 0; k < 6; k++) S.push(mk(`L${k}`, 0.002 + k * 0.0002, 0, hours, 0.001));   // as menos voláteis (long) pagam
  for (let k = 0; k < 6; k++) S.push(mk(`H${k}`, 0.02 + k * 0.002, 0, hours, 0));
  const ms = runPortfolio(S, null, T0 + 10 * 24 * H, T0 + (hours - 2) * H, cfg({ signal: 'lowvol' }));
  assert(ms.slice(1).every((m) => m.fund > 0));
  const all = S.map((s) => ({ ...s, funding: s.funding.map((f) => ({ ...f, r: 0.001 })) }));
  const ms2 = runPortfolio(all, null, T0 + 10 * 24 * H, T0 + (hours - 2) * H, cfg({ signal: 'lowvol' }));
  assert(ms2.slice(1).every((m) => Math.abs(m.fund) < 1e-4));
});

Deno.test('directionalWeights: bruto 1 com todas as direções; ivol dá o mesmo risco a cada moeda; 0 fica em dinheiro', () => {
  const w = directionalWeights(['A', 'B', 'C'], [1, -1, 1], [1, 2, 4], 'ivol');
  assertAlmostEquals([...w.values()].reduce((s, x) => s + Math.abs(x), 0), 1, 1e-9);
  assertAlmostEquals(w.get('A')! * 1, -w.get('B')! * 2, 1e-9);
  const c = directionalWeights(['A', 'B'], [1, 0], [1, 1], 'equal');
  assertEquals(c.get('A'), 0.5); assert(!c.has('B'));
});

Deno.test('tendência: long na que sobe, short na que desce; só-long fica em dinheiro quando tudo desce', () => {
  const hours = 24 * 60, S: Series1h[] = [];
  for (let k = 0; k < 3; k++) S.push(mk(`U${k}`, 0.003, +0.0004, hours));
  for (let k = 0; k < 3; k++) S.push(mk(`D${k}`, 0.003, -0.0004, hours));
  const ms = runPortfolio(S, null, T0 + 30 * 24 * H, T0 + (hours - 2) * H, cfg({ signal: 'tsmom', rebalEvery: 7, weighting: 'ivol', minN: 2 }));
  assert(ms.reduce((s, m) => s + m.gross, 0) > 0.05);
  assert(ms.slice(1).every((m) => m.nLong === 3 && m.nShort === 3));
  const down = S.filter((s) => s.symbol.startsWith('D'));
  const lo = runPortfolio(down, null, T0 + 30 * 24 * H, T0 + (hours - 2) * H, cfg({ signal: 'tsmom-long', rebalEvery: 7, minN: 2 }));
  assert(lo.every((m) => m.nLong === 0 && m.nShort === 0 && m.gross === 0));
  const btc = runPortfolio(S, null, T0 + 30 * 24 * H, T0 + (hours - 2) * H, cfg({ signal: 'hold', symbols: ['D0'], minN: 1 }));
  assert(btc.slice(1).every((m) => m.nLong === 1 && m.nShort === 0) && btc.reduce((s, m) => s + m.gross, 0) < 0);
});
