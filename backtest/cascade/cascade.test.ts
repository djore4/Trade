import { assert, assertEquals } from 'jsr:@std/assert@1';
import { FEE_SCENARIOS } from '../lab/stats.ts';
import { M3, toCols, type OiCols } from '../range/data.ts';
import { build15, CP, detectEvents, M15, planOrder, runVariant, VARIANTS } from './core.ts';

const T0 = Date.UTC(2023, 0, 2);
const EV = 40;                           // índice da vela de 15 min da cascata
// Preço plano a 100 (amplitude 0,2), cascata de 100 → 92 na vela EV, depois recupera para 94 (ou continua a cair).
// A ordem só está viva a partir da 2.ª vela de 3 min depois do fecho: é aí que o preço mergulha abaixo do limite.
function series(recover = true) {
  const raw: number[][] = [];
  for (let j = 0; j < 400; j++) {
    const t = T0 + j * M3, i15 = Math.floor(j / 5);
    let o = 100, c = 100, v = 10, lo: number | null = null;
    if (i15 === EV) { const k = j % 5; o = 100 - 1.6 * k; c = o - 1.6; v = 100; }
    else if (i15 > EV) {
      const k = j - (EV + 1) * 5;
      if (recover) { o = k <= 1 ? 92 : Math.min(94, 92 + 0.1 * k); c = k <= 1 ? 92 : Math.min(94, o + 0.1); if (k <= 1) lo = 91.5; }
      else { o = 92 - 0.1 * k; c = o - 0.1; }
    }
    raw.push([t, o, Math.max(o, c) + 0.1, lo ?? Math.min(o, c) - 0.1, c, v]);
  }
  return toCols(raw);
}
function oiSeries(drop: number): OiCols {
  const t: number[] = [], oi: number[] = [];
  const close = T0 + (EV + 1) * M15;
  for (let x = T0; x < T0 + 400 * M3; x += 300_000) { t.push(x); oi.push(x > close - 3_600_000 && x <= close ? 1000 * (1 + drop) : 1000); }
  return { t: Float64Array.from(t), oi: Float64Array.from(oi), n: t.length };
}
const main = VARIANTS.find((v) => v.id === 'cf-main')!;

Deno.test('cascata: deteta evento com amplitude, volume e OI a cair; sem queda de OI não há evento', () => {
  const b = build15(series());
  const ev = detectEvents(b, oiSeries(-0.02), main, 0, Infinity);
  assertEquals(ev.length, 1);
  assertEquals(ev[0].i, EV);
  assertEquals(ev[0].dir, 1);
  assert(ev[0].oiChg! < -1.9);
  assertEquals(detectEvents(b, oiSeries(0), main, 0, Infinity).length, 0);
  assertEquals(detectEvents(b, oiSeries(0), VARIANTS.find((v) => v.id === 'cf-nooi')!, 0, Infinity).length, 1);
});

Deno.test('cascata: limite abaixo do fecho enche como maker, alvo a 1,5 R', () => {
  const k3 = series(), b = build15(k3);
  const tr = runVariant(main, 'X', k3, b, oiSeries(-0.02), [], FEE_SCENARIOS.base, 0, Infinity);
  assertEquals(tr.length, 1);
  const t = tr[0], e = detectEvents(b, oiSeries(-0.02), main, 0, Infinity)[0];
  const L = e.c - 0.25 * e.atr;
  assert(t.maker);
  assert(Math.abs(t.entry - L) < 1e-9, `entrada ${t.entry} vs limite ${L}`);
  // ordem só viva a partir de 3 min depois do fecho
  assertEquals(t.entryT, e.tClose + CP.latencyBars * M3);   // a vela logo a seguir ao fecho também mergulha, mas a ordem ainda não está viva
  assertEquals(t.reason, 'tp');
  assert(Math.abs(t.grossR - 1.5) < 1e-9);
  // custo: maker nas duas pontas
  assert(Math.abs(t.costR - 0.04 / t.stopPct) < 1e-9);
});

Deno.test('cascata: sem recuperação sai no stop (taker) e o stop fica para lá do mínimo da vela', () => {
  const k3 = series(false), b = build15(k3);
  const tr = runVariant(main, 'X', k3, b, oiSeries(-0.02), [], FEE_SCENARIOS.base, 0, Infinity);
  assertEquals(tr.length, 1);
  assertEquals(tr[0].reason, 'stop');
  const e = detectEvents(b, oiSeries(-0.02), main, 0, Infinity)[0];
  assert(tr[0].stop0 < e.l);
  assert(tr[0].grossR <= -1 + 1e-9);
});

Deno.test('cascata: stop fora de 0,3%–4% não dá ordem', () => {
  const e = { i: 0, tClose: 0, dir: 1 as const, o: 100, h: 100, l: 70, c: 81, atr: 2, oiChg: -2 };
  assertEquals(planOrder(e, 80.5, 1.5), null);
  const p = planOrder({ ...e, l: 99, c: 99.5, atr: 0.4 }, 99.4, 1.5)!;
  assert(p.stop < 99 && p.tp > 99.4);
});
