const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const C = require('../lib/spot.js');
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≉ ${b}`);
const ex = (t, side, q, p, o = {}) => ({ symbol: 'SOLUSDT', side, execQty: String(q), execPrice: String(p), execValue: String(q * p), execFee: '0', feeCurrency: side === 'Buy' ? 'SOL' : 'USDT', execTime: String(t), execType: 'Trade', ...o });

test('separa moedas de dólares e poeiras; margem de futuros não conta', () => {
  const h = C.spotHoldings({ coin: [
    { coin: 'USDT', equity: '900', walletBalance: '1000', usdValue: '900' },
    { coin: 'SOL', equity: '2', walletBalance: '2', usdValue: '300' },
    { coin: 'BTC', equity: '0.009', walletBalance: '0.01', usdValue: '900' },
    { coin: 'MNT', equity: '0.1', walletBalance: '0.1', usdValue: '0.1' }] });
  assert.deepEqual(h.map(x => x.coin), ['BTC', 'SOL']);
  near(h[0].usd, 1000); near(h[1].px, 150);
  assert.deepEqual(C.spotHoldings(null), []);
});
test('custo médio com comissão em moeda e venda parcial', () => {
  const r = C.spotCost([ex(1, 'Buy', 1, 100), ex(2, 'Buy', 1, 200, { execFee: '0.001' }), ex(3, 'Sell', 0.5, 300)], 'SOL', 1.499);
  assert.equal(r.complete, true); assert.equal(r.known, 1);
  near(r.cost, 300 * (1.499 / 1.999), 1e-6);
});
test('só conta o ciclo atual: compras antes de zerar ficam de fora', () => {
  const r = C.spotCost([ex(1, 'Buy', 5, 10), ex(2, 'Sell', 5, 20), ex(3, 'Buy', 2, 50)], 'SOL', 2);
  near(r.cost, 100); assert.equal(r.known, 1);
});
test('parte sem compra conhecida entra ao valor atual (resultado 0)', () => {
  const r = C.spotCost([ex(3, 'Buy', 1, 100)], 'SOL', 4);
  assert.equal(r.complete, false); near(r.known, 0.25);
  const v = C.valued({ coin: 'SOL', qty: 4, px: 80, usd: 320 }, r);
  near(v.costUsd, 100 + 240); near(v.avg, 100);
  const s = C.valued({ coin: 'SOL', qty: 4, px: 80, usd: 320 }, null);
  near(s.costUsd, 320); assert.equal(s.avg, 0);
});
test('compra em EUR: quantidade certa, custo desconhecido', () => {
  const r = C.spotCost([ex(1, 'Buy', 2, 100, { symbol: 'SOLEUR' })], 'SOL', 2);
  assert.equal(r.complete, true); assert.equal(r.known, 0);
});
test('outra moeda com o mesmo prefixo não se mistura', () => {
  assert.equal(C.spotCost([ex(1, 'Buy', 2, 1, { symbol: 'SOLVUSDT' })], 'SOL', 2).known, 0);
});
test('cópia do servidor igual', () => {
  const r = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.equal(r('lib/spot.js'), r('supabase/functions/_shared/spot.js'));
});
