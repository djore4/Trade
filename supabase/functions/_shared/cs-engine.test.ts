// Testes do sizing por risco do motor CryptoScan.  Correr: deno test supabase/functions/_shared/
import { assert, assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import { buildConfig, csTradePlan, isCryptoInstrument, isScannableCoin, isSuggestion, rejectReasons, encodePair, simKnobs, simPass, type Candidate } from './cs-engine.ts';

// Velas de 15m sintéticas à volta de 100, com range suficiente para TPs não serem cortados.
const k15 = (() => {
  const closes: number[] = [], highs: number[] = [], lows: number[] = [];
  for (let i = 0; i < 120; i++) { const c = 100 + 6 * Math.sin(i / 8); closes.push(c); highs.push(c + 0.5); lows.push(c - 0.5); }
  closes[closes.length - 1] = 100; highs[highs.length - 1] = 100.5; lows[lows.length - 1] = 99.5;
  return { closes, highs, lows };
})();

Deno.test('risco por trade = capital × riskPct quando o teto de alavancagem não corta', () => {
  const cfg = buildConfig({ capital: 100, leverage: 12, riskPct: 0.75 });
  const p = csTradePlan(100, 1, 1, 100, k15, 12, 'ranging', cfg)!;
  assert(!p.sizeCapped);
  assertAlmostEquals(p.riskUsd, 0.75, 1e-9);
  assertAlmostEquals(p.riskPct, 0.75, 1e-9);
  assertAlmostEquals(p.qty * p.stopDist, p.riskUsd, 1e-9);
  assert(p.notional <= 12 * 100);
});

Deno.test('o teto de alavancagem corta o tamanho e o risco fica abaixo do orçamento', () => {
  // stop muito curto → o risco pedia notional enorme; teto 2x = 200 de notional.
  const cfg = buildConfig({ capital: 100, leverage: 2, riskPct: 2 });
  const p = csTradePlan(100, 0.05, 1, 100, k15, 2, 'ranging', cfg)!;
  assert(p.sizeCapped);
  assertAlmostEquals(p.notional, 200, 1e-9);
  assert(p.riskUsd < 2);
  assertEquals(p.lev, 2);
});

Deno.test('alavancagem enviada = mínima que cobre o notional, nunca acima do teto', () => {
  const cfg = buildConfig({ capital: 100, leverage: 12, riskPct: 1 });
  const p = csTradePlan(100, 1, -1, 100, k15, 12, 'ranging', cfg)!;
  assertEquals(p.lev, Math.max(1, Math.ceil(p.notional / 100)));
  assert(p.lev <= 12);
});

Deno.test('riskPct fora do intervalo é limitado a [0,1; 2]', () => {
  assertEquals(buildConfig({ riskPct: 9 }).riskPct, 2);
  assertEquals(buildConfig({ riskPct: 0.01 }).riskPct, 0.1);
  assertEquals(buildConfig({}).riskPct, 0.75);
});

Deno.test('antes: 12x × 100 de capital arriscava ~9; agora arrisca o orçamento', () => {
  const cfg = buildConfig({ capital: 100, leverage: 12, riskPct: 0.75 });
  const p = csTradePlan(100, 0.6, 1, 100, k15, 12, 'ranging', cfg)!;
  const antigo = 12 * 100 / 100 * p.stopDist;   // notional antigo = alavancagem × capital
  assert(antigo > 5 * p.riskUsd, `antigo ${antigo} vs novo ${p.riskUsd}`);
});

Deno.test('isSuggestion: corta stop > 4% e liquidez < 20 M$', () => {
  const cfg = buildConfig({ sensitivity: 'balanced' });
  const plan = csTradePlan(100, 1, 1, 100, null, 12, 'ranging', cfg)!;
  const base: Candidate = { symbol: 'XUSDT', coin: 'X', price: 100, chg24: 0, fr: 0, turnover: 50e6, lowLiq: false,
    score: 40, confidence: 6, plan: { ...plan, rejected: false, stopPct: 2 } };
  assert(isSuggestion(base, cfg));
  assert(!isSuggestion({ ...base, plan: { ...base.plan!, stopPct: 4.01 } }, cfg));
  assert(isSuggestion({ ...base, plan: { ...base.plan!, stopPct: 4 } }, cfg));
  assert(!isSuggestion({ ...base, lowLiq: true, turnover: 5e6 }, cfg));
});

Deno.test('universo só cripto: ações, ETFs, commodities, forex e tokens lastreados ficam de fora', () => {
  assert(isCryptoInstrument('', 'BTC'));
  assert(isCryptoInstrument('innovation', 'FIGHT'));
  for (const t of ['stock', 'ETF', 'commodity', 'forex']) assert(!isCryptoInstrument(t, 'NVDA'));
  assert(!isCryptoInstrument('', 'XAUT'));
  assert(!isCryptoInstrument(undefined, 'paxg'));
});

Deno.test('nomes analisáveis: letras ou prefixo multiplicador da Bybit', () => {
  for (const c of ['BTC', '1000PEPE', '10000SATS', '1000000MOG']) assert(isScannableCoin(c));
  for (const c of ['SKYAI1', '1INCH', '2000X', 'btc']) assert(!isScannableCoin(c));
});

Deno.test('rejectReasons: lista todos os filtros chumbados e é coerente com isSuggestion', () => {
  const cfg = buildConfig({ sensitivity: 'balanced' });
  const plan = csTradePlan(100, 1, 1, 100, null, 12, 'ranging', cfg)!;
  const ok: Candidate = { symbol: 'XUSDT', coin: 'X', price: 100, chg24: 0, fr: 0, turnover: 50e6, lowLiq: false, dir: 1,
    score: 40, confidence: 6, plan: { ...plan, rejected: false, rejectedCost: false, rejectedRR: false, stopPct: 2 } };
  assertEquals(rejectReasons(ok, cfg), []);
  assert(isSuggestion(ok, cfg));
  assertEquals(rejectReasons({ ...ok, score: 10, confidence: 2 }, cfg), ['score', 'confianca']);
  assertEquals(rejectReasons({ ...ok, plan: { ...ok.plan!, stopPct: 5 }, lowLiq: true }, cfg), ['stop', 'liquidez']);
  assertEquals(rejectReasons({ ...ok, dir: 0, plan: null }, cfg), ['direcao', 'plano']);
  const bad = { ...ok, plan: { ...ok.plan!, rejected: true, rejectedRR: true } };
  assertEquals(rejectReasons(bad, cfg), ['rr']);
  assert(!isSuggestion(bad, cfg));
});

Deno.test('simulador: com os limites atuais, simPass(encodePair(c)) == isSuggestion(c)', () => {
  const cfg = buildConfig({ sensitivity: 'balanced' });
  const plan = csTradePlan(100, 1, 1, 100, null, 12, 'ranging', cfg)!;
  const ok: Candidate = { symbol: 'XUSDT', coin: 'X', price: 100, chg24: 0, fr: 0, turnover: 50e6, lowLiq: false, dir: 1,
    score: 40, confidence: 6, plan: { ...plan, rejected: false, rejectedCost: false, rejectedRR: false, stopPct: 2 } };
  const k = simKnobs(cfg);
  const cases: Candidate[] = [ok, { ...ok, score: 10 }, { ...ok, confidence: 2 }, { ...ok, lowLiq: true },
    { ...ok, plan: { ...ok.plan!, stopPct: 5 } }, { ...ok, dir: 0, plan: null },
    { ...ok, plan: { ...ok.plan!, rejected: true, rejectedCost: true } },
    { ...ok, score: cfg.scoreThreshold - 0.001 }, { ...ok, confidence: cfg.minConfidence - 0.001 },
    { ...ok, plan: { ...ok.plan!, stopPct: cfg.maxStopPct + 0.001 } }];
  for (const c of cases) assertEquals(simPass(encodePair(c, true), k), c.dir !== 0 && isSuggestion(c, cfg), JSON.stringify([c.score, c.confidence, c.plan?.stopPct, c.lowLiq]));
  assert(simPass(encodePair({ ...ok, score: 18 }, true), { ...k, score: 16 }));
  assert(!simPass(encodePair({ ...ok, lowLiq: true }, false), k));
  assert(simPass(encodePair({ ...ok, lowLiq: true }, false), { ...k, liq: false }));
});
