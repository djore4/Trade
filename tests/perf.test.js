const test = require('node:test'), assert = require('node:assert/strict');
const P = require('../lib/perf.js');
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≉ ${b}`);

const mk = (rets, p0 = 100) => { let p = p0; return rets.map((r, i) => { p *= Math.exp(r); return { t: (i + 1) * 86400, c: p }; }).reduce((a, c) => a.concat(c), [{ t: 0, c: p0 }]); };
test('beta: ativo = 2× BTC ⇒ beta≈2, corr≈1', () => {
  const rb = Array.from({ length: 60 }, (_, i) => Math.sin(i) * 0.02);
  const r = P.betaSigma(mk(rb.map(x => 2 * x)), mk(rb));
  close(r.beta, 2, 1e-6); close(r.corr, 1, 1e-6);
});
test('beta: poucos dados ⇒ null', () => {
  assert.equal(P.betaSigma(mk([0.01, 0.02]), mk([0.01, 0.02])).beta, null);
});
test('liquidação via BTC', () => {
  // long com liq 30% abaixo do mark, beta 1.5 ⇒ BTC −20%
  close(P.btcMoveToLiquidate({ liq: 70, mark: 100 }, 1.5), -20);
  // short com liq 40% acima, beta 2 ⇒ BTC +20%
  close(P.btcMoveToLiquidate({ liq: 140, mark: 100 }, 2), 20);
  assert.equal(P.btcMoveToLiquidate({ liq: 70, mark: 100 }, 0.05), null);
  close(P.liqSigmas(15, 0.05), 3);
});
test('funding carry: long paga, short recebe', () => {
  const r = P.fundingCarry([{ symbol: 'A', notional: 1000, long: true }, { symbol: 'B', notional: 1000, long: false }, { symbol: 'C', notional: 5, long: true }],
    { A: { rate: 0.0001, intervalH: 8 }, B: { rate: 0.0001, intervalH: 4 } });
  close(r.per[0].usdDay, -0.3); close(r.per[1].usdDay, 0.6); close(r.total, 0.3); assert.equal(r.per.length, 2);
});
test('netCapital: levantamento reduz o capital e não cria ganho falso', () => {
  // 3000 depositados, 500 levantados (venda de ETFs): capital líquido 2500; valor atual 2800 → ganho 300 (+12%)
  const r = P.netCapital([{ ts: 1, eur: 3000 }, { ts: 2, eur: -500 }], 2800);
  close(r.deposits, 3000); close(r.withdrawals, 500); close(r.net, 2500); close(r.gain, 300); close(r.pct, 12); assert.equal(r.first, 1);
});
test('netCapital: ignora lixo e sem valor não calcula ganho', () => {
  const r = P.netCapital([{ ts: 1, eur: NaN }, { ts: 2, eur: 0 }, { ts: 3, eur: 100 }], null);
  close(r.net, 100); assert.equal(r.gain, null); assert.equal(r.pct, null); assert.equal(r.n, 1);
  assert.equal(P.netCapital([], 10).pct, null);
});

test('netCapital: movimento marcado skip fica fora do líquido e do resultado', () => {
  // 3000 depositados, levantou 800 de uma venda com perda e mandou ignorar: líquido 3000, valor 1900 → −1100
  const r = P.netCapital([{ ts: 1, eur: 3000 }, { ts: 2, eur: -800, skip: true }], 1900);
  close(r.withdrawals, 0); close(r.net, 3000); close(r.gain, -1100); close(r.skipped, -800);
  assert.equal(r.nSkip, 1); assert.equal(r.n, 1);
});

test('futPnlUsd: linear usa size em moedas', () => {
  close(P.futPnlUsd({ symbol: 'APTUSDT', size: 1000, long: true }, 2, 2.2), 200);
  close(P.futPnlUsd({ symbol: 'BTCUSDT', size: 0.03, long: false }, 60000, 59000), 30);
});
test('futPnlUsd: inverso usa size em contratos USD (sem PnL de milhões)', () => {
  // 5 000 contratos BTCUSD long, BTC 60 000 → 57 000 (−5 %): perde 250 USD, não 15 M
  close(P.futPnlUsd({ symbol: 'BTCUSD', size: 5000, long: true }, 60000, 57000), -250);
  close(P.futPnlUsd({ symbol: 'APTUSD', size: 2000, long: false }, 2, 1.9), 100);
  assert.equal(P.isInverse('BTCUSDH26'), true); assert.equal(P.isInverse('BTC-26DEC25'), false);
});
test('futPnlUsd: preço inválido ou salto absurdo devolve null', () => {
  assert.equal(P.futPnlUsd({ symbol: 'APTUSDT', size: 1, long: true }, 0, 2), null);
  assert.equal(P.futPnlUsd({ symbol: 'APTUSDT', size: 1, long: true }, 2, 2000), null);
});
