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
  const b = S.scoreScen({ alta: 60, lateral: 30, baixa: 10 }, { up: 110, dn: 90, h: 4, k: 0.6 }, 111);   // a 4 h: base 28/44/28
  assert.ok(Math.abs(b.brierBase - ((0.28 - 1) ** 2 + 0.44 ** 2 + 0.28 ** 2)) < 1e-9);
});

test('aiSummary: skill contra as frequências e trades', () => {
  const o = (brier, brierBase, topHit, trade) => ({ outcome: { brier, brierBase, topHit, trade } });
  const s = S.aiSummary([o(0.4, 0.6, true, { status: 'alvo', R: 2, gross: 2.2 }), o(0.8, 0.6, false, { status: 'stop', R: -1, gross: -0.9 }),
    o(0.5, 0.7, true, { status: 'sem trade' }), o(0.5, 0.7, false, { status: 'sem entrada', R: null }), { outcome: null }]);
  assert.equal(s.n, 4); assert.ok(Math.abs(s.skill - (1 - 0.55 / 0.65)) < 1e-9);
  assert.equal(s.topHit, 0.5); assert.equal(s.trades, 3); assert.equal(s.noTrade, 1); assert.equal(s.noFill, 1);
  assert.equal(s.closed, 2); assert.equal(s.meanR, 0.5); assert.equal(s.win, 0.5);
});

test('resolve com gestão: mover o stop, fechar metade e cancelar a limite', () => {
  const p = { side: 'long', type: 'mercado', entry: 100, stop: 99, tps: [{ px: 110, frac: 1 }] };
  const b = flat(10); b[3] = bar(180 + 360 - 360, 100, 101.5, 100, 101.2);
  // stop movido para 100,5 a partir da vela 4; a vela 5 cai a 100,2 → sai no stop movido
  const c = flat(10); c[2] = bar(120, 100, 101.6, 100, 101.5); c[3] = bar(180, 101.5, 101.6, 101, 101.2); c[4] = bar(240, 101.2, 101.3, 100.2, 100.4);
  const r = S.resolve(c, p, { actions: [{ t: 180, kind: 'stop', px: 100.5 }] });
  assert.equal(r.status, 'stop'); assert.equal(r.legs[0].kind, 'stop movido'); assert.ok(r.R > 0 && r.R < 0.5, r.R);
  // fecha 50% na abertura da vela 3 e o resto às 101,2 na vela 4 (fecho manual total)
  const h = S.resolve(c, p, { actions: [{ t: 180, kind: 'close', frac: 0.5, why: 'exaustão' }, { t: 240, kind: 'close', frac: 1 }] });
  assert.equal(h.status, 'saída manual'); assert.equal(h.legs.length, 2); assert.equal(h.legs[0].why, 'exaustão');
  assert.equal(h.legs[0].px, 101.5); assert.equal(h.legs[1].px, 101.2); assert.equal(h.left, 0);
  // em aberto sem fecho: left e stopNow refletem a gestão
  const o = S.resolve(c.slice(0, 4), p, { actions: [{ t: 180, kind: 'close', frac: 0.5 }, { t: 180, kind: 'stop', px: 100 }] });
  assert.equal(o.status, 'em aberto'); assert.ok(Math.abs(o.left - 0.5) < 1e-9); assert.equal(o.stopNow, 100);
  // limite cancelada antes de executar
  const lim = { side: 'long', type: 'limite', entry: 95, stop: 94, tps: [{ px: 99, frac: 1 }] };
  assert.equal(S.resolve(flat(10), lim, { actions: [{ t: 120, kind: 'cancel' }] }).status, 'cancelada');
  void b;
});

test('volProfile: poc e zona de valor', () => {
  const bars = [{ h: 101, l: 100, v: 10 }, { h: 101, l: 100, v: 10 }, { h: 110, l: 109, v: 1 }, { h: 105, l: 104, v: 1 }];
  const vp = S.volProfile(bars, 10);
  assert.ok(vp.poc >= 100 && vp.poc <= 101.5, vp.poc); assert.ok(vp.val <= 100.01 && vp.vah <= 102.1, `${vp.val} ${vp.vah}`);
  assert.equal(S.volProfile([], 10), null);
});

test('autoLevels: encontra máximos e mínimos repetidos', () => {
  const bars = Array.from({ length: 80 }, (_, i) => { const c = 100 + 5 * Math.sin(i / 4); return { t: i * 60, o: c, h: c + 0.5, l: c - 0.5, c }; });
  const lv = S.autoLevels(bars, { k: 3, tol: 0.5, max: 4 });
  assert.ok(lv.length >= 2); assert.ok(lv.some(l => l.px > 104.5) && lv.some(l => l.px < 95.5), JSON.stringify(lv));
  assert.ok(lv.every(l => l.touches >= 1));
  const m = S.matchLevels([{ px: 105.5 }, { px: 50 }], lv, 1);
  assert.equal(m.n, 2); assert.equal(m.hit, 1);
});

