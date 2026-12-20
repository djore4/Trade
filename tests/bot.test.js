const test = require('node:test'), assert = require('node:assert/strict');
const B = require('../lib/bot.js');
const NOW = Date.parse('2026-12-19T16:12:00Z');
const base = () => ({
  now: '2026-12-19T16:10:00Z', engine_version: 'v', sample_start: '2026-12-19T14:00:00Z',
  state: { enabled: true, killswitch: true, dry_run: true, sensitivity: 'balanced' },
  runs: [{ ran_at: '2026-12-19T16:05:00Z', scanned: 71, core_scanned: 20, fetch_errors: 19, core_fetch_errors: 2, candidates: 0 }],
  last24: { runs: 1, scanned: 71, fetch_errors: 19, core_fetch_errors: 2, candidates: 0, core_candidates: 0, logged: 0, error_rate: 19 / 71 },
  universe: [{ list_name: 'core', coin: 'BTC', origin: 'rule', med_turnover_30d: 2e9 }, { list_name: 'core', coin: 'TRX', origin: 'manual', med_turnover_30d: 7e6 }],
  sample: { all: { n: 0, hours: 0, settled: 0, open: 0, avg_r: null, win: null } },
  signals: [], history: [{ version: 'pré-versão', source: 'browser', n: 90, settled: 90, avg_r: -0.056, first: '2026-08-17T21:00:00Z', last: '2026-08-29T07:00:00Z' }],
  analyses: [
    { at: '2026-12-21T13:40Z', due_at: '2026-12-21T13:40Z', kind: 'checkpoint', title: 'Revisão 48h', status: 'agendada', decision: '0 sinais → stop 5%' },
    { at: '2026-12-19T10:00Z', kind: 'analise', title: 'Agosto <x>', status: 'feita', result: '−0,056 R' },
  ],
});

test('nextRun: minutos 5/20/35/50 UTC', () => {
  assert.equal(new Date(B.nextRun(NOW)).toISOString(), '2026-12-19T16:20:00.000Z');
  assert.equal(new Date(B.nextRun(Date.parse('2026-12-19T16:50:30Z'))).toISOString(), '2026-12-19T17:05:00.000Z');
});
test('headline: observação, falhas e amostra vazia', () => {
  const t = B.headline(base(), NOW).map(x => x.t).join(' | ');
  assert.match(t, /Modo observação/); assert.match(t, /27% dos pares/); assert.match(t, /sem sinais/);
});
test('headline: cron parado e leitura com ≥30 fechados', () => {
  const d = base(); d.runs[0].ran_at = '2026-12-19T15:00:00Z';
  d.sample.all = { n: 120, settled: 100, avg_r: -0.3 };
  const h = B.headline(d, NOW);
  assert.ok(h.some(x => /cron pode estar parado/.test(x.t)));
  assert.ok(h.some(x => x.c === 'neg' && /perde/.test(x.t)));   // −0,3 ± 0,2 → abaixo de zero
  d.sample.all = { n: 40, settled: 36, avg_r: 0.1 };
  assert.ok(B.headline(d, NOW).some(x => /não se distingue de zero/.test(x.t)));
});
test('render: escapa texto, mostra revisão agendada e lista', () => {
  const h = B.render(base(), NOW);
  assert.ok(h.includes('Agosto &lt;x&gt;') && !h.includes('<x>'));
  assert.match(h, /Revisão 48h/); assert.match(h, /daqui a 45 h/);
  assert.match(h, /bchip man/); assert.match(h, /−0,06 R/);
  assert.equal(B.render(null), '<div class="card"><div class="empty">Sem dados.</div></div>');
});
test('se: 1/√n', () => { assert.equal(B.se(100), 0.1); assert.equal(B.se(0), null); });

test('render: motivos de rejeição ordenados por único motivo e pares perto de passar', () => {
  const d = base();
  d.last24.rejects_runs = 2;
  d.last24.rejects = { first: { score: 100, stop: 4 }, any: { score: 120, confianca: 90, stop: 30 }, only: { stop: 6, score: 2 }, core_first: { score: 30 } };
  d.runs[0].near = [{ s: 'SOLUSDT', core: true, score: 24.1, conf: 3.6, stop: 4.6, rr: 2.1, why: ['stop'] }];
  const h = B.render(d, NOW);
  assert.match(h, /Porque não há sinais · 2 corridas/);
  assert.ok(h.indexOf('Stop &gt; máximo') < h.indexOf('Score baixo'));   // stop tem mais "único motivo"
  assert.match(h, /SOLUSDT/); assert.match(h, /4,6%/);
  delete d.last24.rejects; assert.doesNotMatch(B.render(d, NOW), /Porque não há sinais/);
});

