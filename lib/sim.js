/*
 * sim.js — simulador de entradas do Laboratório: lógica PURA (sem DOM nem rede), testável em Node.
 *
 * O utilizador vê um gráfico histórico com o futuro escondido, marca a entrada, o stop e os alvos, e depois revela-se o que
 * aconteceu. Aqui fica: RSI, validação do plano, resolução do trade nas velas seguintes (com custos) e o resumo dos exemplos.
 *
 * Convenções (iguais às do backtest das zonas e da divergência):
 *  - entrada a mercado e stop: taxa taker 0,055% + slippage 0,02%; entrada limite e alvos: maker 0,02%;
 *  - uma ordem limite (entrada ou alvo) só executa se o preço passar o nível em 0,01%;
 *  - se a mesma vela toca o stop e um alvo, conta o stop (e marca-se como ambíguo);
 *  - R = resultado líquido / risco, com risco = distância ao stop + custos de entrada e de stop.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AMX = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TAKER = 0.00055, MAKER = 0.0002, SLIP = 0.0002, THRU = 0.0001;
  const MKT = TAKER + SLIP;
  // tempos gráficos (intervalo Bybit → segundos)
  const TF = { '3': 180, '5': 300, '15': 900, '60': 3600, '240': 14400, 'D': 86400 };
  const TF_LABEL = { '3': '3m', '5': '5m', '15': '15m', '60': '1h', '240': '4h', 'D': '1D' };
  const fin = v => typeof v === 'number' && isFinite(v);

  // RSI de Wilder; null nas primeiras p velas.
  function rsi(closes, p = 14) {
    const out = new Array(closes.length).fill(null);
    if (closes.length <= p) return out;
    let up = 0, dn = 0;
    for (let k = 1; k <= p; k++) { const d = closes[k] - closes[k - 1]; if (d > 0) up += d; else dn -= d; }
    up /= p; dn /= p;
    out[p] = dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
    for (let k = p + 1; k < closes.length; k++) {
      const d = closes[k] - closes[k - 1];
      up = (up * (p - 1) + Math.max(d, 0)) / p; dn = (dn * (p - 1) + Math.max(-d, 0)) / p;
      out[k] = dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
    }
    return out;
  }

  // Média móvel simples do volume (para destacar velas de volume alto).
  function volRatio(vols, n = 30) {
    const out = new Array(vols.length).fill(null);
    for (let i = n; i < vols.length; i++) {
      const w = vols.slice(i - n, i).filter(fin).sort((a, b) => a - b);
      const med = w.length ? w[Math.floor(w.length / 2)] : 0;
      out[i] = med > 0 ? vols[i] / med : null;
    }
    return out;
  }

  /* Plano: { side: 'long'|'short', type: 'mercado'|'limite', entry, stop, tps: [{ px, frac }], be: bool }
     Na entrada a mercado, `entry` é só a referência (o preço real é a abertura da vela seguinte). Devolve null ou o erro. */
  function checkPlan(p, ref) {
    if (!p || (p.side !== 'long' && p.side !== 'short')) return 'Escolhe long ou short.';
    const s = p.side === 'long' ? 1 : -1;
    const e = p.type === 'limite' ? p.entry : (fin(ref) ? ref : p.entry);
    if (!fin(e) || e <= 0) return p.type === 'limite' ? 'Marca o preço da entrada.' : 'Sem preço de referência.';
    if (!fin(p.stop) || p.stop <= 0) return 'Marca o stop.';
    if (s * (e - p.stop) <= 0) return p.side === 'long' ? 'No long o stop tem de ficar abaixo da entrada.' : 'No short o stop tem de ficar acima da entrada.';
    const tps = p.tps || [];
    if (!tps.length) return 'Marca pelo menos um alvo.';
    for (const t of tps) if (!fin(t.px) || s * (t.px - e) <= 0) return p.side === 'long' ? 'Os alvos têm de ficar acima da entrada.' : 'Os alvos têm de ficar abaixo da entrada.';
    const tot = tps.reduce((a, t) => a + (t.frac || 0), 0);
    if (Math.abs(tot - 1) > 1e-6) return 'As frações dos alvos têm de somar 100%.';
    if (p.type === 'limite' && fin(ref)) {
      // uma limite de compra acima do preço (ou de venda abaixo) executaria logo: é uma entrada a mercado
      if (s * (e - ref) > 0) return p.side === 'long' ? 'Uma compra limite tem de ficar abaixo do preço atual (senão é a mercado).' : 'Uma venda limite tem de ficar acima do preço atual (senão é a mercado).';
    }
    return null;
  }

  /* Resolve o plano nas velas DEPOIS do momento da decisão (ascendentes, {t, o, h, l, c}).
     opts: { fillBars: velas para a limite executar (por omissão 48), maxBars: stop de tempo depois da entrada (por omissão 500),
             closeAtEnd: as velas dadas acabam no horizonte do trade, logo o que sobrar fecha por 'tempo' (e não 'em aberto') }
     Devolve { status, R, gross, mfeR, maeR, fill, fillT, exitT, bars, ambig, legs, riskPct }.
     status: 'sem entrada' | 'stop' | 'alvo' (todos) | 'alvo parcial' (algum alvo e depois stop/tempo) | 'tempo' | 'em aberto' (as velas acabaram). */
  function resolve(bars, p, opts = {}) {
    const fillBars = opts.fillBars ?? 48, maxBars = opts.maxBars ?? 500;
    const s = p.side === 'long' ? 1 : -1;
    const out = { status: 'sem entrada', R: null, gross: null, mfeR: 0, maeR: 0, fill: null, fillT: null, exitT: null, bars: 0, ambig: false, legs: [] };
    if (!bars || !bars.length) { out.status = 'em aberto'; return out; }
    // 1) entrada
    let k0 = -1, e = null, feeIn = 0;
    if (p.type === 'limite') {
      for (let k = 0; k < Math.min(bars.length, fillBars); k++) {
        const b = bars[k];
        const stopHit = s > 0 ? b.l <= p.stop : b.h >= p.stop;
        if (s > 0 ? b.o <= p.entry : b.o >= p.entry) {                 // abriu já para lá do limite: executa na abertura
          if (s > 0 ? b.o <= p.stop : b.o >= p.stop) return out;        // abriu para lá do stop: a ideia já está invalidada
          k0 = k; e = b.o; feeIn = MAKER; break;
        }
        const thru = s > 0 ? b.l <= p.entry * (1 - THRU) : b.h >= p.entry * (1 + THRU);
        if (thru) { k0 = k; e = p.entry; feeIn = MAKER; break; }
        if (stopHit) return out;                                         // stop tocado antes de executar
      }
      if (k0 < 0) { if (bars.length < fillBars && !opts.closeAtEnd) out.status = 'em aberto'; return out; }
    } else {
      const b = bars[0];
      if (s > 0 ? b.o <= p.stop : b.o >= p.stop) return out;
      k0 = 0; e = b.o; feeIn = MKT;
    }
    out.fill = e; out.fillT = bars[k0].t;
    const d = Math.abs(e - p.stop);
    const riskPct = d / e + feeIn + MKT;
    out.riskPct = riskPct;
    // 2) gestão: alvos parciais por ordem; com `be`, depois do 1.º alvo o stop passa para a entrada
    const tps = [...p.tps].sort((a, b) => s * (a.px - b.px));
    let stop = p.stop, left = 1, ti = 0, pnl = 0, fees = feeIn, moved = false;
    const end = Math.min(bars.length - 1, k0 + maxBars);
    let k = k0;
    for (; k <= end; k++) {
      const b = bars[k];
      const fav = s > 0 ? b.h - e : e - b.l, adv = s > 0 ? e - b.l : b.h - e;
      out.mfeR = Math.max(out.mfeR, fav / d); out.maeR = Math.max(out.maeR, adv / d);
      // stop (na vela da entrada limite, conta o mínimo/máximo da própria vela)
      const gap = k > k0 && (s > 0 ? b.o <= stop : b.o >= stop);
      const hit = s > 0 ? b.l <= stop : b.h >= stop;
      if (gap || hit) {
        const px = gap ? b.o : stop;
        if (ti < tps.length && (s > 0 ? b.h >= tps[ti].px * (1 + THRU) : b.l <= tps[ti].px * (1 - THRU))) out.ambig = true;
        pnl += left * s * (px - e) / e; fees += left * MKT;
        out.legs.push({ px, frac: left, t: b.t, kind: moved ? 'stop à entrada' : 'stop' });
        out.status = ti > 0 ? 'alvo parcial' : 'stop';
        left = 0; break;
      }
      while (ti < tps.length && (s > 0 ? b.h >= tps[ti].px * (1 + THRU) : b.l <= tps[ti].px * (1 - THRU))) {
        const f = Math.min(left, tps[ti].frac);
        pnl += f * s * (tps[ti].px - e) / e; fees += f * MAKER; left -= f;
        out.legs.push({ px: tps[ti].px, frac: f, t: b.t, kind: 'alvo ' + (ti + 1) });
        ti++;
        if (p.be && !moved) { stop = e; moved = true; }
      }
      if (left <= 1e-9) { out.status = 'alvo'; break; }
    }
    if (left > 1e-9) {
      const kk = Math.min(k, end), b = bars[kk];
      if (kk >= bars.length - 1 && kk < k0 + maxBars && !opts.closeAtEnd) { // acabaram as velas: marca ao fecho, em aberto
        out.status = 'em aberto';
      } else out.status = ti > 0 ? 'alvo parcial' : 'tempo';
      pnl += left * s * (b.c - e) / e; fees += left * MKT;
      out.legs.push({ px: b.c, frac: left, t: b.t, kind: out.status === 'em aberto' ? 'em aberto' : 'tempo' });
      k = kk;
    }
    out.exitT = bars[Math.min(k, bars.length - 1)].t;
    out.bars = Math.min(k, bars.length - 1) - k0 + 1;
    out.gross = pnl / riskPct; out.R = (pnl - fees) / riskPct;
    return out;
  }

  // O que o trade representa na margem com uma dada alavancagem (perda no stop, ganho no 1.º alvo, risco de liquidação).
  function margin(p, ref, lev) {
    const e = p.type === 'limite' ? p.entry : ref;
    if (!fin(e) || !fin(p.stop) || !fin(lev) || lev <= 0) return null;
    const dist = Math.abs(e - p.stop) / e;
    const feeIn = p.type === 'limite' ? MAKER : MKT;
    const tp = (p.tps || [])[0];
    return {
      stopPct: dist * 100,
      lossMargin: -(dist + feeIn + MKT) * lev * 100,
      gainMargin: tp ? (Math.abs(tp.px - e) / e - feeIn - MAKER) * lev * 100 : null,
      rr: tp ? Math.abs(tp.px - e) / Math.abs(e - p.stop) : null,
      liqPct: (1 / lev - 0.005) * 100,
      liqBeforeStop: dist > 1 / lev - 0.005,
    };
  }

  // Resumo dos exemplos guardados ({ outcome: { status, R }, tags }).
  function summary(list) {
    const xs = (list || []).filter(x => x && x.outcome);
    const done = xs.filter(x => fin(x.outcome.R) && x.outcome.status !== 'em aberto');
    const R = done.map(x => x.outcome.R);
    const mean = R.length ? R.reduce((a, b) => a + b, 0) / R.length : null;
    const sd = R.length > 1 ? Math.sqrt(R.reduce((a, b) => a + (b - mean) ** 2, 0) / (R.length - 1)) : null;
    const tags = {};
    for (const x of done) for (const t of (x.tags || [])) { (tags[t] = tags[t] || []).push(x.outcome.R); }
    return {
      n: xs.length, closed: done.length,
      noFill: xs.filter(x => x.outcome.status === 'sem entrada').length,
      meanR: mean, se: sd != null ? sd / Math.sqrt(R.length) : null,
      win: done.length ? done.filter(x => x.outcome.R > 0).length / done.length : null,
      byTag: Object.fromEntries(Object.entries(tags).map(([k, v]) => [k, { n: v.length, meanR: v.reduce((a, b) => a + b, 0) / v.length }])),
    };
  }

  // Momento aleatório (segundos) entre `from` e `to`, alinhado ao tempo gráfico; rnd() em [0, 1).
  function randomTime(from, to, tf, rnd = Math.random) {
    const step = TF[tf] || 3600;
    const t = from + Math.floor(rnd() * Math.max(0, to - from));
    return Math.floor(t / step) * step;
  }


  /* ── Analista IA: pontuação dos 3 cenários a 12 h ──────────────────────────────────────────────────────────────────
     Limiares: ±1 ATR 14 do gráfico de 1 h no momento da decisão. Frequências históricas com estes limiares (30 moedas,
     2021–mai/2026, ~987 mil janelas): alta 29%, lateral 41%, baixa 30% (estáveis ano a ano). */
  const SCEN_BASE = { alta: 0.29, lateral: 0.41, baixa: 0.30 };
  const SCEN = ['alta', 'lateral', 'baixa'];

  // ATR 14 de Wilder da última vela (velas {h, l, c} ascendentes).
  function atr(bars, p = 14) {
    if (!bars || bars.length <= p) return null;
    const tr = bars.map((b, i) => i ? Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)) : b.h - b.l);
    let a = tr.slice(0, p).reduce((x, y) => x + y, 0) / p;
    for (let i = p; i < tr.length; i++) a = (a * (p - 1) + tr[i]) / p;
    return a;
  }

  // Brier multi-classe: soma dos quadrados (prob − resultado); 0 é perfeito, 2 o pior. probs em fração (somam 1).
  function brier(probs, real) { return SCEN.reduce((s, k) => s + ((probs[k] || 0) - (k === real ? 1 : 0)) ** 2, 0); }

  // Cenário realizado e pontuação. probs: { alta, lateral, baixa } em % ou fração; thr: { up, dn }; c12: fecho às 12 h.
  function scoreScen(probs, thr, c12) {
    if (!probs || !thr || !fin(c12)) return null;
    const tot = SCEN.reduce((s, k) => s + (probs[k] || 0), 0) || 1;
    const p = Object.fromEntries(SCEN.map(k => [k, (probs[k] || 0) / tot]));
    const real = c12 >= thr.up ? 'alta' : c12 <= thr.dn ? 'baixa' : 'lateral';
    const top = SCEN.reduce((a, k) => (p[k] > p[a] ? k : a), 'lateral');
    return { real, c12, top, topHit: top === real, brier: brier(p, real), brierBase: brier(SCEN_BASE, real), pReal: p[real] };
  }

  /* Resumo da calibração das análises da IA ({ outcome: { brier, brierBase, topHit, trade: { status, R, gross } }, model }).
     skill = 1 − Brier médio da IA / Brier médio das frequências históricas (> 0: melhor do que não saber nada).
     O erro-padrão vem da diferença por análise (o mesmo resultado pontua as duas previsões). */
  function aiSummary(list) {
    const xs = (list || []).filter(x => x && x.outcome && fin(x.outcome.brier));
    const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
    const se = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1) / a.length); };
    const b = xs.map(x => x.outcome.brier), b0 = xs.map(x => x.outcome.brierBase), d = xs.map(x => x.outcome.brierBase - x.outcome.brier);
    const tr = xs.map(x => x.outcome.trade).filter(t => t && t.status && t.status !== 'sem trade');
    const done = tr.filter(t => fin(t.R) && t.status !== 'sem entrada' && t.status !== 'em aberto');
    const R = done.map(t => t.R), G = done.map(t => t.gross);
    return {
      n: xs.length, brier: mean(b), brierBase: mean(b0), skill: xs.length ? 1 - mean(b) / mean(b0) : null,
      gain: mean(d), gainSe: se(d), topHit: xs.length ? xs.filter(x => x.outcome.topHit).length / xs.length : null,
      trades: tr.length, noTrade: xs.length - tr.length, noFill: tr.filter(t => t.status === 'sem entrada').length,
      closed: done.length, meanR: mean(R), seR: se(R), meanGross: mean(G), win: done.length ? done.filter(t => t.R > 0).length / done.length : null,
    };
  }

  return { TF, TF_LABEL, rsi, volRatio, checkPlan, resolve, margin, summary, randomTime, atr, brier, scoreScen, aiSummary, SCEN, SCEN_BASE,
    COSTS: { TAKER, MAKER, SLIP, THRU } };
});
