const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../lib/sim.js');

const bar = (t, o, h, l, c) => ({ t, o, h, l, c });
const flat = (n, px = 100, t0 = 0) => Array.from({ length: n }, (_, i) => bar(t0 + i * 60, px, px + 0.1, px - 0.1, px));

test('rsi: 100 numa subida contínua, nulo antes de 14 velas', () => {
  const r = S.rsi(Array.from({ length: 20 }, (_, i) => 100 + i));
  assert.equal(r[13], null); assert.equal(r[14], 100);
});

test('checkPlan: stop do lado errado, alvos e limite acima do preço', () => {
  const ok = { side: 'long', type: 'mercado', entry: 100, stop: 99, tps: [{ px: 103, frac: 1 }] };
  assert.equal(S.checkPlan(ok, 100), null);
  assert.match(S.checkPlan({ ...ok, stop: 101 }, 100), /abaixo/);
  assert.match(S.checkPlan({ ...ok, tps: [{ px: 98, frac: 1 }] }, 100), /acima/);
  assert.match(S.checkPlan({ ...ok, tps: [{ px: 103, frac: 0.5 }] }, 100), /100%/);
  assert.match(S.checkPlan({ ...ok, type: 'limite', entry: 101 }, 100), /mercado/);
  assert.equal(S.checkPlan({ side: 'short', type: 'limite', entry: 102, stop: 103, tps: [{ px: 98, frac: 1 }] }, 100), null);
});

test('resolve: alvo a mercado com custos', () => {
  const b = flat(5); b[3] = bar(180, 100, 103.2, 99.9, 103);
  const r = S.resolve(b, { side: 'long', type: 'mercado', entry: 100, stop: 99, tps: [{ px: 103, frac: 1 }] });
  assert.equal(r.status, 'alvo'); assert.equal(r.fill, 100);
  assert.ok(r.R > 2.4 && r.R < 2.7, r.R);   // 3R brutos; o risco inclui os custos de entrada e de stop
});

test('resolve: stop conta primeiro quando a vela toca os dois', () => {
  const b = flat(5); b[2] = bar(120, 100, 104, 98, 100);
  const r = S.resolve(b, { side: 'long', type: 'mercado', entry: 100, stop: 99, tps: [{ px: 103, frac: 1 }] });
  assert.equal(r.status, 'stop'); assert.equal(r.ambig, true); assert.ok(Math.abs(r.R + 1) < 1e-9, r.R);
});

test('resolve: limite precisa de ser atravessada; stop antes da execução cancela', () => {
  const p = { side: 'long', type: 'limite', entry: 99.5, stop: 99, tps: [{ px: 101, frac: 1 }] };
  const b = flat(10); b[2] = bar(120, 100, 100, 99.5, 99.8);      // toca exatamente o limite: não executa
  assert.equal(S.resolve(b, p, { fillBars: 10 }).status, 'sem entrada');
  b[3] = bar(180, 99.8, 99.9, 99.4, 99.6); b[6] = bar(360, 99.6, 101.5, 99.6, 101.2);
  const r = S.resolve(b, p, { fillBars: 10 });
  assert.equal(r.fill, 99.5); assert.equal(r.status, 'alvo');
  const c = flat(10); c[2] = bar(120, 100, 100, 98.5, 99);         // atravessa o limite e o stop na mesma vela: executa e sai no stop
  assert.equal(S.resolve(c, p, { fillBars: 10 }).status, 'stop');
});

test('resolve: parciais com stop para a entrada', () => {
  const b = flat(10); b[2] = bar(120, 100, 102.1, 100, 102); b[5] = bar(300, 101, 101, 99.9, 100);
  const r = S.resolve(b, { side: 'long', type: 'mercado', entry: 100, stop: 99, be: true, tps: [{ px: 102, frac: 0.5 }, { px: 105, frac: 0.5 }] });
  assert.equal(r.status, 'alvo parcial'); assert.equal(r.legs.length, 2); assert.equal(r.legs[1].kind, 'stop à entrada');
  assert.ok(r.R > 0.7 && r.R < 0.8, r.R);
});

