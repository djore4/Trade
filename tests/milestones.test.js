const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../lib/milestones.js');
const X = (o) => ({ value: 0, cost: 0, day: null, dayFut: 0, date: '2026-12-09', at: '2026-12-09T14:00:00Z', ...o });

test('valor: celebra só o nível mais alto novo e regista os outros', () => {
  const r = S.evaluate(S.empty(), X({ value: 12000, cost: 11000 }));
  assert.deepEqual(r.fire.map(f => f.id), ['v:10000', 'p:1000']);
  assert.ok(r.state.got['v:5000']);
  assert.equal(S.evaluate(r.state, X({ value: 12500, cost: 11000 })).fire.length, 0);   // não repete
});
test('valor com prejuízo (chegou lá com depósitos) continua a contar, sem marco de lucro', () => {
  const r = S.evaluate(S.empty(), X({ value: 10050, cost: 10254 }));
  assert.deepEqual(r.fire.map(f => f.kind), ['value']);
});
test('breakeven: só depois de ter estado ≤ −3%, uma vez por recuperação', () => {
  let s = S.evaluate(S.empty(), X({ value: 9889, cost: 10254 })).state;        // −3,56% → armado
  assert.ok(S.armed(s));
  let r = S.evaluate(s, X({ value: 10260, cost: 10254, date: '2026-12-10', at: '2026-12-10T14:00:00Z' }));
  assert.deepEqual(r.fire.map(f => f.kind), ['value', 'breakeven']);
  r = S.evaluate(r.state, X({ value: 10300, cost: 10254, date: '2026-12-11', at: '2026-12-11T14:00:00Z' }));
  assert.equal(r.fire.filter(f => f.kind === 'breakeven').length, 0);
  // pequena descida (−1%) não volta a armar
  assert.equal(S.armed(S.evaluate(r.state, X({ value: 10150, cost: 10254, at: '2026-12-12T14:00:00Z' })).state), false);
  // nova queda ≤ −3% volta a armar, e a recuperação seguinte volta a celebrar
  const s2 = S.evaluate(r.state, X({ value: 9800, cost: 10254, at: '2026-12-13T14:00:00Z' })).state;
  assert.ok(S.armed(s2));
  assert.ok(S.evaluate(s2, X({ value: 10300, cost: 10254, date: '2026-12-14', at: '2026-12-14T14:00:00Z' })).fire.some(f => f.kind === 'breakeven'));
});
test('dia forte: ≥ 500 uma vez por dia; recorde só se o melhor anterior já era ≥ 500', () => {
  let r = S.evaluate(S.empty(), X({ value: 9000, cost: 9500, day: 520, dayFut: 400 }));
  const d = r.fire.find(f => f.kind === 'day');
  assert.ok(d && !d.record); assert.ok(Math.abs(d.futShare - 400 / 520) < 1e-9);
  assert.equal(S.evaluate(r.state, X({ value: 9000, cost: 9500, day: 700 })).fire.filter(f => f.kind === 'day').length, 0);   // mesmo dia
  r = S.evaluate(S.evaluate(r.state, X({ value: 9000, cost: 9500, day: 700 })).state, X({ value: 9000, cost: 9500, day: 800, date: '2026-12-10' }));
  assert.ok(r.fire.find(f => f.kind === 'day').record);
  assert.equal(S.evaluate(S.empty(), X({ value: 9000, cost: 9500, day: 499 })).fire.filter(f => f.kind === 'day').length, 0);
});
test('merge: união dos marcos, melhor dia máximo, breakeven pelo instante mais recente', () => {
  const a = { got: { 'v:5000': '2026-01-01' }, best: 600, beArm: '2026-03-01', beFire: null, log: [{ id: 'v:5000', at: '2026-01-01' }] };
  const b = { got: { 'v:5000': '2025-12-01', 'v:10000': '2026-02-01' }, best: 400, beArm: '2026-01-01', beFire: '2026-03-05', log: [{ id: 'v:10000', at: '2026-02-01' }] };
  const m = S.merge(a, b);
  assert.equal(m.got['v:5000'], '2025-12-01'); assert.ok(m.got['v:10000']);
  assert.equal(m.best, 600); assert.equal(S.armed(m), false); assert.equal(m.log[0].id, 'v:10000');
});
