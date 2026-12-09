/*
 * milestones.js — marcos do portefólio, PURO (sem DOM nem rede). Browser: window.AMS; Node: require.
 *
 * Tudo em USD (a app converte da moeda base). Tipos:
 *  value     o valor total passa um nível (5k, 10k, 15k…). Inclui depósitos: a celebração mostra quanto é lucro.
 *  profit    o resultado total (valor − investido) passa +500, +1k, +2,5k…  → crescimento a sério.
 *  breakeven o resultado volta a ≥ 0 depois de ter estado ≤ −3% (uma vez por recuperação).
 *  day       ganho em 24h ≥ 500 US$ (uma vez por dia); "recorde" se bater o melhor dia anterior (que já era ≥ 500).
 * Cada marco só é celebrado uma vez (state.got). Se vários níveis passam de uma vez, só o mais alto é celebrado;
 * os outros ficam registados em silêncio (ex.: 1.ª utilização com 12k → celebra 10k, regista 5k).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AMS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VALUE = [5e3, 1e4, 15e3, 2e4, 25e3, 3e4, 4e4, 5e4, 75e3, 1e5, 15e4, 2e5, 25e4, 5e5, 75e4, 1e6];
  const PROFIT = [500, 1e3, 2500, 5e3, 1e4, 25e3, 5e4, 1e5, 25e4, 5e5];
  const DAY = 500, BE_ARM = -3;

  // beArm/beFire: instantes (ISO) em que o breakeven foi armado (≤ −3%) e celebrado; armado = beArm mais recente que beFire.
  // Com instantes (e não um booleano) a junção de dois dispositivos é só o máximo de cada um.
  const empty = () => ({ got: {}, best: 0, beArm: null, beFire: null, log: [] });
  const norm = s => ({ got: { ...(s && s.got) }, best: +(s && s.best) || 0, beArm: (s && s.beArm) || null, beFire: (s && s.beFire) || null,
    log: (s && Array.isArray(s.log) ? s.log : []).slice() });
  const armed = s => !!s.beArm && (!s.beFire || s.beArm > s.beFire);

  /*
   * x: { value, cost, day (ganho 24h ou null), dayFut (parte dos futuros), date ('YYYY-MM-DD' local), at (ISO) }
   * → { fire: [{id, kind, level?, amt?, pct?, record?, futShare?}], state }
   */
  function evaluate(s0, x) {
    const s = norm(s0), fire = [];
    const pnl = x.value - x.cost, pnlPct = x.cost > 0 ? pnl / x.cost * 100 : 0;
    const ladder = (arr, v, pre, kind) => {
      const nw = arr.filter(l => v >= l && !s.got[pre + l]);
      if (!nw.length) return;
      nw.forEach(l => { s.got[pre + l] = x.at; });
      fire.push({ id: pre + nw[nw.length - 1], kind, level: nw[nw.length - 1] });
    };
    ladder(VALUE, x.value, 'v:', 'value');
    ladder(PROFIT, pnl, 'p:', 'profit');

    if (x.cost > 0 && pnlPct <= BE_ARM) { if (!armed(s)) s.beArm = x.at; }
    else if (x.cost > 0 && pnl >= 0 && armed(s)) {
      s.beFire = x.at;
      const id = 'be:' + x.date;
      if (!s.got[id]) { s.got[id] = x.at; fire.push({ id, kind: 'breakeven', amt: pnl, pct: pnlPct }); }
    }

    if (x.day != null && isFinite(x.day)) {
      const id = 'd:' + x.date;
      if (x.day >= DAY && !s.got[id]) {
        s.got[id] = x.at;
        const prior = x.value - x.day;
        fire.push({ id, kind: 'day', amt: x.day, pct: prior > 0 ? x.day / prior * 100 : 0, record: s.best >= DAY && x.day > s.best,
          futShare: x.dayFut > 0 && x.day > 0 ? Math.min(1, x.dayFut / x.day) : 0 });
      }
      if (x.day > s.best) s.best = x.day;
    }
    fire.forEach(f => s.log.unshift({ ...f, at: x.at }));
    s.log = s.log.slice(0, 40);
    return { fire, state: s };
  }

  // Junta duas cópias (dispositivos diferentes): marcos = união (data mais antiga), melhor dia = máximo,
  // breakeven: o instante mais recente de cada (a mesma recuperação não é celebrada duas vezes).
  function merge(a, b) {
    const A = norm(a), B = norm(b), got = { ...A.got };
    Object.entries(B.got).forEach(([k, v]) => { if (!got[k] || v < got[k]) got[k] = v; });
    const seen = new Set(), log = [...A.log, ...B.log].filter(e => e && !seen.has(e.id) && seen.add(e.id))
      .sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, 40);
    const mx = (u, v) => (!u ? v : !v ? u : u > v ? u : v);
    return { got, best: Math.max(A.best, B.best), beArm: mx(A.beArm, B.beArm), beFire: mx(A.beFire, B.beFire), log };
  }

  // Ordem de importância numa celebração com vários marcos
  const RANK = { breakeven: 0, profit: 1, value: 2, day: 3 };
  const sortFire = f => f.slice().sort((a, b) => RANK[a.kind] - RANK[b.kind]);

  return { VALUE, PROFIT, DAY, BE_ARM, empty, evaluate, merge, sortFire, armed };
});
