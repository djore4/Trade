const test = require('node:test'), assert = require('node:assert/strict');
const K = require('../lib/markets.js');
const T = s => Date.parse(s);

test('exchangeOf: sufixos da T212', () => {
  assert.equal(K.exchangeOf('AAPL_US_EQ'), 'us');
  assert.equal(K.exchangeOf('VUAAl_EQ'), 'lse');
  assert.equal(K.exchangeOf('SAPd_EQ'), 'xetra');
  assert.equal(K.exchangeOf('ASMLa_EQ'), 'euronext');
  assert.equal(K.exchangeOf('MCp_EQ'), 'euronext');
  assert.equal(K.exchangeOf('ENIm_EQ'), 'milan');
  assert.equal(K.exchangeOf('XYZ_EQ'), null);
});
test('EUA: horas certas com DST (inverno e verão)', () => {
  const w = K.sessions('us', 2026, 12, 9);   // EST, UTC-5
  assert.equal(w.open, T('2026-12-09T14:30:00Z')); assert.equal(w.close, T('2026-12-09T21:00:00Z'));
  const s = K.sessions('us', 2026, 7, 8);    // EDT, UTC-4
  assert.equal(s.open, T('2026-07-08T13:30:00Z'));
});
test('EUA: semana em que só os EUA já mudaram a hora (março)', () => {
  // 2026-03-09: EUA em EDT, Europa ainda em horário de inverno
  assert.equal(K.sessions('us', 2026, 3, 9).open, T('2026-03-09T13:30:00Z'));
  assert.equal(K.sessions('xetra', 2026, 3, 9).open, T('2026-03-09T08:00:00Z'));
});
test('status: pré-abertura, aberta, after-hours, fechada', () => {
  assert.equal(K.status('us', T('2026-12-09T12:00:00Z')).phase, 'pre');
  const o = K.status('us', T('2026-12-09T15:00:00Z'));
  assert.equal(o.phase, 'open'); assert.equal(o.at, T('2026-12-09T21:00:00Z'));
  const p = K.status('us', T('2026-12-09T22:00:00Z'));
  assert.equal(p.phase, 'post'); assert.equal(p.next, T('2026-12-10T14:30:00Z'));
  const c = K.status('us', T('2026-12-10T02:00:00Z'));
  assert.equal(c.phase, 'closed'); assert.equal(c.next, T('2026-12-10T14:30:00Z'));
});
test('status: fim de semana e feriado', () => {
  const w = K.status('xetra', T('2026-12-12T12:00:00Z'));   // sábado
  assert.equal(w.why, 'weekend'); assert.equal(w.next, T('2026-12-14T08:00:00Z'));
  const h = K.status('us', T('2026-12-25T16:00:00Z'));
  assert.equal(h.why, 'holiday'); assert.equal(h.next, T('2026-12-28T14:30:00Z'));
});
test('sessão curta: véspera de Natal nos EUA fecha às 13:00', () => {
  const s = K.status('us', T('2026-12-24T17:00:00Z'));
  assert.equal(s.phase, 'open'); assert.ok(s.short); assert.equal(s.at, T('2026-12-24T18:00:00Z'));
});
test('timeline: EUA visto de Lisboa num dia de semana', () => {
  const a = T('2026-12-09T00:00:00Z'), b = a + 86400000, seg = K.timeline('us', a, b);
  const reg = seg.find(s => s.k === 'reg');
  assert.ok(Math.abs(reg.a - 14.5 / 24) < 1e-9 && Math.abs(reg.b - 21 / 24) < 1e-9);
  assert.ok(seg.some(s => s.k === 'post' && s.a < 0.01));   // after-hours da véspera até à 01:00
});
test('cópia do servidor (supabase/functions/_shared/markets.js) igual a lib/markets.js', () => {
  const fs = require('node:fs'), path = require('node:path');
  assert.equal(fs.readFileSync(path.join(__dirname, '../supabase/functions/_shared/markets.js'), 'utf8'),
    fs.readFileSync(path.join(__dirname, '../lib/markets.js'), 'utf8'));
});
