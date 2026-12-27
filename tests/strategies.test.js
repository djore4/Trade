const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../lib/strategies.js');

const H = 3600;
// intervalo de 100 a 110 durante n velas (oscila), depois as velas dadas em `tail`
function range(n, tail = []) {
  const out = [];
  for (let i = 0; i < n; i++) { const c = 105 + 4 * Math.sin(i / 3); out.push({ t: i * H, o: c, h: c + 1, l: c - 1, c, v: 1 }); }
  // garante os extremos exatos 110 e 100
  out[n - 30].h = 110; out[n - 50].l = 100;
  tail.forEach((b, k) => out.push({ t: (n + k) * H, v: 1, ...b }));
  return out;
}
const st = S.get('varrimento');
const P = S.params(st, { L: 72, smin: 0.5 });

test('varrimento: furo do máximo e recuperação na vela seguinte dá short com stop acima do furo e alvos no meio e no lado oposto', () => {
  const bars = range(120, [{ o: 108, h: 111.5, l: 107.8, c: 110.6 }, { o: 110.6, h: 110.9, l: 108.5, c: 108.8 }, ...Array.from({ length: 60 }, () => ({ o: 106, h: 106.5, l: 105.5, c: 106 }))]);
  const sig = st.signals(bars, P, require('../lib/sim.js').atrSeries(bars, 14)).filter(g => g.i === 121);
  assert.equal(sig.length, 1); const g = sig[0];
  assert.equal(g.side, 'short'); assert.ok(g.stop > 111.5);
  assert.equal(g.tps.length, 2); assert.ok(Math.abs(g.tps[0].px - 105) < 1e-9); assert.ok(g.tps[1].px > 100 && g.tps[1].px < 101);
});

test('varrimento: sem furo (meio do intervalo) não há sinal; fecho fora mais de M velas é rutura', () => {
  const quiet = range(140);
  assert.equal(st.signals(quiet, P, require('../lib/sim.js').atrSeries(quiet, 14)).filter(g => g.i >= 120).length, 0);
  const brk = range(120, [{ o: 108, h: 111.5, l: 107.8, c: 110.6 }, { o: 110.6, h: 112, l: 110.2, c: 111.5 }, { o: 111.5, h: 112.5, l: 111, c: 112 },
    { o: 112, h: 112.6, l: 111.4, c: 111.8 }, { o: 111.8, h: 111.9, l: 109, c: 109.2 }]);
  const sig = st.signals(brk, { ...P, M: 3 }, require('../lib/sim.js').atrSeries(brk, 14)).filter(g => g.i >= 120 && g.side === 'short');
  assert.equal(sig.length, 0);
});

test('runSymbol: resolve com custos, uma posição de cada vez, e acaso com a mesma geometria', () => {
  const bars = range(120, [{ o: 108, h: 111.5, l: 107.8, c: 110.6 }, { o: 110.6, h: 110.9, l: 108.5, c: 108.8 },
    { o: 108.8, h: 109, l: 104.5, c: 104.8 }, { o: 104.8, h: 105, l: 100.2, c: 100.5 }, ...Array.from({ length: 80 }, () => ({ o: 103, h: 103.5, l: 102.5, c: 103 }))]);
  const tr = S.runSymbol('TESTUSDT', bars, st, P, { from: 0, to: bars[bars.length - 1].t });
  const t = tr.find(x => x.i === 121);
  assert.ok(t); assert.equal(t.status, 'alvo'); assert.ok(t.R > 1, t.R);
  assert.ok(t.rndR == null || isFinite(t.rndR));
  const s = S.stats(tr);
  assert.equal(s.n, tr.filter(x => isFinite(x.R) && x.status !== 'em aberto').length); assert.ok(s.maxDD >= 0);
});

test('params: limites e opções inválidas voltam ao válido; isDefault', () => {
  const p = S.params(st, { L: 99999, side: 'xpto', W: '2,5' });
  assert.equal(p.L, 500); assert.equal(p.side, 'ambos'); assert.equal(p.W, 2.5);
  assert.equal(S.isDefault(st, S.params(st)), true); assert.equal(S.isDefault(st, p), false);
});

test('stats e verdict: IC, pior queda e trimestres', () => {
  const mk = (t, R, rndR) => ({ t, R, rndR, status: 'alvo' });
  const s = S.stats([mk(0, 1, 0), mk(86400 * 100, -1, 0), mk(86400 * 200, 2, 0), { t: 5, R: null, status: 'sem entrada' }]);
  assert.equal(s.n, 3); assert.equal(s.noFill, 1); assert.equal(s.maxDD, 1); assert.equal(s.totR, 2);
  const v = S.verdict(s); assert.equal(v.pass, false); assert.equal(v.gates.length, 4);
});

test('register: aceita uma estratégia nova e recusa uma inválida', () => {
  S.register({ id: 'teste', name: 'Teste', params: [], signals: () => [] });
  assert.ok(S.get('teste')); assert.throws(() => S.register({ id: 'x' }));
});
