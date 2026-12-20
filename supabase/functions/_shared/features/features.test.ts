// deno test -A supabase/functions/_shared/features/
import { assert, assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import { addCross, ALL_IDS, FEATURES, H1, snapshot, type Series1h, type Snapshot } from './registry.ts';
import { adx, atr, rsi, spearman, type Bar } from './math.ts';

function rnd(seed: number) { let x = seed >>> 0; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const T0 = Date.UTC(2024, 0, 1);
function synth(symbol: string, n: number, seed: number, drift = 0): Series1h {
  const R = rnd(seed), k60: Bar[] = []; let c = 100;
  for (let k = 0; k < n; k++) {
    const o = c; c = o * Math.exp(drift + (R() - 0.5) * 0.02);
    const v = 1000 * (0.5 + R());
    k60.push({ t: T0 + k * H1, o, h: Math.max(o, c) * (1 + R() * 0.004), l: Math.min(o, c) * (1 - R() * 0.004), c, v, tb: v * R() });
  }
  const funding = Array.from({ length: Math.floor(n / 8) }, (_, k) => ({ t: T0 + k * 8 * H1, r: (R() - 0.4) * 2e-4 }));
  const oi = Array.from({ length: n * 4 }, (_, k) => ({ t: T0 + k * 900_000, v: 1e6 * (1 + 0.1 * Math.sin(k / 50) + R() * 0.01) }));
  return { symbol, k60, funding, oi };
}
const tAt = (k: number) => T0 + (k + 1) * H1;   // instante do fecho da vela k

Deno.test('features: o valor não depende do histórico anterior à janela (ao vivo = recálculo integral)', () => {
  const s = synth('ETHUSDT', 2000, 1), btc = synth('BTCUSDT', 2000, 2).k60, t = tAt(1999);
  const full = snapshot(s, t, btc);
  const cutAt = s.k60[2000 - 760].t;   // 760 velas chegam para a maior janela (739) + margem
  const short: Series1h = { ...s, k60: s.k60.filter((b) => b.t >= cutAt), funding: s.funding.filter((f) => f.t >= t - 31 * 24 * H1), oi: s.oi.filter((o) => o.t >= t - 26 * H1) };
  const part = snapshot(short, t, btc.filter((b) => b.t >= cutAt));
  for (const f of FEATURES) assertEquals(part.values[f.id], full.values[f.id], f.id);
});

Deno.test('features: dados posteriores ao instante de decisão não mudam nada (sem olhar para o futuro)', () => {
  const s = synth('ETHUSDT', 1500, 3), btc = synth('BTCUSDT', 1500, 4).k60, t = tAt(1200);
  const a = snapshot(s, t, btc);
  const m = structuredClone(s);
  for (const b of m.k60) if (b.t + H1 > t) { b.c *= 3; b.h *= 3; b.l *= 0.1; b.v *= 50; }
  for (const f of m.funding) if (f.t > t) f.r = 0.01;
  for (const o of m.oi) if (o.t + 5 * 60_000 > t) o.v *= 10;
  const btc2 = btc.map((b) => b.t + H1 > t ? { ...b, c: b.c * 2 } : b);
  assertEquals(snapshot(m, t, btc2).values, a.values);
});

Deno.test('features: falta de dados é explícita (nunca zero)', () => {
  const s = synth('ETHUSDT', 300, 5);
  const v = snapshot(s, tAt(50), null).values;
  assertEquals(v.ret_7d, 'insuficiente');
  assertEquals(v.bbw_pct_30d, 'insuficiente');
  assertEquals(v.rs_btc_24h, 'em_falta');
  assertEquals(snapshot({ ...s, symbol: 'BTCUSDT' }, tAt(200), null).values.rs_btc_24h, 'nao_aplicavel');
  // buraco: a vela da hora anterior não existe
  const gap = { ...s, k60: s.k60.filter((_, k) => k !== 199) };
  assertEquals(snapshot(gap, tAt(199), null).values.ret_1h, 'desatualizado');
  // sem volume agressor (dados Bybit)
  const noTb = { ...s, k60: s.k60.map(({ tb: _tb, ...b }) => b) };
  assertEquals(snapshot(noTb, tAt(200), null).values.taker_imb_4h, 'em_falta');
  assertEquals(snapshot({ ...s, oi: [] }, tAt(200), null).values.oi_chg_4h, 'em_falta');
});

Deno.test('features: valores de referência simples', () => {
  // subida em linha reta: RSI 100, eficiência 1, ATR = amplitude constante
  const b: Bar[] = Array.from({ length: 200 }, (_, k) => ({ t: T0 + k * H1, o: 100 + k, h: 101.5 + k, l: 99.5 + k, c: 101 + k, v: 1 }));
  assertEquals(rsi(b, 199, 14, 100), 100);
  assertAlmostEquals(atr(b, 199, 14)!, 2, 1e-12);
  assert(adx(b, 199, 14, 100)! > 90);
  const s: Series1h = { symbol: 'X', k60: b, funding: [], oi: [] };
  const v = snapshot(s, tAt(199), null).values;
  assertAlmostEquals(v.er_24h as number, 1, 1e-12);
  assertAlmostEquals(v.ret_4h as number, Math.log(300 / 296) * 100, 1e-9);
  assertEquals(v.funding_bps, 'em_falta');
  assertAlmostEquals(spearman([1, 2, 3, 4], [10, 20, 30, 45])!, 1, 1e-12);
  assertAlmostEquals(spearman([1, 2, 3, 4], [4, 3, 2, 1])!, -1, 1e-12);
});

Deno.test('features: transversais (rank, breadth, dispersão) e mínimo de universo', () => {
  const t = tAt(899), btc = synth('BTCUSDT', 900, 9).k60;
  const snaps: Snapshot[] = Array.from({ length: 10 }, (_, k) => snapshot(synth(`C${k}USDT`, 900, 10 + k, (k - 5) * 2e-4), t, btc));
  addCross(snaps);
  const r = snaps.map((s) => s.values.xs_rank_7d as number);
  assertEquals(Math.min(...r), 0); assertEquals(Math.max(...r), 1);
  const best = snaps.reduce((a, b) => (a.values.mom_7d_vn as number) > (b.values.mom_7d_vn as number) ? a : b);
  assertEquals(best.values.xs_rank_7d, 1);
  assert((snaps[0].values.breadth_24h as number) >= 0 && (snaps[0].values.breadth_24h as number) <= 1);
  const few = snaps.slice(0, 5); addCross(few);
  assertEquals(few[0].values.xs_rank_7d, 'insuficiente');
  for (const id of ALL_IDS) assert(id in snaps[0].values, id);
});