test('liqProxy: vela grande com queda forte do OI', () => {
  const bars = [], oi = [];
  for (let i = 0; i < 60; i++) { bars.push({ t: i, o: 100, h: 100.5, l: 99.5, c: 100 + (i % 2 ? 0.1 : -0.1) }); oi.push(1000 + (i % 3)); }
  bars[50] = { t: 50, o: 100, h: 100.2, l: 95, c: 95.5 }; oi[50] = 900;
  const x = S.liqProxy(bars, oi);
  assert.equal(x.length, 1); assert.equal(x[0].i, 50); assert.equal(x[0].side, 'long');
});

test('features: valores dentro dos limites e divergência', () => {
  const mk = (n, S, f) => Array.from({ length: n }, (_, i) => { const c = f(i); return { t: i * S, o: c, h: c * 1.003, l: c * 0.997, c, v: 100 + (i % 7) }; });
  const h1 = mk(900, 3600, i => 100 + Math.sin(i / 30) * 3), h4 = mk(200, 14400, i => 100 + Math.sin(i / 8) * 3);
  const f = S.features(h1, h4);
  assert.deepEqual(Object.keys(f), S.FEAT);
  assert.ok(f.rsi1h > 0 && f.rsi1h < 100 && f.pos20 >= 0 && f.pos20 <= 1 && [-1, 0, 1].includes(f.div4h));
  assert.equal(S.features(h1.slice(0, 50), h4), null);
});

test('simPlanStats: geometria do plano aplicada às situações parecidas', () => {
  const N = null, row = (zh, up, dn) => ({ zh, up, dn });
  // k: 0.5 1 1.5 2 3 4 — stop 1 ATR (índice 1), alvo 2 ATR (índice 3)
  const rows = [row(2.5, [5, 10, 20, 30, N, N], [N, N, N, N, N, N]),   // long ganha 2R
    row(-1.2, [N, N, N, N, N, N], [5, 30, N, N, N, N]),                 // long perde
    row(0.3, [10, N, N, N, N, N], [20, N, N, N, N, N])];                // fecha às 12 h: +0,3R
  const s = S.simPlanStats(rows, { side: 'long', sAtr: 1.1, tAtr: 1.9, costR: 0, kScen: 1 });
  assert.equal(s.kStop, 1); assert.equal(s.kTgt, 2); assert.equal(s.n, 3);
  assert.ok(Math.abs(s.meanR - (2 - 1 + 0.3) / 3) < 1e-9, s.meanR);
  assert.ok(Math.abs(s.scen.alta - 1 / 3) < 1e-9 && Math.abs(s.scen.baixa - 1 / 3) < 1e-9);
  const sh = S.simPlanStats(rows, { side: 'short', sAtr: 1, tAtr: 2, costR: 0.1 });
  assert.ok(Math.abs(sh.meanR - ((-1 - 0.1) + (1.2 - 0.1) + (-0.3 - 0.1)) / 3) < 1e-9, sh.meanR);   // a 2.ª fecha às 12 h a favor do short
});

test('randomBench: mesma geometria nos dois sentidos', () => {
  const p = { side: 'long', type: 'mercado', entry: null, stop: 98, tps: [{ px: 104, frac: 1 }], be: false };
  const m = S.mirrorPlan(p, 100, 'short');
  assert.equal(m.stop, 102); assert.equal(m.tps[0].px, 96);
  const b = flat(10); b[2] = bar(120, 100, 104.2, 99.9, 104);
  const r = S.randomBench(b, p, 100, { closeAtEnd: true });
  assert.ok(r.long > 1.8 && r.short < -0.9, JSON.stringify(r)); assert.ok(Math.abs(r.R - (r.long + r.short) / 2) < 1e-12);
});