test('nível 1: três perguntas em linguagem simples', () => {
  const a = B.answers(base(), NOW);
  assert.equal(a.length, 3);
  assert.equal(a[0].c, 'amber'); assert.match(a[0].a, /falhas/);        // 27% de erros
  assert.match(a[1].a, /Ainda não/); assert.match(a[2].a, /são precisos pelo menos 30/);
  const d = base(); d.last24.error_rate = 0; d.sample.all = { n: 50, hours: 20, settled: 100, avg_r: 0.3 }; d.sample.core = { n: 30 };
  const b = B.answers(d, NOW);
  assert.equal(b[0].c, 'pos'); assert.match(b[1].a, /30 nas 20 moedas/); assert.equal(b[2].c, 'pos');
});
test('nível 2: funil da lista core a partir do 1.º motivo', () => {
  const f = B.funnel({ core_scanned: 20, core_fetch_errors: 0, rejects: { core_first: { direcao: 12, score: 7, confianca: 1 } } });
  assert.equal(f.total, 20);
  assert.deepEqual(f.rows.map(r => r.left), [8, 1, 1, 0, 0]);
  assert.equal(f.signals, 0);
  assert.equal(B.funnel({}), null);
});
test('render: resumo e funil no topo, detalhe recolhido', () => {
  const d = base(); d.runs[0].rejects = { core_first: { direcao: 12, score: 8 } };
  const h = B.render(d, NOW);
  assert.ok(h.indexOf('Em resumo') < h.indexOf('Onde as moedas param'));
  assert.ok(h.indexOf('Próxima decisão') < h.indexOf('<details'));
  assert.match(h, /12 param aqui/);
  assert.equal((h.match(/<details class="bdet">/g) || []).length, 4);
});

test('simulador: passes() replica a regra do bot e simulate() deduplica por moeda/lado/hora', () => {
  const k = { score: 22, conf: 3.5, stop: 4, liq: true };
  const ok = ['AUSDT', 1, 1, 25, 4, 2, 1];
  assert.ok(B.passes(ok, k));
  assert.ok(!B.passes(['AUSDT', 1, 0, 25, 4, 2, 1], k));        // sem direção
  assert.ok(!B.passes(['AUSDT', 1, 1, 21.99, 4, 2, 1], k));     // score
  assert.ok(!B.passes(['AUSDT', 1, 1, 25, 3.4, 2, 1], k));      // confiança
  assert.ok(!B.passes(['AUSDT', 1, 1, 25, 4, 4.01, 1], k));     // stop
  assert.ok(!B.passes(['AUSDT', 1, 1, 25, 4, 2, 0], k));        // sem plano
  assert.ok(!B.passes(['AUSDT', 1, 1, 25, 4, 2, 1 | 4], k));    // R:R
  assert.ok(!B.passes(['BUSDT', 0, 1, 25, 4, 2, 1 | 8], k));    // liquidez
  assert.ok(B.passes(['BUSDT', 0, 1, 25, 4, 2, 1 | 8], { ...k, liq: false }));
  const sim = { runs: [
    { t: '2026-12-19T18:20:00Z', k, p: [ok, ['CUSDT', 1, -1, 18, 4, 2, 1], ['DUSDT', 0, 0, 5, 1, null, 0]] },
    { t: '2026-12-19T18:05:00Z', k, p: [ok, ['CUSDT', 1, -1, 18, 4, 2, 1]] },
    { t: '2026-12-19T17:50:00Z', k, p: [ok] },
  ] };
  const cur = B.simulate(sim, k, 'core');
  assert.equal(cur.signals, 2);           // A às 18h (2 corridas → 1) + A às 17h
  assert.equal(cur.current, 2);
  assert.equal(cur.coins, 1);
  const loose = B.simulate(sim, { ...k, score: 16 }, 'core');
  assert.equal(loose.signals, 3);         // + C às 18h
  assert.equal(loose.list[0].s, 'AUSDT');
  assert.equal(B.simulate(sim, k, 'all').noDir, 1);
  assert.deepEqual(B.simDefaults(sim), k);
  assert.ok(B.simResult(sim, { ...k, score: 16 }, 'core').includes('Com os limites atuais'));
  assert.ok(B.simResult({ runs: [] }, k, 'core').includes('Ainda não há'));
  assert.ok(!B.render({ state: {}, runs: [], last24: {}, sample: {} }, Date.now(), { foot: false }).includes('informação preliminar'));
});

