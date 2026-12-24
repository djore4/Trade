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
test('laboratório: resumo no topo, estratégias numa linha cada, o resto fechado', () => {
  const d = base(); d.hypotheses = hyps(); d.runs[0].rejects = { core_first: { direcao: 12, score: 8 } };
  const h = B.render(d, NOW);
  assert.ok(h.indexOf('<h2>Laboratório') < h.indexOf('Estratégias testadas'));
  assert.ok(h.indexOf('Estratégias testadas') < h.indexOf('<details class="bdet">'));
  assert.ok(h.indexOf('<details class="bdet">') < h.indexOf('Onde as moedas param'));   // funil do f2c fica dentro do detalhe
  assert.match(h, /segue &lt;tendência&gt;/);
  const inv = h.slice(h.indexOf('<h2>Investigação'));
  assert.ok(inv.indexOf('Tendência 4 h') < inv.indexOf('Motor f2c</b>'));   // ativas antes das rejeitadas
  assert.match(h, /2 à porta/);                                              // duas hipóteses ativas no passo 0
  assert.equal((h.match(/<details class="bdet">/g) || []).length, 3);
  assert.doesNotMatch(h, /Encontrou oportunidades/);
});

test('laboratório: candidatas só da descoberta não dizem que passaram fora da amostra', () => {
  const d = base(); d.hypotheses = hyps(); d.hypotheses[1].status = 'candidata'; d.hypotheses[1].gate = 1;
  const a = B.researchAnswers(d, NOW)[0];
  assert.equal(a.c, 'amber'); assert.match(a.a, /há uma candidata: Tendência 4 h \/ 1 dia passou no histórico desde 2020/); assert.doesNotMatch(a.a, /fora da amostra/);
});

