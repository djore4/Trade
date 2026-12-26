const test = require('node:test');
const assert = require('node:assert');
const AMX = require('../lib/sim.js');

const rows = [
  { side: 'long', stop: 0.1, R: -1 }, { side: 'long', stop: 0.2, R: -1 }, { side: 'short', stop: 0.15, R: -1 },
  { side: 'long', stop: 0.8, R: 3 }, { side: 'short', stop: 0.9, R: 2 }, { side: 'long', stop: 0.7, R: -1 }, { side: 'long', stop: null, R: 1 },
];
const dims = [
  { key: 'side', name: 'Lado', of: x => x.side },
  { key: 'stop', name: 'Stop', of: x => x.stop == null ? null : x.stop < 0.5 ? 'curto' : 'largo', order: ['curto', 'largo'] },
];

test('breakdown agrupa, conta e guarda o que ficou sem dados', () => {
  const bd = AMX.breakdown(rows, dims, x => x.R);
  assert.equal(bd.all.n, 7);
  const st = bd.dims[1];
  assert.deepEqual(st.groups.map(g => g.label), ['curto', 'largo']);
  assert.equal(st.groups[0].n, 3); assert.equal(st.groups[0].mean, -1); assert.equal(st.groups[0].win, 0);
  assert.equal(st.groups[1].sum, 4);
  assert.equal(st.missing, 1);
});

test('findings põe à frente o grupo que mais se afasta do resto', () => {
  const bd = AMX.breakdown(rows, dims, x => x.R);
  const f = AMX.findings(bd, x => x.R, 3);
  assert.ok(f.length >= 1);
  assert.equal(f[0].dim, 'Stop');
  assert.ok(f.some(x => x.label === 'curto' && x.t < 0));
  // uma por dimensão
  const keys = f.map(x => x.dim);
  assert.equal(new Set(keys).size, keys.length);
});

test('breakdown ignora valores inválidos', () => {
  const bd = AMX.breakdown([{ side: 'long', R: NaN }, { side: 'long', R: 1 }], dims.slice(0, 1), x => x.R);
  assert.equal(bd.all.n, 1);
});
