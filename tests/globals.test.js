// Cada lib/*.js expõe um global próprio no browser (root.X = factory()). Dois ficheiros com o mesmo nome apagam-se um ao
// outro sem erro ao carregar: foi o que aconteceu com AMS (marcos vs estratégias) e a app deixou de arrancar.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');

test('os globais das bibliotecas do browser são únicos', () => {
  const dir = path.join(__dirname, '..', 'lib'), owner = {};
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.js'))) {
    const names = [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/\broot\.(\w+)\s*=[^=]/g)].map(m => m[1]);
    assert.ok(names.length, `${f} não expõe nenhum global`);
    for (const n of names) { assert.ok(!owner[n], `${n} definido em ${owner[n]} e em ${f}`); owner[n] = f; }
  }
});