test('simulador: funil por etapa diz onde trava (confiança ≈ score/10)', () => {
  const k = { score: 22, conf: 3.5, stop: 4, liq: true };
  const sim = { runs: [{ t: '2026-12-19T18:20:00Z', k, p: [
    ['AUSDT', 1, 1, 15, 1.5, 1, 1], ['BUSDT', 1, -1, 14, 1.4, 1, 1], ['CUSDT', 1, 0, 4, 1, null, 0]] }] };
  let r = B.simulate(sim, k, 'core');
  assert.equal(r.readings, 3);
  assert.deepEqual(r.stages.map(x => x.n), [2, 0, 0, 0, 0, 0]);
  assert.equal(r.block, 'score');
  r = B.simulate(sim, { ...k, score: 10 }, 'core');
  assert.deepEqual(r.stages.map(x => x.n), [2, 2, 2, 0, 0, 0]);
  assert.equal(r.block, 'conf');
  assert.ok(B.simResult(sim, { ...k, score: 10 }, 'core').includes('trava aqui'));
  assert.ok(B.simResult(sim, { ...k, score: 10 }, 'core').includes('score ÷ 10'));
  r = B.simulate(sim, { ...k, score: 10, conf: 1 }, 'core');
  assert.equal(r.stages[5].n, r.signals);
  assert.equal(r.signals, 2);
});

const hyps = () => [
  { id: 'f2c', ord: 0, name: 'Motor f2c', family: 'referencia', thesis: 'voto', status: 'rejeitada', gate: 0, result: 'Sem edge.', metrics: { avg_r: -0.081 } },
  { id: 'trend', ord: 1, name: 'Tendência 4 h / 1 dia', family: 'tendencia', thesis: 'segue <tendência>', status: 'rascunho', gate: 0, discovery: '2023–2025', holdout: 'jun–nov 2026' },
  { id: 'cascade', ord: 2, name: 'Cascade Fade', family: 'reversao', thesis: 'recupera', status: 'rascunho', gate: 0, next_step: 'Testar em 2023–2025' },
];
test('modo investigação: perguntas sobre edge, investigação e recolha', () => {
  const d = base(); d.hypotheses = hyps(); d.last24.error_rate = 0;
  const a = B.researchAnswers(d, NOW);
  assert.equal(a.length, 3);
  assert.equal(a[0].c, 'neg'); assert.match(a[0].a, /perde −0,08 R/); assert.match(a[0].a, /congelado/);
  assert.match(a[1].a, /2 hipóteses registadas, nenhuma testada ainda\. A próxima: Tendência/);
  assert.match(a[2].a, /não abre ordens/);
  d.hypotheses[1].status = 'em teste'; d.hypotheses[2].status = 'candidata'; d.hypotheses[2].gate = 2;
  const b = B.researchAnswers(d, NOW);
  assert.equal(b[0].c, 'amber'); assert.match(b[0].a, /Cascade Fade/);
  assert.match(b[1].a, /A testar: Tendência/);
});
test('modo investigação: render põe investigação no topo e o f2c recolhido', () => {
  const d = base(); d.hypotheses = hyps(); d.runs[0].rejects = { core_first: { direcao: 12, score: 8 } };
  const h = B.render(d, NOW);
  assert.ok(h.indexOf('Já temos uma estratégia com edge?') < h.indexOf('Investigação'));
  assert.ok(h.indexOf('Investigação') < h.indexOf('Motor f2c · referência congelada'));
  assert.ok(h.indexOf('<details') < h.indexOf('Onde as moedas param'));   // funil do f2c fica dentro do detalhe
  assert.match(h, /segue &lt;tendência&gt;/);
  assert.ok(h.indexOf('Tendência 4 h') < h.indexOf('Motor f2c</b>'));       // ativas antes das rejeitadas
  assert.match(h, /2 à porta/);                                              // duas hipóteses ativas no passo 0
  assert.equal((h.match(/<details class="bdet">/g) || []).length, 4);
  assert.doesNotMatch(h, /Encontrou oportunidades/);
});

test('universo de ativos: faixas, novos contratos e escape', () => {
  const h = B.universeCard({
    snapshot_at: '2026-12-20T21:04:00Z', snapshots: 1, non_crypto: 344, states: { ativo: 493, observacao: 5 },
    bands: [{ ord: 1, label: '1–20', n: 20, min_turnover: 33.5e6, med_turnover: 83e6, med_spread_bps: 2.14, med_depth05: 458e3 },
      { ord: 5, label: '201+', n: 298, min_turnover: 13e3, med_turnover: 180e3, med_spread_bps: 12.56, med_depth05: null }],
    new_listings: [{ symbol: '<b>XUSDT', launch_at: '2026-12-09T12:20:41Z', state: 'observacao' }],
  });
  assert.match(h, /493 contratos cripto a negociar, 5 em observação/);
  assert.match(h, /83,0 M\$/); assert.match(h, /180 k\$/); assert.match(h, /12,6 pb/);
  assert.match(h, /&lt;b&gt;X/); assert.doesNotMatch(h, /<b>X/);
  assert.match(h, /1 fotografia até agora/);
});
