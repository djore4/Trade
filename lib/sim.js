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
             closeAtEnd: as velas dadas acabam no horizonte do trade, logo o que sobrar fecha por 'tempo' (e não 'em aberto'),
             actions: gestão manual [{ t, kind: 'stop'|'close'|'cancel', px?, frac?, why? }] — vale a partir da 1.ª vela com início ≥ t:
               'stop' move o stop para px; 'close' fecha `frac` da posição inicial (limitado ao que resta) na abertura dessa vela, a
               mercado; 'cancel' cancela uma limite ainda por executar }
     Devolve { status, R, gross, mfeR, maeR, fill, fillT, exitT, bars, ambig, legs, riskPct, left, stopNow }.
     status: 'sem entrada' | 'cancelada' | 'stop' | 'alvo' (todos) | 'alvo parcial' (algum alvo e depois stop/tempo/saída) | 'saída manual' |
             'tempo' | 'em aberto' (as velas acabaram). left: fração ainda aberta antes da marcação final; stopNow: stop em vigor. */
  function resolve(bars, p, opts = {}) {
    const fillBars = opts.fillBars ?? 48, maxBars = opts.maxBars ?? 500;
    const s = p.side === 'long' ? 1 : -1;
    const out = { status: 'sem entrada', R: null, gross: null, mfeR: 0, maeR: 0, fill: null, fillT: null, exitT: null, bars: 0, ambig: false, legs: [], left: 1, stopNow: p.stop };
    if (!bars || !bars.length) { out.status = 'em aberto'; return out; }
    const acts = (opts.actions || []).filter(a => a && fin(a.t)).slice().sort((a, b) => a.t - b.t);
    // 1) entrada
    let k0 = -1, e = null, feeIn = 0;
    if (p.type === 'limite') {
      for (let k = 0; k < Math.min(bars.length, fillBars); k++) {
        const b = bars[k];
        if (acts.some(a => a.kind === 'cancel' && a.t <= b.t)) { out.status = 'cancelada'; return out; }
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
    let stop = p.stop, left = 1, ti = 0, pnl = 0, fees = feeIn, moved = false, manual = false, ai = 0, lastManual = false;
    while (ai < acts.length && acts[ai].t <= bars[k0].t) ai++;            // ações anteriores à entrada não contam
    const end = Math.min(bars.length - 1, k0 + maxBars);
    let k = k0;
    for (; k <= end; k++) {
      const b = bars[k];
      if (k > k0) {
        while (ai < acts.length && acts[ai].t <= b.t) {                    // gestão manual decidida antes desta vela
          const a = acts[ai++];
          if (a.kind === 'stop' && fin(a.px) && a.px > 0) { stop = a.px; manual = true; }
          else if (a.kind === 'close') {
            const f = Math.min(left, fin(a.frac) && a.frac > 0 ? a.frac : 1);
            if (f > 1e-9) {
              pnl += f * s * (b.o - e) / e; fees += f * MKT; left -= f;
              out.legs.push({ px: b.o, frac: f, t: b.t, kind: 'saída manual', why: String(a.why || '').slice(0, 80) });
            }
          }
        }
        if (left <= 1e-9) { lastManual = true; break; }
      }
      const fav = s > 0 ? b.h - e : e - b.l, adv = s > 0 ? e - b.l : b.h - e;
      out.mfeR = Math.max(out.mfeR, fav / d); out.maeR = Math.max(out.maeR, adv / d);
      // stop (na vela da entrada limite, conta o mínimo/máximo da própria vela)
      const gap = k > k0 && (s > 0 ? b.o <= stop : b.o >= stop);
      const hit = s > 0 ? b.l <= stop : b.h >= stop;
      if (gap || hit) {
        const px = gap ? b.o : stop;
        if (ti < tps.length && (s > 0 ? b.h >= tps[ti].px * (1 + THRU) : b.l <= tps[ti].px * (1 - THRU))) out.ambig = true;
        pnl += left * s * (px - e) / e; fees += left * MKT;
        out.legs.push({ px, frac: left, t: b.t, kind: manual ? 'stop movido' : moved ? 'stop à entrada' : 'stop' });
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
    if (lastManual) { out.status = ti > 0 ? 'alvo parcial' : 'saída manual'; k = Math.min(k, end); }
    out.left = left; out.stopNow = stop;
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
  /* Cenários a H horas: alta se o fecho às H h ≥ ref + k·ATR14(1h), baixa se ≤ ref − k·ATR, lateral entre os dois.
     Frequências medidas por backtest/scen_calib.py (30 moedas, 44 mil momentos, 2021–mai/2026). O horizonte passou de 12 h
     para 4 h em 26/12/2026; o k foi escolhido para manter uma divisão parecida (≈ 28/44/28). As análises antigas, sem
     thr.h, continuam a ser pontuadas a 12 h com as frequências de 12 h. */
  const SCEN_BASES = { 4: { alta: 0.28, lateral: 0.44, baixa: 0.28 }, 12: { alta: 0.29, lateral: 0.41, baixa: 0.30 } };
  const SCEN_K = { 4: 0.6, 12: 1 };
  const AI_HOURS = 4;
  const SCEN_BASE = SCEN_BASES[AI_HOURS];
  const scenBase = thr => SCEN_BASES[(thr && thr.h) || 12] || SCEN_BASE;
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
    return { real, c12, top, topHit: top === real, brier: brier(p, real), brierBase: brier(scenBase(thr), real), pReal: p[real] };
  }

  /* Resumo da calibração das análises da IA ({ outcome: { brier, brierBase, topHit, trade: { status, R, gross } }, model }).
     skill = 1 − Brier médio da IA / Brier médio das frequências históricas (> 0: melhor do que não saber nada).
     O erro-padrão vem da diferença por análise (o mesmo resultado pontua as duas previsões). */
  // h: só as análises desse horizonte (outcome.horizon_h; as antigas sem ele eram a 12 h). Sem h: todas.
  function aiSummary(list, h) {
    const xs = (list || []).filter(x => x && x.outcome && fin(x.outcome.brier) && (!h || (x.outcome.horizon_h || 12) === h));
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

  /* ── Onde funciona: agrupa resultados por dimensão e procura o que se destaca ────────────────────────────────────
     items: registos; dims: [{ key, name, of(item) → rótulo ou null }]; val(item) → número (R) ou null (fica de fora).
     Devolve por dimensão os grupos { label, n, mean, se, win, sum }. findings: grupos (n ≥ minN, e não todos) cuja média
     se afasta mais da do resto, ordenados pela estatística t (diferença / erro-padrão); com poucos casos é só um indício. */
  function breakdown(items, dims, val) {
    const xs = (items || []).filter(x => fin(val(x)));
    const stat = a => { const n = a.length, m = n ? a.reduce((s, v) => s + v, 0) / n : null;
      const se = n > 1 ? Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (n - 1) / n) : null;
      return { n, mean: m, se, win: n ? a.filter(v => v > 0).length / n : null, sum: a.reduce((s, v) => s + v, 0) }; };
    const all = stat(xs.map(val));
    const out = dims.map(d => {
      const g = new Map();
      for (const x of xs) { const k = d.of(x); if (k == null || k === '') continue; if (!g.has(k)) g.set(k, []); g.get(k).push(x); }
      const groups = [...g.entries()].map(([label, a]) => ({ label, items: a, ...stat(a.map(val)) }));
      if (d.order) groups.sort((p, q) => d.order.indexOf(p.label) - d.order.indexOf(q.label)); else groups.sort((p, q) => q.n - p.n || (q.mean - p.mean));
      return { key: d.key, name: d.name, groups, missing: xs.length - groups.reduce((s, x) => s + x.n, 0) };
    });
    return { all, dims: out };
  }
  function findings(bd, val, minN = 3, max = 4) {
    const f = [];
    for (const d of bd.dims) for (const g of d.groups) {
      if (g.n < minN) continue;
      const rest = d.groups.filter(x => x !== g).flatMap(x => x.items).map(val); if (rest.length < 2) continue;
      const rm = rest.reduce((s, v) => s + v, 0) / rest.length;
      const vr = rest.reduce((s, v) => s + (v - rm) ** 2, 0) / (rest.length - 1), vg = g.se != null ? g.se ** 2 : 0;
      const se = Math.sqrt(vg + vr / rest.length) || 0.25;            // com todos iguais (ex.: só stops) o erro seria 0
      f.push({ dim: d.name, label: g.label, n: g.n, mean: g.mean, win: g.win, restMean: rm, restN: rest.length, t: (g.mean - rm) / Math.max(se, 0.25) });
    }
    f.sort((a, b) => Math.abs(b.t) - Math.abs(a.t));
    const seen = new Set(), out = [];
    for (const x of f) { const k = x.dim; if (seen.has(k)) continue; /* um por dimensão: com 2 grupos o outro é o espelho */ seen.add(k); out.push(x); if (out.length >= max) break; }
    return out;
  }

  /* ── Perfil de volume (volume por preço) das velas dadas ──────────────────────────────────────────────────────────
     O volume de cada vela é repartido por igual pelos patamares que a vela atravessa. poc = patamar com mais volume;
     val..vah = zona de valor (70% do volume, a crescer a partir do poc para o lado com mais volume). */
  function volProfile(bars, n = 40) {
    const xs = (bars || []).filter(b => fin(b.h) && fin(b.l) && fin(b.v) && b.h >= b.l);
    if (xs.length < 2) return null;
    const lo = Math.min(...xs.map(b => b.l)), hi = Math.max(...xs.map(b => b.h));
    if (!(hi > lo)) return null;
    const step = (hi - lo) / n, bins = new Array(n).fill(0);
    for (const b of xs) {
      const i0 = Math.min(n - 1, Math.floor((b.l - lo) / step)), i1 = Math.min(n - 1, Math.floor((b.h - lo) / step));
      const w = b.v / (i1 - i0 + 1);
      for (let i = i0; i <= i1; i++) bins[i] += w;
    }
    const tot = bins.reduce((a, v) => a + v, 0);
    let pi = 0; for (let i = 1; i < n; i++) if (bins[i] > bins[pi]) pi = i;
    let a = pi, z = pi, acc = bins[pi];
    while (acc < 0.7 * tot && (a > 0 || z < n - 1)) {
      const dn = a > 0 ? bins[a - 1] : -1, up = z < n - 1 ? bins[z + 1] : -1;
      if (up >= dn) acc += bins[++z]; else acc += bins[--a];
    }
    const mid = i => lo + (i + 0.5) * step;
    return { lo, hi, step, bins, poc: mid(pi), val: lo + a * step, vah: lo + (z + 1) * step };
  }

  /* Níveis automáticos: máximos e mínimos locais (k velas de cada lado), agrupados quando ficam a menos de `tol` ATR uns
     dos outros. Mais toques = nível mais forte. Devolve até `max` níveis { px, touches, kind: 'suporte'|'resistencia', lastT }. */
  function autoLevels(bars, opts = {}) {
    const k = opts.k ?? 3, tol = opts.tol ?? 0.5, max = opts.max ?? 6;
    if (!bars || bars.length < 2 * k + 15) return [];
    const a = atr(bars); if (!a) return [];
    const piv = [];
    for (let i = k; i < bars.length - k; i++) {
      let hiP = true, loP = true;
      for (let j = i - k; j <= i + k; j++) {
        if (j === i) continue;
        if (bars[j].h >= bars[i].h) hiP = false;
        if (bars[j].l <= bars[i].l) loP = false;
      }
      if (hiP) piv.push({ px: bars[i].h, t: bars[i].t });
      if (loP) piv.push({ px: bars[i].l, t: bars[i].t });
    }
    piv.sort((x, y) => x.px - y.px);
    const cl = [];
    for (const p of piv) {
      const c = cl[cl.length - 1];
      if (c && p.px - c.sum / c.pxs.length <= tol * a) { c.pxs.push(p.px); c.sum += p.px; c.lastT = Math.max(c.lastT, p.t); }   // contra a média (não encadeia)
      else cl.push({ pxs: [p.px], sum: p.px, lastT: p.t });
    }
    const last = bars[bars.length - 1].c;
    return cl.map(c => { const px = c.pxs.reduce((x, y) => x + y, 0) / c.pxs.length; return { px, touches: c.pxs.length, lastT: c.lastT, kind: px < last ? 'suporte' : 'resistencia' }; })
      .sort((x, y) => y.touches - x.touches || y.lastT - x.lastT).slice(0, max).sort((x, y) => y.px - x.px);
  }

  // Quantos dos níveis do utilizador coincidem (a menos de tol·ATR) com algum nível automático.
  function matchLevels(user, auto, a, tol = 0.3) {
    if (!fin(a) || a <= 0) return { n: (user || []).length, hit: 0 };
    const hit = (user || []).filter(u => (auto || []).some(v => Math.abs(v.px - u.px) <= tol * a)).length;
    return { n: (user || []).length, hit };
  }

  /* Aproximação de liquidações a partir do open interest (oi alinhado com as velas; null onde falta): vela grande
     (corpo ≥ `body` ATR) com o OI a cair mais do que `z` desvios-padrão das variações recentes. Vela vermelha = longs
     liquidados; verde = shorts. Não é o dado real de liquidações: é o rasto que elas deixam no OI. */
  function liqProxy(bars, oi, opts = {}) {
    const z = opts.z ?? 2.5, body = opts.body ?? 1, win = opts.win ?? 100;
    const out = [];
    if (!bars || !oi || bars.length !== oi.length || bars.length < 20) return out;
    const tr = bars.map((b, i) => i ? Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)) : b.h - b.l);
    const ch = oi.map((v, i) => (i && fin(v) && fin(oi[i - 1]) && oi[i - 1] > 0 ? v / oi[i - 1] - 1 : null));
    let a = null;
    for (let i = 1; i < bars.length; i++) {
      a = a == null ? tr[i] : (a * 13 + tr[i]) / 14;
      if (i < 15 || ch[i] == null) continue;
      const w = ch.slice(Math.max(1, i - win), i).filter(fin);
      if (w.length < 10) continue;
      const m = w.reduce((x, y) => x + y, 0) / w.length, sd = Math.sqrt(w.reduce((x, y) => x + (y - m) ** 2, 0) / (w.length - 1));
      const b = bars[i];
      if (sd > 0 && ch[i] < m - z * sd && Math.abs(b.c - b.o) >= body * a) out.push({ i, t: b.t, side: b.c < b.o ? 'long' : 'short', oiPct: ch[i] * 100 });
    }
    return out;
  }

  /* ── Situações parecidas: características do gráfico no momento da decisão ─────────────────────────────────────────
     h1, h4: velas FECHADAS de 1 h e 4 h até à decisão (ascendentes). A mesma conta corre em Python sobre o histórico
     (backtest/similar_build.py): se mudar aqui, muda lá e regenera-se o ficheiro. */
  const FEAT = ['rsi1h', 'rsi4h', 'ret24', 'ret7d', 'pos20', 'vol4', 'atrx', 'div4h'];
  function atrSeries(bars, p = 14) {
    const out = new Array(bars.length).fill(null);
    if (bars.length <= p) return out;
    const tr = bars.map((b, i) => i ? Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)) : b.h - b.l);
    let a = tr.slice(0, p).reduce((x, y) => x + y, 0) / p; out[p - 1] = a;
    for (let i = p; i < tr.length; i++) { a = (a * (p - 1) + tr[i]) / p; out[i] = a; }
    return out;
  }
  const median = xs => { const v = xs.filter(fin).sort((a, b) => a - b); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
  // Divergência no 4h nas últimas 30 velas: mínimo recente (últimas 6) abaixo do anterior (das 24 antes) com RSI mais alto = +1; espelho nos máximos = −1.
  function div4h(h4, r4) {
    const n = h4.length; if (n < 31) return 0;
    const seg = (a, b) => { const out = []; for (let i = n - a; i <= n - b; i++) out.push(i); return out; };
    const old = seg(30, 7), rec = seg(6, 1);
    const lo = ix => ix.reduce((m, i) => (h4[i].l < h4[m].l ? i : m), ix[0]), hi = ix => ix.reduce((m, i) => (h4[i].h > h4[m].h ? i : m), ix[0]);
    const o1 = lo(old), o2 = lo(rec), p1 = hi(old), p2 = hi(rec);
    if (r4[o1] != null && r4[o2] != null && h4[o2].l < h4[o1].l && r4[o2] > r4[o1] + 2) return 1;
    if (r4[p1] != null && r4[p2] != null && h4[p2].h > h4[p1].h && r4[p2] < r4[p1] - 2) return -1;
    return 0;
  }
  function features(h1, h4) {
    if (!h1 || !h4 || h1.length < 200 || h4.length < 60) return null;
    const n = h1.length, m = h4.length, C = h1[n - 1].c;
    const r1 = rsi(h1.map(b => b.c)), r4 = rsi(h4.map(b => b.c));
    const as1 = atrSeries(h1), a1 = as1[n - 1], a4 = atr(h4);
    if (!(a1 > 0) || !(a4 > 0)) return null;
    const w20 = h4.slice(-20), L20 = Math.min(...w20.map(b => b.l)), H20 = Math.max(...w20.map(b => b.h));
    const med30 = median(h4.slice(-31, -1).map(b => b.v)), medA = median(as1.slice(-720));
    return {
      rsi1h: r1[n - 1], rsi4h: r4[m - 1],
      ret24: (C - h1[n - 25].c) / a1, ret7d: (C - h4[Math.max(0, m - 43)].c) / a4,
      pos20: H20 > L20 ? (C - L20) / (H20 - L20) : 0.5,
      vol4: med30 > 0 && h4[m - 1].v > 0 ? Math.log(h4[m - 1].v / med30) : 0,
      atrx: medA > 0 ? Math.log(a1 / medA) : 0,
      div4h: div4h(h4, r4),
    };
  }

  /* Grelha das saídas guardadas por situação: minutos até tocar entrada ± k·ATR(1h), k ∈ SIM_K, nas H horas seguintes
     (H vem no cabeçalho da base: 4 h desde 26/12/2026). Com isso aplica-se a geometria do plano do utilizador (stop e alvo
     em ATR) a cada situação parecida: ganha se o alvo é tocado antes do stop; perde se o stop vem primeiro (ou no mesmo
     passo); senão fecha às H h. */
  const SIM_K = [0.5, 1, 1.5, 2, 3, 4];
  const nearK = x => SIM_K.reduce((b, k, i) => (Math.abs(k - x) < Math.abs(SIM_K[b] - x) ? i : b), 0);
  // rows: [{ zh, up: [minutos|null × 6], dn: [...] }] (zh = fecho às H h − fecho na decisão, em ATR); g: { side, sAtr, tAtr, costR, kScen }
  function simPlanStats(rows, g) {
    const xs = rows || [], s = g.side === 'short' ? -1 : 1, is = nearK(g.sAtr), it = nearK(g.tAtr);
    const ks = SIM_K[is], kt = SIM_K[it], cost = fin(g.costR) ? g.costR : 0;
    const one = (x, sg) => {
      const tgt = sg > 0 ? x.up[it] : x.dn[it], stp = sg > 0 ? x.dn[is] : x.up[is];
      if (stp != null && (tgt == null || stp <= tgt)) return -1 - cost;
      if (tgt != null) return kt / ks - cost;
      return Math.max(-1, Math.min(kt / ks, sg * x.zh / ks)) - cost;
    };
    const R = xs.map(x => one(x, s)), Rr = xs.map(x => (one(x, 1) + one(x, -1)) / 2);
    const mean = a => a.length ? a.reduce((p, q) => p + q, 0) / a.length : null;
    const se = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((p, q) => p + (q - m) ** 2, 0) / (a.length - 1) / a.length); };
    const sc = { alta: 0, lateral: 0, baixa: 0 };
    const kz = fin(g.kScen) ? g.kScen : SCEN_K[AI_HOURS];
    for (const x of xs) sc[x.zh >= kz ? 'alta' : x.zh <= -kz ? 'baixa' : 'lateral']++;
    return { n: xs.length, kStop: ks, kTgt: kt, meanR: mean(R), seR: se(R), win: xs.length ? R.filter(r => r > 0).length / xs.length : null,
      rnd: mean(Rr), scen: Object.fromEntries(Object.entries(sc).map(([k, v]) => [k, xs.length ? v / xs.length : null])) };
  }

  /* Duelo: a referência do acaso. Mesmo stop (em %) e mesmos alvos (em múltiplos de R) que o plano do utilizador, entrada a
     mercado, nos dois sentidos; a média dos dois é o valor esperado de escolher o sentido ao calhas com a mesma geometria. */
  function mirrorPlan(p, ref, side) {
    const e0 = p.type === 'limite' ? p.entry : ref, d = Math.abs(e0 - p.stop) / e0, sg = side === 'long' ? 1 : -1;
    return { side, type: 'mercado', entry: null, stop: ref * (1 - sg * d), be: !!p.be,
      tps: (p.tps || []).map(t => ({ px: ref * (1 + sg * d * Math.abs(t.px - e0) / Math.abs(e0 - p.stop)), frac: t.frac })) };
  }
  function randomBench(bars, p, ref, opts = {}) {
    const L = resolve(bars, mirrorPlan(p, ref, 'long'), opts), S = resolve(bars, mirrorPlan(p, ref, 'short'), opts);
    const R = fin(L.R) && fin(S.R) ? (L.R + S.R) / 2 : null;
    return { R, long: L.R, short: S.R };
  }

  /* ── Tu contra as 3 IAs: comparação emparelhada no mesmo gráfico ───────────────────────────────────────────────────
     Cada trade jogado no simulador manda o mesmo gráfico (às cegas, sem o plano do utilizador) aos 3 modelos. Cada
     análise guarda user_plan.trio_key e, ao ser pontuada, outcome.user_h = o plano do utilizador resolvido nas mesmas
     H horas (fecho a mercado às H h), e outcome.user_h.rnd = o acaso com a mesma geometria (user12 nas antigas, a 12 h;
     só entram as do horizonte h, por omissão o atual, 4 h). Assim compara-se no mesmo
     horizonte e nos mesmos gráficos: diff = R da IA − R do utilizador, gráfico a gráfico.
     "sem trade" da IA vale 0 R; o plano do utilizador que não executa em H h vale 0 R. Ficam de fora os gráficos em
     que o utilizador viu antes a leitura de uma IA (seen_ai), porque aí já não decidiu sozinho. */
  function trioSummary(calls, models, h) {
    models = models || ['opus', 'sonnet', 'haiku']; h = h || AI_HOURS;
    const uOf = c => c.outcome.user_h || c.outcome.user12;
    const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
    const se = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1) / a.length); };
    const rOf = t => !t || t.status === 'sem trade' || t.status === 'sem entrada' || t.status === 'sem execução' || !fin(t.R) ? 0 : t.R;
    const xs = (calls || []).filter(c => c && c.user_plan && c.user_plan.trio_key && !c.user_plan.seen_ai && c.outcome && uOf(c) && fin(c.outcome.brier) && (c.outcome.horizon_h || 12) === h);
    const byKey = new Map();
    for (const c of xs) if (!byKey.has(c.user_plan.trio_key)) byKey.set(c.user_plan.trio_key, uOf(c));
    const U = [...byKey.values()].map(u => rOf(u)), RN = [...byKey.values()].map(u => u.rnd).filter(fin);
    const out = { charts: byKey.size, keys: [...byKey.keys()], user: { n: U.length, meanR: mean(U), seR: se(U) }, rnd: { n: RN.length, meanR: mean(RN) }, models: {} };
    for (const m of models) {
      const ys = xs.filter(c => String(c.model || '').includes(m));
      const A = ys.map(c => rOf(c.outcome.trade)), Uu = ys.map(c => rOf(uOf(c))), D = A.map((a, i) => a - Uu[i]);
      // obrigada a entrar: nos "sem trade" conta o trade que a IA faria se tivesse de entrar (outcome.forced), quando existe
      const fOf = c => (c.outcome.forced && (!c.outcome.trade || c.outcome.trade.status === 'sem trade') ? rOf(c.outcome.forced) : rOf(c.outcome.trade));
      const AF = ys.map(fOf), DF = AF.map((a, i) => a - Uu[i]);
      const s = aiSummary(ys);
      out.models[m] = { n: ys.length, aiR: mean(A), aiSe: se(A), userR: mean(Uu), diff: mean(D), diffSe: se(D),
        forcedN: ys.filter(c => c.outcome.forced && (!c.outcome.trade || c.outcome.trade.status === 'sem trade')).length, aiRf: mean(AF), diffF: mean(DF), diffFSe: se(DF),
        aiBetter: ys.length ? D.filter(d => d > 0).length / ys.length : null, noTrade: ys.filter(c => !c.outcome.trade || c.outcome.trade.status === 'sem trade').length,
        skill: s.skill, gainSe: s.gainSe, brierBase: s.brierBase };
    }
    return out;
  }

  /* O "porquê" do plano, lido pela ferramenta em vez de perguntado (desde 27 dez 2026). Só o que se mede sem opinião:
     bars = velas do tempo gráfico da decisão até ao momento (a última fechada é a decisão), plan = { side, type, entry, stop },
     levels = níveis automáticos [{ px, touches }]. Devolve { tags, ctx }: as etiquetas usam o vocabulário antigo, para que os
     exemplos novos e os antigos se possam comparar; ctx guarda os números de onde saíram. */
  function planContext(bars, plan, levels) {
    const out = { tags: [], ctx: {} };
    if (!bars || bars.length < 60 || !plan || !fin(plan.stop)) return out;
    const last = bars[bars.length - 1], a = atr(bars), long = plan.side === 'long';
    const e0 = plan.type === 'limite' && fin(plan.entry) ? plan.entry : last.c;
    if (!a) return out;
    const ema = (n) => { const k = 2 / (n + 1); let v = bars[0].c; for (const b of bars) v = b.c * k + v * (1 - k); return v; };
    const e20 = ema(20), e50 = ema(50), up = e20 > e50 && last.c > e50, dn = e20 < e50 && last.c < e50;
    const trend = up ? 'alta' : dn ? 'baixa' : 'lateral';
    const favor = (long && up) || (!long && dn), contra = (long && dn) || (!long && up);
    if (favor) out.tags.push('tendência');
    // nível: long com um suporte até 1 ATR abaixo da entrada e o stop por baixo dele (short: o espelho)
    const lv = (levels || []).filter(l => fin(l.px) && (long ? l.px <= e0 + 0.1 * a && l.px >= e0 - a : l.px >= e0 - 0.1 * a && l.px <= e0 + a))
      .sort((x, y) => Math.abs(x.px - e0) - Math.abs(y.px - e0))[0];
    const behind = lv ? (long ? plan.stop < lv.px : plan.stop > lv.px) : false;
    if (lv && behind) out.tags.push(long ? 'suporte' : 'resistência');
    const rs = rsi(bars.map(b => b.c)), r = rs[rs.length - 1];
    if (fin(r) && ((long && r <= 30) || (!long && r >= 70))) out.tags.push('sobrevenda/sobrecompra');
    const vr = volRatio(bars.map(b => b.v)), vx = Math.max(...vr.slice(-3).filter(fin), 0);
    if (vx >= 2) out.tags.push('volume alto');
    const body = Math.abs(last.c - last.o), wick = long ? Math.min(last.o, last.c) - last.l : last.h - Math.max(last.o, last.c);
    if (wick > 0.25 * a && wick >= 2 * body) out.tags.push('rejeição (pavio)');
    out.ctx = { trend, side_vs_trend: favor ? 'a favor' : contra ? 'contra' : 'neutro', lv_px: lv ? lv.px : null, lv_dist_atr: lv ? +(Math.abs(e0 - lv.px) / a).toFixed(2) : null,
      stop_behind_lv: lv ? behind : null, stop_atr: +(Math.abs(e0 - plan.stop) / a).toFixed(2), rsi: fin(r) ? Math.round(r) : null, vol_x: vx ? +vx.toFixed(1) : null };
    return out;
  }

  return { breakdown, findings, TF, TF_LABEL, rsi, volRatio, checkPlan, planContext, resolve, margin, summary, randomTime, atr, brier, scoreScen, aiSummary, SCEN, SCEN_BASE, SCEN_BASES, SCEN_K, AI_HOURS, scenBase,
    volProfile, autoLevels, matchLevels, liqProxy, FEAT, features, atrSeries, SIM_K, simPlanStats, mirrorPlan, randomBench, trioSummary,
    COSTS: { TAKER, MAKER, SLIP, THRU } };
});