test('laboratório: chips do mercado de hoje e linha de backtest de tendência', () => {
  const today = [{ id: 'btc_ma200', label: 'x', value: '−18,0%', state: 'abaixo', note: 'n' }, { id: 'fng', label: 'x', value: '13', state: 'medo extremo', note: '' },
    { id: 'dxy', label: 'x', value: '−1,00%', state: 'a descer', note: '' }, { id: 'vix', label: 'x', value: '—', state: null, note: '' }];
  const c = B.marketChips(today);
  assert.match(c, /2 de 3 variáveis em modo defensivo/);
  assert.match(c, /bmc neg"[^>]*><b>BTC vs média 200 d<\/b> abaixo <i>−18,0%/); assert.match(c, /bmc pos/); assert.match(c, /sem dados/);
  const tr = { at: '2026-12-21T10:00:00Z', title: 'Backtest: tendência', result: 'Não. Nada passa.', metrics: { trend: { title: 'Tendência 3–7 dias', period: '2020-07 → 2026-05', main: 'tsm-w', best: 'tsm-w',
    configs: { 'tsm-w': { base: { ann_gross: 0.1, ann_cost: 0.01, ann_fund: 0.02, ann_net: 0.07, sharpe: 0.4, sharpe_lo: -0.3, sharpe_hi: 1.1, turnover_yr: 9, be_cost: 1.2 }, conservador: { ann_net: 0.05 } } },
    series: { 'tsm-w': { gates: [{ text: 'G1', value: 'v', pass: false }], verdict: 'rejeitada', curve: [['20-07-01', 1], ['26-05-31', 1.2]] } },
    regime: [{ id: 'fng', state: 'medo extremo', ep: 9, btc_w: 1.2, btc_t: 2.4, alt_w: 0.4, alt_t: 0.5, main_sh: 0.3 }], today } } };
  const s = B.strategiesCard([tr], hyps());
  assert.match(s, /Tendência 3–7 dias/); assert.match(s, /melhor Sharpe<\/span> <b class="num">\+0,40/); assert.match(s, /bst neg">Rejeitada/);
  assert.match(s, /O mercado em cada regime/); assert.match(s, /class="num pos">\+1,20%/);
  assert.match(B.labCard({ ...base(), hypotheses: hyps(), analyses: [tr] }, NOW), /Mercado hoje/);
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

const portA = () => ({
  at: '2026-12-21T09:00Z', kind: 'analise', status: 'feita', title: 'Backtest', result: 'Não. Os custos levam tudo. Segunda frase.', decision: 'Rejeitar <tudo>.',
  metrics: { portfolio: {
    period: 'jan/2023 → mai/2026', main: 'combo-d-ivol', best: 'lowvol-d-ivol', prereg: 'docs/p.md', report: 'docs/r.md',
    configs: {
      'combo-d-ivol': { base: { ann_net: -0.2957, ann_gross: 0.154, ann_cost: 0.4191, ann_fund: 0.0305, sharpe: -1.41, sharpe_lo: -2.52, sharpe_hi: -0.39, be_cost: 0.05, turnover_yr: 493 }, conservador: { ann_net: -0.6162 } },
      'lowvol-d-ivol': { base: { ann_net: 0.0124, ann_gross: 0.2417, ann_cost: 0.1723, ann_fund: 0.057, sharpe: 0.06, sharpe_lo: -0.95, sharpe_hi: 1.16, be_cost: 0.182, turnover_yr: 203 }, conservador: { ann_net: -0.1193 } },
      'combo-d-eq': { base: { ann_net: -0.47, ann_gross: 0.02, ann_cost: 0.42, ann_fund: 0.08, sharpe: -1.5, sharpe_lo: -2.46, sharpe_hi: -0.44, be_cost: -0.023, turnover_yr: 491 } },
    },
    series: {
      'combo-d-ivol': { curve: [['23-01-01', 1], ['24-01-01', 0.8], ['26-05-31', 0.467]], gates: [{ id: 'G1', text: 'Sharpe > 0', value: '−1,41', pass: false }, { id: 'G4', text: '|β| ≤ 0,3', value: '+0,14', pass: true }] },
      'lowvol-d-ivol': { curve: [['23-01-01', 1], ['24-01-01', 1.2], ['26-05-31', 0.991]] },
    },
  } },
});
const scanA = () => ({
  at: '2026-12-20T21:25Z', kind: 'analise', status: 'feita', title: 'Scan',
  metrics: { scan: { tested: 27, period: 'jan/2023 → mai/2026', features: [
    { id: 'atr_pct', label: 'Baixa volatilidade', core: -4.9, dyn: -5.0, stable: 1, recent: -1.6 },
    { id: 'rsi_14', label: 'RSI <14>', core: -1.2, dyn: -3.3, stable: 0.86, recent: -2.8 },
    { id: 'mom_7d_vn', label: 'Momentum', core: 0.2, dyn: -2.2, stable: 0.79, recent: 1.8 },
    { id: 'adx_14', label: 'ADX', core: -0.1, dyn: 0.3, stable: 0.5, recent: -2.3, note: 'nota' },
  ] } },
});

test('scan: leitura de cada variável (estável, a enfraquecer, virou, sem informação)', () => {
  const F = scanA().metrics.scan.features.map(B.featureRead).map(x => x[0]);
  assert.deepEqual(F, ['a enfraquecer', 'estável', 'virou de sinal', 'sem informação']);
  const h = B.scanCard(scanA());
  assert.match(h, /RSI &lt;14&gt;/); assert.match(h, /−5,0/); assert.match(h, /86%/); assert.match(h, /title="nota"/);
});

test('backtest de carteira: curva, gates, configurações e escape', () => {
  const h = B.portfolioCard(portA());
  assert.match(h, /<svg/); assert.equal((h.match(/<polyline/g) || []).length, 2);
  assert.match(h, /❌ Sharpe &gt; 0/); assert.match(h, /✅ \|β\| ≤ 0,3/);
  assert.match(h, /−29,6%/); assert.match(h, /0,18%/); assert.match(h, /nenhum/);   // equilíbrio negativo → nenhum
  assert.match(h, /Combinado, diário <span class="mut">· principal/);
  assert.match(h, /Rejeitar &lt;tudo&gt;/);
  assert.match(h, /Não\. Os custos levam tudo\.<\/div><div class="bs mut"[^>]*>Segunda frase\./);
});

test('laboratório: backtests em linhas; caminho, hipóteses e scan no detalhe', () => {
  const d = base(); d.hypotheses = [...hyps(),
    { id: 'lowvol-xs', ord: 6, name: 'Baixa volatilidade', family: 'volatilidade', thesis: 't', status: 'rejeitada', gate: 0 }];
  d.analyses = [scanA(), portA()];
  const a = B.researchAnswers(d, NOW);
  assert.match(a[0].a, /2 estratégias testadas com custos reais, nenhuma passou\. A última \(carteira long\/short entre moedas\) ganha antes de custos e perde depois/);
  const h = B.render(d, NOW);
  const at = s => h.indexOf(s);
  assert.ok(at('Já temos uma estratégia com edge?') < at('Estratégias testadas'));
  assert.ok(at('Estratégias testadas') < at('Como funciona a investigação'));
  assert.ok(at('Caminho da investigação') < at('<h2>Investigação'));
  assert.ok(at('<h2>Investigação') < at('Onde há informação'));
  assert.ok(at('<details class="bxs">') > 0 && at('<details class="bxs">') < at('Como funciona a investigação'));
  assert.match(B.pipelineCard(scanA(), portA(), d.hypotheses), /3 · Testadas com custos[\s\S]*?>2</);
  assert.match(B.pipelineCard(scanA(), portA(), d.hypotheses), /mais pequena do que o custo/);
});

test('modo investigação: rejeitadas contam como testadas; principal e melhor no topo da tabela', () => {
  const d = base(); d.hypotheses = [...hyps(),
    { id: 'lowvol-xs', ord: 6, name: 'Baixa volatilidade', family: 'volatilidade', thesis: 't', status: 'rejeitada', gate: 0 }];
  assert.match(B.researchAnswers(d, NOW)[1].a, /2 hipóteses por testar; 1 já foi rejeitada nos testes\. A próxima: Tendência/);
  const h = B.portfolioCard(portA()).split('<thead>')[1];
  assert.ok(h.indexOf('Combinado, diário <span') < h.indexOf('Baixa volatilidade, diário'));
  assert.ok(h.indexOf('Baixa volatilidade, diário') < h.indexOf('Combinado, pesos iguais'));
});

test('laboratório: backtest intradiário em R por trade, com gates, variantes e escape', () => {
  const v = (id, net, extra = {}) => ({ id, name: id === 'C-far-b' ? 'Furo <b>' : id, n: 100, per_week: 30, win: 0.25, gross: -0.02, cost: 0.33, fund: 0, net, lo: -0.4, hi: -0.3, cons: -0.55, opt: -0.2, rnd_mean: -0.35, rnd_max: -0.31, total: -1, dd: 1, verdict: 'rejeitada', ...extra });
  const a = { at: '2026-12-21T23:30:00Z', title: 'Backtest range', result: 'Não. Nenhuma passa.', decision: 'Rejeitado.', metrics: { range: {
    title: 'Range trading 15 min / 3 min', period: 'jan 2023 → mai 2026', main: 'C-far-b', best: 'A-mid-b', curve: [['2023-01-01', 1], ['2023-06-01', 0.2]],
    variants: [v('A-mid-b', -0.306), v('C-far-b', -0.356, { gates: [{ text: 'R médio > 0', pass: false, value: '-0,356 R' }] })], prereg: 'docs/p.md', report: 'docs/r.md' } } };
  const html = B.strategiesCard([a], []);
  assert.match(html, /bst neg">Rejeitada/);
  assert.match(html, /melhor por trade<\/span> <b class="num">−0,31 R/);
  assert.match(html, /❌ R médio &gt; 0|❌ R médio > 0/);
  assert.match(html, /Todas as variantes \(2\)/);
  assert.match(html, /Furo &lt;b&gt;/);
  assert.match(html, /<svg/);
});

test('paper trading: resposta do edge, cartão com curva e posições, escape', () => {
  const d = base();
  d.hypotheses = [...hyps(),
    { id: 'xsmom', ord: 4, name: 'Momentum entre moedas', family: 'momentum', thesis: 't', status: 'paper', gate: 1, metrics: { sharpe: 1.09, holdout_pass: false } },
    { id: 'trend2', ord: 5, name: 'Tendência 3–7 dias', family: 'tendencia', thesis: 't', status: 'paper', gate: 1, metrics: { sharpe: 0.56 } }];
  d.paper = { marks: [
    { strategy: 'xsm-w', t: '2026-12-21T00:00:00+00:00', equity: 0.99915 }, { strategy: 'xsm-w', t: '2026-12-22T00:00:00+00:00', equity: 1.004 },
    { strategy: 'tsm-w', t: '2026-12-21T00:00:00+00:00', equity: 0.99915 }, { strategy: 'tsm-w', t: '2026-12-22T00:00:00+00:00', equity: 0.995 },
    { strategy: 'tsm-3d', t: '2026-12-22T00:00:00+00:00', equity: 0.99915 }],
    positions: [{ strategy: 'xsm-w', symbol: '<b>USDT', weight: 0.1 }, { strategy: 'xsm-w', symbol: 'ETHUSDT', weight: -0.08 }, { strategy: 'tsm-w', symbol: 'BTCUSDT', weight: -0.05 }] };
  const q1 = B.researchAnswers(d, NOW)[0];
  assert.equal(q1.c, 'amber');
  assert.match(q1.a, /Momentum entre moedas e Tendência 3–7 dias estão em paper trading \(sem dinheiro\) desde 21\/12\/2026/);
  assert.match(q1.a, /Momentum entre moedas falhou o teste nos 6 meses trancados/);
  assert.doesNotMatch(q1.a, /Falta o teste nos 6 meses/);
  const c = B.paperCard(d.paper, Date.parse('2026-12-22T12:00:00Z'));
  assert.match(c, /desde 21\/12\/2026/); assert.match(c, /\+0,40%/); assert.match(c, /−0,50%/);
  assert.equal((c.match(/<polyline/g) || []).length, 2);
  assert.match(c, /Tendência 3 dias/); assert.ok(c.indexOf('Tendência 3 dias') < c.indexOf('Tendência semanal'));
  assert.match(c, /1 long · 1 short/); assert.match(c, /&lt;b&gt;/); assert.doesNotMatch(c, /<b>USDT/);
  assert.doesNotMatch(c, /pode estar parado/);
  assert.match(B.paperCard(d.paper, Date.parse('2026-12-26T00:00:00Z')), /pode estar parado/);
  assert.equal(B.paperCard(null, NOW), '');
  const lab = B.labCard(d, NOW);
  assert.match(lab, /paper trading, 6 meses/); assert.match(lab, /na descoberta; agora em paper/);
  const h = B.render(d, NOW);
  assert.ok(h.indexOf('<h2>Laboratório') < h.indexOf('<h2>Paper trading'));
});

test('backtest intradiário sem ids de range: nomes das variantes e conta a zero no primeiro ponto', () => {
  const v = (id, name, net) => ({ id, name, n: 100, per_week: 50, win: 0.35, gross: 0, cost: 0.15, fund: 0, net, lo: -0.18, hi: -0.12, cons: -0.2, opt: -0.06, rnd_mean: null, rnd_max: null, total: -1, dd: 1, verdict: 'rejeitada' });
  const a = { at: '2026-12-22T01:00:00Z', title: 'Cascade', result: 'Não. Zero antes de custos.', decision: 'Rota fecha.', metrics: { range: {
    title: 'Cascade Fade', period: 'jan 2022 → nov 2025', main: 'cf-main', best: 'cf-strict', curve: [['2022-01-01', 1], ['2024-11-18', 0], ['2025-11-30', 0]],
    variants: [v('cf-main', 'Principal: limite a 0,25 ATR, alvo 1,5 R', -0.149), v('cf-strict', 'Só cascatas grandes', -0.125)] } } };
  const html = B.strategiesCard([a], []);
  assert.match(html, /limite a 0,25 ATR, alvo 1,5 R <span class="mut">· principal/);
  assert.match(html, /Só cascatas grandes/);
  assert.doesNotMatch(html, /Toque \/ Rejeição/);
  assert.match(html, /A conta chega a zero em 2024-11-18/);
});

// ── Gestor de risco e calculadora ──────────────────────────────────────────
test('sizeTrade: o tamanho sai do stop e a perda no stop é 1 R com custos', () => {
  const z = B.sizeTrade({}, { side: 'long', entry: 100000, stop: 99500, target: 101500 });
  assert.ok(z.ok);
  assert.ok(Math.abs(z.loss - 20) < 1e-9);
  assert.ok(z.lev > 3 && z.lev < 4, String(z.lev));       // ~3,2× com stop de 0,5%
  assert.ok(z.rr > 2 && z.rr < 2.5);          // 3× antes de custos, 2,2× depois
  assert.equal(z.warn.length, 0);
});
test('sizeTrade: stop colado avisa do ruído e dos custos; acima de 25× corta o tamanho', () => {
  const z = B.sizeTrade({}, { side: 'short', entry: 100000, stop: 100050 });
  assert.ok(z.ok && !z.capped && z.fees > 14);   // 14 dos 20 USDT são custos
  assert.match(z.warn.join(' '), /ruído/);
  assert.match(z.warn.join(' '), /comissões/);
  const c = B.sizeTrade({ capital: 100 }, { side: 'short', entry: 100000, stop: 100050 });
  assert.ok(c.capped && c.lev === 25 && c.loss < 20);
  assert.match(c.warn.join(' '), /cortado/);
});
test('sizeTrade: erros de lado', () => {
  assert.equal(B.sizeTrade({}, { side: 'long', entry: 100, stop: 101 }).ok, false);
  assert.equal(B.sizeTrade({}, { side: 'short', entry: 100, stop: 101, target: 102 }).ok, false);
  assert.equal(B.sizeTrade({}, { side: 'long', entry: '', stop: 99 }).ok, false);
});
test('riskCard: estados ok, bloqueio, parado e sem dados', () => {
  const base = { at: new Date(NOW - 2 * 60000).toISOString(), status: 'ok', open: [], day: { trades: 1, pnl: -10, r: -0.5, left_r: 2.5, left_trades: 5 }, week: { trades: 3, pnl: 15, r: 0.75 }, streak: 1, violations: [] };
  assert.match(B.riskCard({ checks: [base], rules: null, trades: [] }, NOW), /Dentro das regras\. Hoje ainda podes perder 2,5 R/);
  const blk = { ...base, status: 'bloqueio', violations: [{ code: 'perda_dia', level: 'bloqueio', text: 'Limite de −3 R atingido: acabou o dia.' }] };
  assert.match(B.riskCard({ checks: [blk] }, NOW), /Parar: Limite de −3 R/);
  assert.match(B.riskCard({ checks: [{ ...base, at: new Date(NOW - 30 * 60000).toISOString() }] }, NOW), /pode estar parada/);
  assert.match(B.riskCard({ checks: [{ at: new Date(NOW).toISOString(), status: 'erro', error: 'Bybit 10003' }] }, NOW), /sem leitura da Bybit: Bybit 10003/);
  const noStop = { ...base, status: 'aviso', open: [{ symbol: 'APTUSDT', side: 'long', risk: null, risk_r: null, lev: 8, upnl: -50 }], violations: [{ code: 'sem_stop', level: 'aviso', text: 'APTUSDT long está sem stop' }] };
  assert.match(B.riskCard({ checks: [noStop] }, NOW), /SEM STOP/);
});
test('riskHistory: pior trade e perdas acima de 1,5 R, com fechos parciais juntos', () => {
  const h = B.riskHistory([
    { symbol: 'APTUSDT', side: 'long', pnl: -2000, closed_at: '2026-12-10T10:00:30Z' }, { symbol: 'APTUSDT', side: 'long', pnl: -2200, closed_at: '2026-12-10T10:00:50Z' },
    { symbol: 'BTCUSDT', side: 'short', pnl: 30, closed_at: '2026-12-11T10:00:00Z' }], { risk_usd: 20 });
  assert.equal(h.n, 2); assert.equal(h.over, 1); assert.equal(h.worst.r, -210);
});
test('studyRows: estudos intradiários aparecem como rejeitados', () => {
  const an = [{ at: '2026-12-22T17:00:00Z', result: 'Não.', decision: 'Fechar.', metrics: { version: 'confirmacao-btc-v3', gross_r: -0.07 } }];
  const r = B.studyRows(an);
  assert.equal(r.length, 1); assert.match(r[0], /entrada com confirmação/); assert.match(r[0], /Rejeitada/);
});

test('zonesCard: mostra as iterações, o veredicto e as regras da estratégia em curso', () => {
  const m = { version: 'zonas-v6', title: 'Zonas e liquidez (v6)', status: 'em iteração', period: '2022-01 a 2026-05',
    verdict: 'Sem edge ao fim de 2 iterações.', next: 'Decidir.', flow: ['Viés', 'Zonas'], gates: ['≥ 300 trades'], prereg: 'docs/x.md',
    iterations: [{ v: 'v6.0', change: 'Regras em 1 h', lesson: 'Zonas não preveem.', best_net: -0.12, best_ci: [-0.32, 0.11], best_q: '7/18', main_net: -0.23 },
      { v: 'v6.1', change: 'Gatilho em 4H', lesson: 'Custos caíram.', best_net: 0.06, best_ci: [-0.14, 0.33], best_q: '9/18', main_net: -0.04, vs_rnd: [-0.14, 0.09] }] };
  const h = B.zonesCard([{ at: '2026-12-24T12:00:00Z', metrics: m }]);
  assert.match(h, /Estratégia em curso/); assert.match(h, /Em iteração · sem edge/); assert.match(h, /v6\.1/);
  assert.match(h, /Gatilho em 4H/); assert.match(h, /\+0,06/); assert.match(h, /Sem edge ao fim/); assert.match(h, /≥ 300 trades/); assert.match(h, /Face ao acaso/); assert.match(h, /−0,14<div class="mut">± 0,09/);
  assert.equal(B.zonesCard([]), '');
  // aparece no render do Lab
  const d = base(); d.analyses = [...(d.analyses || []), { at: '2026-12-24T12:00:00Z', status: 'feita', metrics: m }];
  d.hypotheses = [{ id: 'x', ord: 1, name: 'X', family: 'f', status: 'rejeitada', gate: 0 }];
  assert.match(B.render(d, NOW), /Estratégia em curso/);
});
