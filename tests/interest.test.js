const test = require('node:test'), assert = require('node:assert/strict');
const A = require('../supabase/functions/_shared/interest.js');
const D0 = Date.parse('2025-01-01T00:00:00Z'), N = 430, d = (i) => new Date(D0 + i * 86400000).toISOString().slice(0, 10), END = d(N - 1);
const ser = (f) => Array.from({ length: N }, (_, i) => [d(i), f(i)]);
const wob = (i) => 1 + .05 * Math.sin(i);
function base(o = {}) {
  const S = { wb: ser((i) => 1000 * wob(i)), wt: ser((i) => 500 * wob(i)), xp: ser((i) => 100 * wob(i)), xa: ser((i) => 90 * wob(i)), xi: ser((i) => 1e6 * wob(i)), cp: ser((i) => 200 * wob(i)), ci: ser((i) => 2e6 * wob(i)), yi: ser((i) => 1e5 * wob(i)), yc: ser((i) => 1e5 * wob(i)), yq: ser(() => 50), cq: ser(() => 50), btc: ser(() => 50000), stable: ser((i) => 2e11 + i * 1e8) };
  for (const k of A.FOL) S[k] = ser((i) => 1e6 + i * 100 + 20 * Math.sin(i / 9) * i / 10);
  return { ...S, ...o };
}
const grow = (rate, from) => ser((i) => 1e6 + i * 100 + Math.max(0, i - from) * rate);
const folks = (rate) => Object.fromEntries(A.FOL.map((k) => [k, grow(rate, N - 30)]));
const spike = (v) => ser((i) => v * wob(i) * (i >= N - 14 ? 4 : 1));

test('adoção: pesquisa e seguidores em alta', () => {
  const r = A.report(base({ wb: spike(1000), wt: spike(500), ...folks(5000) }), END);
  assert.equal(r.state, 'adocao'); assert.equal(r.entrants.verdict, 'entrada'); assert.match(A.comment(r), /procura e fica/);
});
test('barulho sem adoção: muita conversa, seguidores a cair', () => {
  const r = A.report(base({ wb: spike(1000), wt: spike(500), xp: spike(100), ...folks(-400) }), END);
  assert.equal(r.state, 'barulho'); assert.ok(r.entrants.people.total < 0); assert.equal(r.entrants.verdict, 'so_dinheiro');
});
test('falha de recolha no X é excluída; queda acompanhada pelo YouTube não é', () => {
  const xp = ser((i) => i === N - 5 ? 10 : 100), a = A.report(base({ xp }), END), b = A.report(base({ xp, yq: ser((i) => i === N - 5 ? 5 : 50) }), END);
  assert.deepEqual(a.excluded, [d(N - 5)]); assert.ok(Math.abs(a.metrics.xp.v - 100) < 1e-9);
  assert.deepEqual(b.excluded, []); assert.ok(b.metrics.xp.v < 100);
});
test('dados sociais com mais de 10 dias deixam de contar', () => {
  const o = {}; for (const k of A.FOL) o[k] = base()[k].slice(0, N - 15);
  const r = A.report(base(o), END);
  assert.equal(r.metrics.seg.stale, true); assert.equal(r.blocks.seguidores, null); assert.equal(r.state, 'sem_dados'); assert.equal(r.entrants.people, null);
  const f = {}; for (const k of A.FOL) f[k] = base()[k].slice(0, N - 8);
  assert.notEqual(A.report(base(f), END).state, 'sem_dados');
});
test('seguidores semanais dão o mesmo fluxo que diários (interpolação)', () => {
  const day = {}, wk = {}; for (const k of A.FOL) { day[k] = ser((i) => 1e6 + i * 700); wk[k] = day[k].filter((_, i) => (N - 1 - i) % 7 === 0); }
  assert.ok(Math.abs(A.report(base(day), END).entrants.people.total - A.report(base(wk), END).entrants.people.total) < 1e-6);
});
test('sem séries devolve null', () => assert.equal(A.report({}, END), null));
test('o comentário não chama melhoria a uma perda que abranda', () => {
  const loss = Object.fromEntries(A.FOL.map((k) => [k, ser((i) => 1e6 + i * 100 - Math.max(0, Math.min(i, N - 9) - (N - 31)) * 900)]));
  const r = A.report(base(loss), END);
  assert.ok(r.entrants.people.total < 0 && r.metrics.seg.v > r.metrics.seg.base);
  assert.match(A.comment(r), /abrandou/); assert.doesNotMatch(A.comment(r), /melhora/);
});
test('a data dos seguidores é a do último dado', () => {
  const f = {}; for (const k of A.FOL) f[k] = base()[k].slice(0, N - 2);
  assert.equal(A.report(base(f), END).metrics.seg.asof, d(N - 3));
});
