const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const S = require('../lib/summary.js');

// Mesmo cenário usado para validar o separador Portefólio no browser (a app mostrou 7 029,63 € / investido 8 200 €).
const input = () => ({
  fx: { eurusd: 1.08, eurgbp: 0.85 },
  t212: {
    positions: [{ ticker: 'AAPL_US_EQ', quantity: 10, currentPrice: 230, averagePrice: 200, ppl: 280 }],
    account: { currency: 'EUR', value: 2300, invested: 1850, free: 100 },
    instruments: { AAPL_US_EQ: { shortName: 'AAPL', currencyCode: 'USD', type: 'STOCK' } },
  },
  bybit: {
    wallet: { totalEquity: '5000', totalWalletBalance: '6750', totalPerpUPL: '-1750' },
    positions: [
      { symbol: 'APTUSDT', side: 'Buy', size: '2000', markPrice: '6', liqPrice: '4.8', unrealisedPnl: '-2000', positionIM: '2800', positionValue: '12000' },
      { symbol: 'BTCUSDT', side: 'Buy', size: '0.05', markPrice: '95000', liqPrice: '70000', unrealisedPnl: '250', positionIM: '1500', positionValue: '4750' },
    ],
  },
  ppr: [],
  realized: [],
  p24: { 't:AAPL_US_EQ': 240, 'f:APTUSDT': 6.5, 'f:BTCUSDT': 100000 },
});
const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('total e investido iguais aos da app', () => {
  const s = S.build(input());
  near(s.value, 7029.63);
  near(s.cost, 8200);
  near(s.pnl, -1170.37);
  near(s.breakeven, (8200 / 7029.63 - 1) * 100);
});

test('alocação por ativo: futuros por cripto + USDT livre', () => {
  const s = S.build(input()), by = Object.fromEntries(s.alloc.map(a => [a.label, a]));
  assert.deepEqual(Object.keys(by).sort(), ['AAPL', 'APT (fut.)', 'BTC (fut.)', 'Cash', 'USDT livre']);
  near(by['BTC (fut.)'].value, 1750 / 1.08);
  near(by['APT (fut.)'].value, 800 / 1.08);
  near(by['USDT livre'].value, 2450 / 1.08);
  near(s.alloc.reduce((a, x) => a + x.w, 0), 100);
  assert.equal(s.alloc[0].label, 'AAPL');   // ordenado por valor
});

test('variação 24h por posição e total', () => {
  const s = S.build(input()), by = Object.fromEntries(s.alloc.map(a => [a.label, a]));
  near(by.AAPL.d24, 2300 * (1 - 240 / 230));
  near(by['APT (fut.)'].d24, 2000 * (6 - 6.5) / 1.08);
  near(by['BTC (fut.)'].d24, 0.05 * (95000 - 100000) / 1.08);
  assert.equal(by['USDT livre'].d24, 0);
  const tot = 2300 * (1 - 240 / 230) + (2000 * -0.5 + 0.05 * -5000) / 1.08;
  near(s.d24.amt, tot);
  assert.equal(s.d24.partial, false);
});

test('sem preço de há 24 h numa posição: total parcial, sem inventar', () => {
  const i = input(); delete i.p24['t:AAPL_US_EQ'];
  const s = S.build(i);
  assert.equal(s.alloc.find(a => a.label === 'AAPL').d24, null);
  assert.equal(s.d24.partial, true);
});

test('PPR entra na base da % das 24h do total (variação 0), mas o grupo PPR fica sem variação', () => {
  const i = input(); i.ppr = [{ id: 'x', name: 'Save & Grow', buys: [{ units: 100, amt: 5000 }], price: { v: 50 } }];
  const a = S.build(input()), b = S.build(i);
  near(b.d24.amt, a.d24.amt);
  near(b.d24.pct, a.d24.amt / (a.value + 5000 - a.d24.amt) * 100);
  assert.equal(b.d24.partial, false);
  assert.equal(b.alloc.find(x => x.label === 'Save & Grow').d24, null);
});

test('evolução: série por período igual à reconstrução da app', () => {
  const now = 1_800_000_000, R = S.RANGES['24h'], t0 = Math.floor((now - R.win) / R.step) * R.step;
  const flat = p => [{ t: t0 - 900, o: p, c: p }];
  const cands = {
    's:AAPL_US_EQ': [{ t: t0 - 900, o: 200, c: 200 }, { t: now - 600, o: 230, c: 230 }],
    'f:APTUSDT': [{ t: t0 - 900, o: 6.5, c: 6.5 }, { t: now - 600, o: 6, c: 6 }], 'f:BTCUSDT': flat(95000), 'fx:usd': flat(1.08),
  };
  const h = S.history(input(), cands, '24h', now), s = S.build(input());
  assert.equal(h.v.length, Math.ceil((now - t0) / R.step) + 1);
  near(h.v[h.v.length - 1], s.value);                       // último ponto = valor atual
  // início: AAPL a 200 em vez de 230; APT a 6,5 (PnL +1000 USD face a agora); BTC igual
  near(h.v[0], s.value - 2300 * (1 - 200 / 230) + 2000 * 0.5 / 1.08);
  assert.equal(h.missing, 0);
  assert.equal(S.history(input(), {}, '24h', now), null);   // sem velas nenhumas: sem gráfico
});

test('perda realizada soma ao investido', () => {
  const i = input(); i.realized = [{ pnl: -300, ccy: 'EUR' }];
  near(S.build(i).cost, 8500);
});

test('sem câmbio: Bybit fora do total e assinalado', () => {
  const i = input(); i.fx = {};
  const s = S.build(i);
  assert.equal(s.fxMissing, true);
  assert.ok(!s.alloc.some(a => /fut\.|USDT/.test(a.label)));
});

test('cópia do servidor (supabase/functions/_shared/summary.js) igual a lib/summary.js', () => {
  assert.equal(fs.readFileSync(path.join(__dirname, '../supabase/functions/_shared/summary.js'), 'utf8'),
    fs.readFileSync(path.join(__dirname, '../lib/summary.js'), 'utf8'));
});

test('cada lib/*.js expõe um global diferente no browser (um nome repetido substitui o outro em silêncio)', () => {
  const dir = path.join(__dirname, '../lib'), names = fs.readdirSync(dir).filter(f => f.endsWith('.js'))
    .map(f => (fs.readFileSync(path.join(dir, f), 'utf8').match(/root\.(\w+)\s*=\s*factory\(\)/) || [])[1]).filter(Boolean);
  assert.equal(new Set(names).size, names.length, names.join(', '));
});
