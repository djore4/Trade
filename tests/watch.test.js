const test = require('node:test'), assert = require('node:assert/strict');
const W = require('../lib/watch.js');
const D = 86400, close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≉ ${b}`);
const daily = (closes, t0 = 1700000000) => closes.map((c, i) => ({ t: t0 + i * D, o: c, h: c * 1.01, l: c * 0.99, c, v: 100 }));

test('changes: 1D/7D/30D em velas diárias', () => {
  const c = daily(Array.from({ length: 40 }, (_, i) => 100 + i));   // último = 139
  const r = W.changes(c);
  close(r.last, 139); close(r.d1, (139 / 138 - 1) * 100); close(r.d7, (139 / 132 - 1) * 100); close(r.d30, (139 / 109 - 1) * 100);
});
test('changes: fim de semana nas ações (segunda compara com sexta)', () => {
  // sex (t0), seg (t0+3d)
  const c = [{ t: 0, c: 100 }, { t: 3 * D, c: 110 }];
  close(W.changes(c).d1, 10);
});
test('changes: histórico curto devolve null', () => {
  const r = W.changes(daily([1, 2, 3]));
  assert.equal(r.d7, null); assert.equal(r.d30, null); close(r.d1, 50);
});
test('changes: janela móvel com âncora = agora (velas de 4h)', () => {
  const H4 = 4 * 3600, c = Array.from({ length: 50 }, (_, i) => ({ t: i * H4, c: 100 + i }));
  const now = 49 * H4 + 3600;                     // a meio da última vela
  // 24h antes = 43*H4 + 3600 → última vela começada até lá: índice 43
  close(W.changes(c, now).d1, (149 / 143 - 1) * 100);
});
test('spark: reduz a no máximo N pontos e termina no último', () => {
  const c = daily(Array.from({ length: 200 }, (_, i) => i + 1));
  const s = W.spark(c, 300, null, 20);
  assert.equal(s.length, 20); assert.equal(s[s.length - 1], 200);
});
test('atr e volatilidade', () => {
  const c = daily(Array(40).fill(100));
  close(W.atr(c), 2, 1e-9);                      // h-l = 2 em todas as velas
  assert.equal(W.volAnn(c.map(x => x.c)), 0);
});
test('levels: encontra suporte e resistência à volta do preço', () => {
  const zig = []; for (let k = 0; k < 6; k++) [100, 104, 108, 112, 108, 104].forEach(x => zig.push(x));
  zig.push(106);
  const c = zig.map((x, i) => ({ t: i * D, o: x, h: x, l: x, c: x, v: 1 }));
  const lv = W.levels(c, { k: 2 });
  assert.ok(lv.sup.length && lv.res.length);
  close(lv.sup[0].p, 100); close(lv.res[0].p, 112); assert.ok(lv.res[0].n >= 3);
});
test('analyze: subida constante = viés altista; descida = baixista', () => {
  const up = W.analyze(daily(Array.from({ length: 260 }, (_, i) => 100 * Math.pow(1.004, i) * (1 + 0.01 * Math.sin(i)))), { perYear: 252 });
  assert.equal(up.bias, 'altista'); assert.ok(up.points.some(p => p.k === 'trend' && p.s === 1));
  const dn = W.analyze(daily(Array.from({ length: 260 }, (_, i) => 500 * Math.pow(0.996, i) * (1 + 0.01 * Math.sin(i)))), { perYear: 252 });
  assert.equal(dn.bias, 'baixista');
});
test('analyze: sem histórico suficiente devolve null', () => {
  assert.equal(W.analyze(daily([1, 2, 3])), null);
});
