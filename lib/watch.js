/*
 * watch.js — cálculo PURO das watchlists (sem DOM nem rede). Corre no browser
 * (window.AMW) e em Node (require) — testável com `node --test tests/*.test.js`.
 *
 * Conteúdo: variação em janelas de N dias a partir de velas, indicadores diários
 * (EMA, RSI de Wilder, MACD, ATR, volatilidade), suportes/resistências por pivots
 * e uma leitura técnica breve (tendência, momento, volatilidade, níveis).
 * Velas: [{t (segundos UTC, início da vela), o, h, l, c, v}] por ordem ascendente.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AMW = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 86400;
  const fin = x => typeof x === 'number' && isFinite(x);

  /* ── 1. variações ─────────────────────────────────────────────────────── */
  // Preço de referência N dias antes de `anchor` (segundos): fecho da última vela que começou
  // até anchor − N dias. Ações (velas diárias, anchor = início da última sessão): 1D = fecho anterior,
  // 7D = fecho da mesma sessão há uma semana. Cripto (velas de 4h, anchor = agora): janela móvel de N×24h.
  function refClose(c, nDays, anchor) {
    const lim = anchor - nDays * DAY;
    let lo = 0, hi = c.length - 1, i = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= lim) { i = m; lo = m + 1; } else hi = m - 1; }
    return i >= 0 && i < c.length - 1 && fin(c[i].c) && c[i].c > 0 ? c[i].c : null;
  }
  function changes(c, anchor, days = [1, 7, 30]) {
    const out = { last: null };
    if (!c || !c.length) { days.forEach(d => { out['d' + d] = null; }); return out; }
    const last = c[c.length - 1].c; out.last = last;
    if (anchor == null) anchor = c[c.length - 1].t;
    days.forEach(d => { const r = refClose(c, d, anchor); out['d' + d] = r ? (last / r - 1) * 100 : null; });
    return out;
  }
  // série para sparkline: fechos dos últimos `nDays` dias, reduzida a no máximo `max` pontos
  function spark(c, nDays, anchor, max = 60) {
    if (!c || !c.length) return [];
    if (anchor == null) anchor = c[c.length - 1].t;
    const from = anchor - nDays * DAY;
    let s = c.filter(x => x.t >= from).map(x => x.c);
    if (s.length > max) { const k = s.length / max, o = []; for (let i = 0; i < max - 1; i++) o.push(s[Math.floor(i * k)]); o.push(s[s.length - 1]); s = o; }
    return s;
  }

  /* ── 2. indicadores ───────────────────────────────────────────────────── */
  const emaArr = (v, n) => { const o = Array(v.length).fill(null); if (v.length < n) return o; const k = 2 / (n + 1); let e = 0; for (let i = 0; i < n; i++) e += v[i]; e /= n; o[n - 1] = e; for (let i = n; i < v.length; i++) { e = v[i] * k + e * (1 - k); o[i] = e; } return o; };
  function rsiArr(v, n = 14) {
    const o = Array(v.length).fill(null); if (v.length <= n) return o;
    let g = 0, l = 0; for (let i = 1; i <= n; i++) { const d = v[i] - v[i - 1]; if (d >= 0) g += d; else l -= d; } g /= n; l /= n;
    o[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (let i = n + 1; i < v.length; i++) { const d = v[i] - v[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
    return o;
  }
  function macdArr(v, f = 12, s = 26, sg = 9) {
    const ef = emaArr(v, f), es = emaArr(v, s), macd = v.map((_, i) => ef[i] != null && es[i] != null ? ef[i] - es[i] : null);
    const first = macd.findIndex(x => x != null), signal = Array(v.length).fill(null);
    if (first >= 0) { const sig = emaArr(macd.slice(first), sg); sig.forEach((x, i) => { signal[first + i] = x; }); }
    return { macd, signal, hist: macd.map((x, i) => x != null && signal[i] != null ? x - signal[i] : null) };
  }
  function atr(c, n = 14) {          // ATR de Wilder (último valor)
    if (c.length <= n) return null;
    const tr = i => Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
    let a = 0; for (let i = 1; i <= n; i++) a += tr(i); a /= n;
    for (let i = n + 1; i < c.length; i++) a = (a * (n - 1) + tr(i)) / n;
    return a;
  }
  // volatilidade anualizada (desvio-padrão dos retornos logarítmicos dos últimos n dias)
  function volAnn(v, n = 30, perYear = 365) {
    if (v.length < n + 1) return null;
    const r = []; for (let i = v.length - n; i < v.length; i++) if (v[i] > 0 && v[i - 1] > 0) r.push(Math.log(v[i] / v[i - 1]));
    if (r.length < 2) return null;
    const m = r.reduce((a, x) => a + x, 0) / r.length, sd = Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (r.length - 1));
    return sd * Math.sqrt(perYear) * 100;
  }

  /* ── 3. suportes e resistências ───────────────────────────────────────── */
  // pivots de k velas de cada lado; níveis próximos (dentro de `tol`) fundem-se e ganham força (toques)
  function levels(c, { look = 180, k = 3, tol = 0.015 } = {}) {
    const s = c.slice(-look), piv = [];
    for (let i = k; i < s.length - k; i++) {
      let hi = true, lo = true;
      for (let j = i - k; j <= i + k; j++) { if (j === i) continue; if (s[j].h >= s[i].h) hi = false; if (s[j].l <= s[i].l) lo = false; }
      if (hi) piv.push({ p: s[i].h, t: s[i].t }); if (lo) piv.push({ p: s[i].l, t: s[i].t });
    }
    piv.sort((a, b) => a.p - b.p);
    const cl = [];
    piv.forEach(x => { const g = cl[cl.length - 1]; if (g && x.p / g.p - 1 <= tol) { g.sum += x.p; g.n++; g.p = g.sum / g.n; g.t = Math.max(g.t, x.t); } else cl.push({ p: x.p, sum: x.p, n: 1, t: x.t }); });
    const last = c.length ? c[c.length - 1].c : 0;
    const sup = cl.filter(x => x.p < last * (1 - 0.003)).sort((a, b) => b.p - a.p).slice(0, 2).map(x => ({ p: x.p, n: x.n }));
    const res = cl.filter(x => x.p > last * (1 + 0.003)).sort((a, b) => a.p - b.p).slice(0, 2).map(x => ({ p: x.p, n: x.n }));
    return { sup, res };
  }

  /* ── 4. leitura técnica breve ─────────────────────────────────────────── */
  // c: velas DIÁRIAS; opt.perYear: 365 (cripto) ou 252 (ações). Devolve números + frases + viés (-1..1).
  function analyze(c, opt = {}) {
    const perYear = opt.perYear || 365;
    if (!c || c.length < 30) return null;
    const v = c.map(x => x.c), n = v.length, last = v[n - 1];
    const e20 = emaArr(v, 20), e50 = emaArr(v, 50), e200 = emaArr(v, 200);
    const E20 = e20[n - 1], E50 = e50[n - 1], E200 = e200[n - 1];
    const rsi = rsiArr(v)[n - 1], md = macdArr(v);
    const mLast = md.macd[n - 1], sLast = md.signal[n - 1];
    let cross = null;                                       // cruzamento MACD/sinal nas últimas 5 velas
    for (let i = n - 1; i >= Math.max(1, n - 5); i--) {
      const a = md.hist[i], b = md.hist[i - 1]; if (a == null || b == null) break;
      if (a > 0 && b <= 0) { cross = { up: true, ago: n - 1 - i }; break; }
      if (a < 0 && b >= 0) { cross = { up: false, ago: n - 1 - i }; break; }
    }
    const a14 = atr(c), atrPct = a14 != null && last > 0 ? a14 / last * 100 : null;
    const vol = volAnn(v, 30, perYear);
    const yr = c.slice(-Math.min(n, perYear === 252 ? 252 : 365));
    const hi = Math.max(...yr.map(x => x.h)), lo = Math.min(...yr.map(x => x.l));
    const fromHi = hi > 0 ? (last / hi - 1) * 100 : null, fromLo = lo > 0 ? (last / lo - 1) * 100 : null;
    const rangePos = hi > lo ? (last - lo) / (hi - lo) * 100 : null;
    const slope50 = E50 != null && e50[n - 11] != null ? (E50 / e50[n - 11] - 1) * 100 : null;
    const vAvg = (a, b) => { const s = c.slice(a, b).map(x => x.v).filter(x => x > 0); return s.length ? s.reduce((p, x) => p + x, 0) / s.length : null; };
    const v5 = vAvg(-6, -1), v30 = vAvg(-31, -1), volRatio = v5 && v30 ? v5 / v30 : null;   // exclui a vela de hoje (incompleta)
    const lv = levels(c);

    // pontuação: tendência (até ±3) + momento (até ±2)
    let trend = 0;
    if (E20 != null) trend += last > E20 ? 1 : -1;
    if (E50 != null) trend += last > E50 ? 1 : -1;
    if (E200 != null) trend += last > E200 ? 1 : -1; else if (slope50 != null) trend += slope50 > 0 ? 1 : -1;
    let mom = 0;
    if (mLast != null && sLast != null) mom += mLast > sLast ? 1 : -1;
    if (rsi != null) mom += rsi >= 55 ? 1 : rsi <= 45 ? -1 : 0;
    const score = (trend + mom) / 5;
    const bias = score >= 0.4 ? 'altista' : score <= -0.4 ? 'baixista' : 'neutro';

    const pts = [];
    const f1 = x => (Math.round(x * 10) / 10).toString().replace('.', ',');
    // tendência
    if (E50 != null && E200 != null) {
      if (last > E50 && E50 > E200) pts.push({ k: 'trend', s: 1, t: 'Tendência de alta: preço acima das médias de 50 e 200 dias, com a de 50 acima da de 200.' });
      else if (last < E50 && E50 < E200) pts.push({ k: 'trend', s: -1, t: 'Tendência de baixa: preço abaixo das médias de 50 e 200 dias, com a de 50 abaixo da de 200.' });
      else if (last > E200) pts.push({ k: 'trend', s: 0, t: `Acima da média de 200 dias (tendência longa positiva), mas ${last > E50 ? 'com a de 50 ainda abaixo da de 200' : 'abaixo da de 50 dias: correção dentro da tendência'}.` });
      else pts.push({ k: 'trend', s: 0, t: `Abaixo da média de 200 dias (tendência longa negativa), ${last > E50 ? 'mas a recuperar acima da de 50 dias' : 'sem sinais claros de recuperação'}.` });
    } else if (E50 != null) {
      pts.push({ k: 'trend', s: last > E50 ? 1 : -1, t: `Preço ${last > E50 ? 'acima' : 'abaixo'} da média de 50 dias${slope50 != null ? `, que está ${slope50 > 0.5 ? 'a subir' : slope50 < -0.5 ? 'a descer' : 'lateral'}` : ''} (histórico curto para a de 200).` });
    }
    if (E20 != null) {
      const d20 = (last / E20 - 1) * 100;
      if (Math.abs(d20) > 8) pts.push({ k: 'ext', s: 0, t: `Esticado: ${f1(Math.abs(d20))}% ${d20 > 0 ? 'acima' : 'abaixo'} da média de 20 dias — movimentos assim costumam aliviar ou consolidar.` });
    }
    // momento
    if (rsi != null) {
      const r = Math.round(rsi);
      if (rsi >= 70) pts.push({ k: 'rsi', s: 0, t: `RSI ${r}: sobrecomprado. Momento forte, mas risco de pausa ou recuo a curto prazo.` });
      else if (rsi <= 30) pts.push({ k: 'rsi', s: 0, t: `RSI ${r}: sobrevendido. Pressão vendedora forte; possível ressalto técnico, sem confirmar reversão.` });
      else pts.push({ k: 'rsi', s: rsi >= 55 ? 1 : rsi <= 45 ? -1 : 0, t: `RSI ${r}: momento ${rsi >= 55 ? 'positivo' : rsi <= 45 ? 'negativo' : 'neutro'}.` });
    }
    if (cross) pts.push({ k: 'macd', s: cross.up ? 1 : -1, t: `MACD cruzou ${cross.up ? 'acima' : 'abaixo'} da linha de sinal ${cross.ago === 0 ? 'hoje' : cross.ago === 1 ? 'ontem' : `há ${cross.ago} dias`} — sinal ${cross.up ? 'de compra' : 'de venda'} de curto prazo.` });
    else if (mLast != null && sLast != null) pts.push({ k: 'macd', s: mLast > sLast ? 1 : -1, t: `MACD ${mLast > sLast ? 'acima' : 'abaixo'} da linha de sinal${mLast > 0 === mLast > sLast ? (mLast > 0 ? ' e em terreno positivo' : ' e em terreno negativo') : ''}.` });
    // posição no intervalo anual
    if (fromHi != null && rangePos != null) {
      const span = yr.length >= 250 ? '52 semanas' : `${yr.length} dias`;
      if (fromHi > -3) pts.push({ k: 'range', s: 1, t: `Junto ao máximo de ${span} (${f1(Math.abs(fromHi))}% abaixo).` });
      else if (fromLo != null && fromLo < 5) pts.push({ k: 'range', s: -1, t: `Junto ao mínimo de ${span} (${f1(fromLo)}% acima).` });
      else pts.push({ k: 'range', s: 0, t: `${f1(Math.abs(fromHi))}% abaixo do máximo de ${span}; a ${Math.round(rangePos)}% do intervalo mín–máx.` });
    }
    // volatilidade e volume
    if (atrPct != null) pts.push({ k: 'vol', s: 0, t: `Amplitude média diária (ATR 14) de ${f1(atrPct)}%${vol != null ? `; volatilidade anualizada ${Math.round(vol)}%` : ''}.` });
    if (volRatio != null && (volRatio > 1.4 || volRatio < 0.7)) pts.push({ k: 'volume', s: 0, t: `Volume dos últimos 5 dias ${volRatio > 1 ? `${f1(volRatio)}× acima` : `${Math.round((1 - volRatio) * 100)}% abaixo`} da média de 30 dias${volRatio > 1 ? ' — interesse a aumentar' : ' — movimento com pouca convicção'}.` });

    return { last, ema20: E20, ema50: E50, ema200: E200, rsi, macd: mLast, signal: sLast, cross, atrPct, vol, hi, lo, fromHi, fromLo, rangePos, slope50, volRatio,
      sup: lv.sup, res: lv.res, trend, mom, score, bias, points: pts, bars: n };
  }

  return { refClose, changes, spark, emaArr, rsiArr, macdArr, atr, volAnn, levels, analyze };
});