test('resolve: short e velas que acabam ficam em aberto', () => {
  const b = flat(4);
  const r = S.resolve(b, { side: 'short', type: 'mercado', entry: 100, stop: 101, tps: [{ px: 97, frac: 1 }] });
  assert.equal(r.status, 'em aberto');
});

test('margin: perda na margem e liquidação antes do stop', () => {
  const m = S.margin({ side: 'long', type: 'mercado', stop: 98, tps: [{ px: 106, frac: 1 }] }, 100, 15);
  assert.ok(Math.abs(m.stopPct - 2) < 1e-9); assert.ok(m.lossMargin < -32 && m.lossMargin > -33); assert.equal(m.rr, 3);
  assert.equal(S.margin({ side: 'long', type: 'mercado', stop: 93, tps: [{ px: 110, frac: 1 }] }, 100, 15).liqBeforeStop, true);
});

test('summary: média, sem entrada e etiquetas', () => {
  const s = S.summary([{ outcome: { status: 'alvo', R: 2 }, tags: ['div'] }, { outcome: { status: 'stop', R: -1 }, tags: ['div', 'vol'] },
    { outcome: { status: 'sem entrada', R: null } }]);
  assert.equal(s.n, 3); assert.equal(s.closed, 2); assert.equal(s.noFill, 1); assert.equal(s.meanR, 0.5); assert.equal(s.byTag.div.n, 2);
});

test('resolve closeAtEnd: o que sobra no horizonte fecha por tempo; limite por executar fica sem entrada', () => {
  const b = flat(4);
  const r = S.resolve(b, { side: 'short', type: 'mercado', entry: 100, stop: 101, tps: [{ px: 97, frac: 1 }] }, { closeAtEnd: true });
  assert.equal(r.status, 'tempo'); assert.ok(r.R < 0);
  const l = S.resolve(b, { side: 'long', type: 'limite', entry: 95, stop: 94, tps: [{ px: 99, frac: 1 }] }, { fillBars: 48, closeAtEnd: true });
  assert.equal(l.status, 'sem entrada');
});

test('atr: Wilder 14 em velas de amplitude constante', () => {
  const b = Array.from({ length: 30 }, (_, i) => ({ h: 101, l: 99, c: 100 }));
  assert.ok(Math.abs(S.atr(b) - 2) < 1e-9); assert.equal(S.atr(b.slice(0, 10)), null);
});

test('scoreScen: cenário realizado, Brier e acerto do mais provável', () => {
  const thr = { up: 110, dn: 90 };
  const a = S.scoreScen({ alta: 60, lateral: 30, baixa: 10 }, thr, 111);
  assert.equal(a.real, 'alta'); assert.equal(a.top, 'alta'); assert.equal(a.topHit, true);
  assert.ok(Math.abs(a.brier - (0.16 + 0.09 + 0.01)) < 1e-9);
  assert.ok(Math.abs(a.brierBase - ((0.29 - 1) ** 2 + 0.41 ** 2 + 0.3 ** 2)) < 1e-9);
  assert.equal(S.scoreScen({ alta: 60, lateral: 30, baixa: 10 }, thr, 100).real, 'lateral');
  assert.equal(S.scoreScen({ alta: 60, lateral: 30, baixa: 10 }, thr, 90).real, 'baixa');
  assert.equal(S.scoreScen(null, thr, 100), null);
});

test('aiSummary: skill contra as frequências e trades', () => {
  const o = (brier, brierBase, topHit, trade) => ({ outcome: { brier, brierBase, topHit, trade } });
  const s = S.aiSummary([o(0.4, 0.6, true, { status: 'alvo', R: 2, gross: 2.2 }), o(0.8, 0.6, false, { status: 'stop', R: -1, gross: -0.9 }),
    o(0.5, 0.7, true, { status: 'sem trade' }), o(0.5, 0.7, false, { status: 'sem entrada', R: null }), { outcome: null }]);
  assert.equal(s.n, 4); assert.ok(Math.abs(s.skill - (1 - 0.55 / 0.65)) < 1e-9);
  assert.equal(s.topHit, 0.5); assert.equal(s.trades, 3); assert.equal(s.noTrade, 1); assert.equal(s.noFill, 1);
  assert.equal(s.closed, 2); assert.equal(s.meanR, 0.5); assert.equal(s.win, 0.5);
});