test('trioSummary: comparação emparelhada tu vs cada modelo, sem os gráficos em que viste a IA', () => {
  const sc = (b) => ({ brier: b, brierBase: 0.64 });
  const mk = (id, model, key, aiR, uR, extra = {}) => ({ id, model, user_plan: { trio_key: key, ...(extra.seen ? { seen_ai: true } : {}) },
    outcome: { ...sc(extra.b ?? 0.6), trade: aiR == null ? { status: 'sem trade', R: 0 } : { status: aiR > 0 ? 'alvo' : 'stop', R: aiR },
      horizon_h: 4, user_h: { status: uR > 0 ? 'alvo' : 'stop', R: uR, rnd: -0.1 } } });
  const calls = [
    mk(1, 'claude-opus-5-6', 'a', 2, 1), mk(2, 'claude-sonnet-5-6', 'a', -1, 1), mk(3, 'claude-haiku-5-5', 'a', null, 1),
    mk(4, 'claude-opus-5-6', 'b', 1, -1), mk(5, 'claude-sonnet-5-6', 'b', -1, -1), mk(6, 'claude-haiku-5-5', 'b', null, -1),
    mk(7, 'claude-opus-5-6', 'c', 5, 0, { seen: true }),   // viu a IA antes: fica de fora
    { id: 8, model: 'claude-opus-5-6', user_plan: null, outcome: { ...sc(0.5), trade: { status: 'alvo', R: 3 } } },   // análise normal, sem trio
  ];
  const s = S.trioSummary(calls);
  assert.equal(s.charts, 2);
  assert.equal(s.user.n, 2); assert.equal(s.user.meanR, 0);
  assert.equal(s.models.opus.n, 2); assert.equal(s.models.opus.aiR, 1.5); assert.equal(s.models.opus.diff, 1.5); assert.equal(s.models.opus.aiBetter, 1);
  assert.equal(s.models.sonnet.aiR, -1); assert.equal(s.models.sonnet.diff, -1);
  assert.equal(s.models.haiku.aiR, 0); assert.equal(s.models.haiku.noTrade, 2); assert.equal(s.models.haiku.diff, 0);
  assert.ok(Math.abs(s.models.opus.skill - (1 - 0.6 / 0.64)) < 1e-9);
  assert.equal(s.rnd.meanR, -0.1);
  // as antigas, a 12 h, não se misturam com as de 4 h
  const old = { id: 9, model: 'claude-opus-5-6', user_plan: { trio_key: 'z' }, outcome: { brier: 0.5, brierBase: 0.6, trade: { status: 'alvo', R: 4 }, user12: { status: 'stop', R: -1 } } };
  assert.equal(S.trioSummary([...calls, old]).charts, 2);
  assert.equal(S.trioSummary([old], null, 12).charts, 1);
  assert.equal(S.aiSummary([old], 4).n, 0); assert.equal(S.aiSummary([old], 12).n, 1);
});

test('trioSummary: "obrigada a entrar" conta o trade forçado só nos sem trade', () => {
  const mk = (id, key, trade, forced, uR) => ({ id, model: 'claude-haiku-5-5', user_plan: { trio_key: key },
    outcome: { brier: 0.6, brierBase: 0.64, horizon_h: 4, trade, ...(forced ? { forced } : {}), user_h: { status: 'stop', R: uR, rnd: 0 } } });
  const calls = [mk(1, 'a', { status: 'sem trade', R: 0 }, { status: 'alvo', R: 2 }, -1),
    mk(2, 'b', { status: 'stop', R: -1 }, null, 1),
    mk(3, 'c', { status: 'sem trade', R: 0 }, { status: 'sem entrada', R: null }, 0)];
  const h = S.trioSummary(calls).models.haiku;
  assert.equal(h.n, 3); assert.equal(h.noTrade, 2); assert.equal(h.forcedN, 2);
  assert.ok(Math.abs(h.aiR - (-1 / 3)) < 1e-12);            // sem trade = 0
  assert.ok(Math.abs(h.aiRf - (1 / 3)) < 1e-12);            // 2 + (−1) + 0 (não entrou)
  assert.ok(Math.abs(h.diffF - ((2 + 1) + (-1 - 1) + 0) / 3) < 1e-12);
  assert.deepEqual(S.trioSummary(calls).keys.sort(), ['a', 'b', 'c']);
});

test('planContext: lê tendência, nível, RSI, volume e pavio sem perguntar', () => {
  // subida lenta, recuo até um suporte e última vela com pavio de baixo e volume alto
  const bars = [];
  for (let i = 0; i < 80; i++) { const c = 100 + i * 0.5; bars.push({ t: i, o: c - 0.2, h: c + 0.4, l: c - 0.6, c, v: 100 }); }
  const L = bars[bars.length - 1]; L.o = 139.4; L.c = 139.6; L.l = 136; L.h = 139.8; L.v = 400;
  const long = S.planContext(bars, { side: 'long', type: 'mercado', stop: 135.5 }, [{ px: 139, touches: 3 }]);
  assert.ok(long.tags.includes('tendência'), JSON.stringify(long));
  assert.ok(long.tags.includes('suporte'));
  assert.ok(long.tags.includes('volume alto'));
  assert.ok(long.tags.includes('rejeição (pavio)'));
  assert.equal(long.ctx.side_vs_trend, 'a favor'); assert.equal(long.ctx.stop_behind_lv, true);
  // o short no mesmo gráfico vai contra a tendência e não tem resistência perto
  const short = S.planContext(bars, { side: 'short', type: 'mercado', stop: 142 }, [{ px: 139, touches: 3 }]);
  assert.equal(short.ctx.side_vs_trend, 'contra'); assert.ok(!short.tags.includes('tendência')); assert.ok(!short.tags.includes('resistência'));
  // stop à frente do suporte: o nível não conta
  assert.ok(!S.planContext(bars, { side: 'long', type: 'mercado', stop: 139.3 }, [{ px: 139 }]).tags.includes('suporte'));
  assert.deepEqual(S.planContext(bars.slice(0, 10), { side: 'long', stop: 1 }, []).tags, []);
});
