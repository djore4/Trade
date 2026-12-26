/*
 * summary.js — resumo do portefólio, PURO (sem DOM nem rede). Corre no browser (window.AMSUM), em Node (require,
 * testável com `node --test tests/*.test.js`) e no servidor (cópia igual em supabase/functions/_shared/summary.js,
 * usada pela função am-widget que alimenta o widget Android).
 *
 * Segue as mesmas regras do buildModel do index.html (separador Portefólio):
 *  - T212: valor normalizado ao valor oficial da conta; com walletImpact usa o custo/valor oficiais da posição;
 *    o "investido" é o oficial da conta (comissões/câmbio) + perdas realizadas de vendas fechadas (REALIZED) + cash livre.
 *  - Bybit: valor = equity da conta, investido = saldo da carteira; na alocação por ativo cada posição vale a sua
 *    margem + PnL e o colateral não usado como margem aparece como "USDT livre".
 *  - PPR: unidades × valor da unidade (sem valor: assume o investido).
 *  - 24h: variação das posições com histórico de preços (ações: valor da posição; futuros: PnL do dia).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AMSUM = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const n = v => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

  // Vendas fechadas cujo resultado realizado (T212: câmbio e comissões incluídos) entra no investido do total,
  // para a perda não desaparecer do "vs investido" quando a posição sai da carteira. since = abertura do ciclo.
  const REALIZED = [{ ticker: 'MSTR_US_EQ', since: '2026-10-21T00:00:00Z' }];

  // Ticker T212 → símbolo Yahoo (para o histórico de preços)
  const SFX = { d: '.DE', l: '.L', p: '.PA', a: '.AS', m: '.MI' };
  const cleanTicker = t => { let s = String(t || '?').split('_')[0]; if (/^[A-Z0-9]{2,}[a-z]$/.test(s)) s = s.slice(0, -1); return s; };
  function yahooSym(ticker, short) {
    if (/_US_EQ$/.test(ticker)) return short || ticker.split('_')[0];
    const m = ticker.match(/^(.*?)([a-z]?)_EQ$/);
    return (short || cleanTicker(ticker)) + (m && SFX[m[2]] || '');
  }
  const T_GUESS = t => /_US_EQ$/.test(t) ? 'USD' : /d_EQ$/.test(t) ? 'EUR' : /l_EQ$/.test(t) ? 'GBX' : null;
  const coinOf = sym => String(sym || '').replace(/(USDT|USDC|PERP|USD)$/, '');

  // preço no instante t a partir de velas [{t,o,c}] ascendentes: abertura da vela que começa em t, senão o último fecho
  function priceAt(c, t) {
    if (!c || !c.length) return null;
    let lo = 0, hi = c.length - 1, i = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (c[mid].t <= t) { i = mid; lo = mid + 1; } else hi = mid - 1; }
    if (i < 0) return c[0].o;
    return t === c[i].t ? c[i].o : c[i].c;
  }

  // PnL de futuros entre dois preços, em USD (lineares: size em moedas; inversos: size em contratos de 1 USD)
  const isInverse = sym => !!sym && !/(USDT|USDC|PERP)$/.test(sym) && !sym.includes('-');
  function futPnlUsd(f, pA, pB) {
    if (!f || !Number.isFinite(f.size) || !Number.isFinite(pA) || !Number.isFinite(pB) || pA <= 0 || pB <= 0) return null;
    if (Math.abs(pB / pA - 1) > 0.5) return null;
    const dir = f.long ? 1 : -1;
    return isInverse(f.symbol) ? dir * f.size * (pB / pA - 1) : dir * f.size * (pB - pA);
  }

  /**
   * in: { fx: {eurusd, eurgbp}, t212: {positions, account, instruments} | null, bybit: {wallet, positions} | null,
   *       ppr: [fundos], realized: [{pnl, ccy}], p24: { 't:<ticker>' | 'f:<símbolo>': preço há 24 h } }
   * Devolve tudo em EUR: { value, cost, pnl, pct, breakeven, d24: {amt, pct, partial} | null, alloc: [...], fxMissing }
   */
  // posições normalizadas em EUR (T212, Bybit, PPR) + ajustes do investido — base de build() e de history()
  function model(input) {
    const fx = input.fx || {};
    const toEur = c => {
      c = String(c || '').toUpperCase();
      if (c === 'EUR') return 1;
      if (c === 'USD' || c === 'USDT' || c === 'USDC') return fx.eurusd ? 1 / fx.eurusd : null;
      if (c === 'GBP') return fx.eurgbp ? 1 / fx.eurgbp : null;
      if (c === 'GBX') return fx.eurgbp ? 0.01 / fx.eurgbp : null;
      return null;
    };
    const conv = (a, from, to = 'EUR') => { const f = toEur(from), t = toEur(to); return f == null || t == null ? null : a * f / t; };
    const H = [], fut = []; let adj = 0, fxMissing = false, bybit = null;

    // Trading 212
    const t = input.t212;
    if (t && Array.isArray(t.positions)) {
      const acct = t.account || null, instr = t.instruments || {}, ac = (acct && acct.currency) || 'EUR';
      const wiOk = w => !!w && w.cost > 0 && w.value > 0 && (!w.ccy || w.ccy === ac);
      const rows = t.positions.map(p => {
        const ins = instr[p.ticker] || {}, ccy = ins.currencyCode || T_GUESS(p.ticker) || ac;
        const qty = n(p.quantity), px = n(p.currentPrice), vAc = conv(qty * px, ccy, ac);
        if (vAc == null) fxMissing = true;
        return { p, ins, ccy, qty, px, vAc, pnlAc: n(p.ppl), wi: wiOk(p.wi) ? p.wi : null };
      });
      const sum = rows.reduce((a, r) => a + (r.vAc || 0), 0), real = acct && acct.value > 0 ? acct.value : null;
      const k = real && sum > 0 ? real / sum : 1;
      let tCost = 0;
      rows.forEach(r => {
        if (r.vAc == null && !r.wi) return;
        const vAc = r.wi ? r.wi.value : r.vAc * k, cAc = r.wi ? r.wi.cost : vAc - r.pnlAc;
        const v = conv(vAc, ac), c = conv(cAc, ac);
        if (v == null) { fxMissing = true; return; }
        const type = String(r.ins.type || '').toUpperCase();
        H.push({ id: 't:' + r.p.ticker, kind: 't212', label: String(r.ins.shortName || cleanTicker(r.p.ticker)).replace(/\s*\(Prime\)/gi, '').trim(),
          cat: type === 'ETF' ? 'ETFs' : (type === 'STOCK' || !type) ? 'Ações' : 'Outros', qty: r.qty, price: r.px, pxCcy: r.ccy,
          ysym: yahooSym(r.p.ticker, r.ins.shortName), value: v, cost: c });
        tCost += c;
      });
      if (acct && acct.invested > 0) { const inv = conv(acct.invested, ac); if (inv != null) adj = inv - tCost; }
      (input.realized || []).forEach(x => { const c = x && x.pnl ? conv(-n(x.pnl), x.ccy || ac) : null; if (c != null) adj += c; });
      const free = acct ? n(acct.free) : 0;
      if (free > 0.005) { const v = conv(free, ac); if (v != null) H.push({ id: 't:cash', kind: 'cash', label: 'Cash', cat: 'Cash', value: v, cost: v }); }
    }

    // Bybit (futuros)
    const b = input.bybit;
    if (b && b.wallet) {
      const w = b.wallet, equity = n(w.totalEquity), wallet = n(w.totalWalletBalance), upl = n(w.totalPerpUPL);
      (b.positions || []).filter(p => n(p.size) > 0).forEach(p => fut.push({
        symbol: String(p.symbol), coin: coinOf(p.symbol), long: p.side === 'Buy', size: n(p.size), mark: n(p.markPrice),
        im: n(p.positionIM), upl: n(p.unrealisedPnl), notional: n(p.positionValue), liq: n(p.liqPrice) }));
      const v = conv(equity, 'USD'), c = conv(wallet, 'USD');
      if (v != null) {
        H.push({ id: 'b:eq', kind: 'bybit', label: fut.length === 1 ? fut[0].coin : 'Futuros', cat: 'Cripto', value: v, cost: c, qty: fut.length === 1 ? fut[0].size : undefined });
        bybit = { equityUsd: equity, value: v, upl: conv(upl, 'USD') };
      } else fxMissing = true;
    }

    // PPR
    (input.ppr || []).forEach(f => {
      const buys = f.buys || [], units = buys.reduce((a, x) => a + n(x.units), 0), inv = buys.reduce((a, x) => a + n(x.amt), 0);
      if (units <= 0 && inv <= 0) return;
      const value = f.price && n(f.price.v) > 0 ? units * n(f.price.v) : inv;
      H.push({ id: 'p:' + f.id, kind: 'ppr', label: String(f.name || 'PPR'), cat: 'PPR', qty: units, value, cost: inv });
    });

    return { H, fut, bybit, adj, fxMissing, conv };
  }

  function build(input) {
    const p24 = input.p24 || {}, m = model(input), H = m.H, fut = m.fut, bybit = m.bybit, adj = m.adj, fxMissing = m.fxMissing, conv = m.conv;

    // 24h por posição (moeda EUR): ações = variação do valor da posição; futuros = PnL do dia
    const d24 = new Map(), now = Date.now();
    H.forEach(h => {
      if (h.kind === 't212') { const p0 = p24['t:' + h.id.slice(2)]; if (p0 > 0 && h.price > 0) d24.set(h.id, h.value * (1 - p0 / h.price)); }
      else if (h.kind === 'cash') d24.set(h.id, 0);
    });
    const fd = fut.map(f => { const u = futPnlUsd(f, p24['f:' + f.symbol], f.mark); return u == null ? null : conv(u, 'USD'); });
    fut.forEach((f, i) => { if (fd[i] != null) d24.set('bf:' + f.symbol, fd[i]); });
    if (fut.length && fd.every(x => x != null)) { d24.set('b:eq', fd.reduce((a, x) => a + x, 0)); d24.set('bf:free', 0); }

    // alocação por ativo, com a equity Bybit repartida pelas posições (+ USDT livre)
    const parts = h => {
      if (h.kind !== 'bybit' || !fut.length || !bybit) return [h];
      const r = bybit.equityUsd > 0 ? h.value / bybit.equityUsd : 0;
      const w = fut.map(f => Math.max(0, f.im + f.upl)), W = w.reduce((a, x) => a + x, 0);
      const k = W > bybit.equityUsd && W > 0 ? bybit.equityUsd / W : 1;
      const freeUsd = Math.max(0, bybit.equityUsd - W * k), free = freeUsd * r;
      if (fut.length < 2 && free < Math.max(1, h.value * 0.005)) return [h];
      const out = fut.map((f, i) => { const value = w[i] * k * r; return { ...h, id: 'bf:' + f.symbol, label: f.coin, qty: f.size, value, cost: value - f.upl * r }; });
      if (free >= 0.5) out.push({ ...h, id: 'bf:free', label: 'USDT livre', free: true, qty: freeUsd, value: free, cost: free });
      return out;
    };
    const groups = new Map();
    H.flatMap(parts).forEach(h => {
      if (h.value <= 0) return;
      const key = h.kind === 'bybit' && !h.free ? h.label + ' (fut.)' : h.label;
      const g = groups.get(key) || { label: key, cat: h.cat, value: 0, hs: [] }; g.value += h.value; g.hs.push(h); groups.set(key, g);
    });
    // pprZero (total do portefólio): o PPR entra na base com variação 0, senão a % do total fica inflacionada.
    // Num grupo só de PPR não há variação a mostrar (null). PPR nunca conta como dado em falta.
    const chg = (hs, pprZero) => {
      const has = h => d24.has(h.id) || (pprZero && h.kind === 'ppr');
      const known = hs.filter(has); if (!known.length || !known.some(h => d24.has(h.id))) return null;
      const val = known.reduce((a, h) => a + h.value, 0), d = known.reduce((a, h) => a + (d24.get(h.id) || 0), 0), prior = val - d;
      return prior > 0 ? { amt: d, pct: d / prior * 100, partial: known.length < hs.filter(h => pprZero || h.kind !== 'ppr').length } : null;
    };
    const value = H.reduce((a, h) => a + h.value, 0), cost = H.reduce((a, h) => a + h.cost, 0) + adj, pnl = value - cost;
    const alloc = [...groups.values()].sort((a, b) => b.value - a.value).map(g => {
      const c = chg(g.hs);
      return { label: g.label, cat: g.cat, value: g.value, w: value > 0 ? g.value / value * 100 : 0, d24: c ? c.amt : null, d24pct: c ? c.pct : null };
    });
    return {
      value, cost, pnl, pct: cost > 0 ? pnl / cost * 100 : 0, breakeven: pnl < 0 && value > 0 ? (cost / value - 1) * 100 : null,
      d24: chg(H, true), alloc, fxMissing, at: now,
      futures: fut.map(f => ({ symbol: f.symbol, long: f.long, liqDist: f.liq > 0 && f.mark > 0 ? Math.abs(f.mark - f.liq) / f.mark * 100 : null })),
    };
  }

  // Evolução do portefólio por período, como o gráfico "Evolução" da app (loadPfHistory no index.html): reconstruída
  // a partir das velas de mercado das posições atuais; assume que as posições de hoje já existiam em todo o período.
  // yi/yr = velas Yahoo (ações, câmbio); by/lim = velas Bybit (futuros).
  const RANGES = {
    '24h': { step: 900, win: 86400, yi: '15m', yr: '5d', by: '15', lim: 110 },
    '1w': { step: 3600, win: 604800, yi: '60m', yr: '3mo', by: '60', lim: 180 },
    '1m': { step: 14400, win: 2592000, yi: '60m', yr: '3mo', by: '240', lim: 200 },
    '6m': { step: 86400, win: 15552000, yi: '1d', yr: '1y', by: 'D', lim: 200 },
  };
  /**
   * cands: { 's:<ticker T212>': velas, 'f:<símbolo>': velas, 'fx:usd': EURUSD, 'fx:gbp': EURGBP } desse período ([{t,o,c}], t em s)
   * Devolve { t0, step, now, v: [valores em EUR, um por passo + agora], missing } ou null se não houver nenhum histórico.
   */
  function history(input, cands, range, now) {
    const R = RANGES[range]; if (!R) return null;
    const m = model(input), fx = input.fx || {};
    now = now || Math.floor(Date.now() / 1000);
    const t0 = Math.floor((now - R.win) / R.step) * R.step, times = [];
    for (let t = t0; t < now; t += R.step) times.push(t);
    times.push(now);
    const fn = c => c && c.length ? (t => priceAt(c, t)) : null;
    const fU = fn(cands['fx:usd']), fG = fn(cands['fx:gbp']);
    const toEurT = (c, t) => {
      c = String(c || '').toUpperCase();
      if (c === 'EUR') return 1;
      if (c === 'USD' || c === 'USDT' || c === 'USDC') { const v = fU ? fU(t) : fx.eurusd; return v ? 1 / v : null; }
      if (c === 'GBP' || c === 'GBX') { const v = fG ? fG(t) : fx.eurgbp; return v ? (c === 'GBX' ? 0.01 : 1) / v : null; }
      return null;
    };
    const rate = (c, t) => toEurT(c, t) || 1;
    const v = times.map(() => 0); let missing = 0, series = 0;
    m.H.forEach(h => {
      if (h.kind === 't212') {
        const P = fn(cands['s:' + h.id.slice(2)]); if (P) series++; else missing++;
        const r0 = rate(h.pxCcy, now), p0 = P ? P(now) : 1;
        times.forEach((t, i) => { v[i] += h.value * (P && p0 ? P(t) / p0 : 1) * (rate(h.pxCcy, t) / r0); });
      } else if (h.kind === 'bybit') {
        const eq0 = m.bybit.equityUsd, u0 = rate('USD', now);
        const fs = m.fut.map(f => { const P = fn(cands['f:' + f.symbol]); if (P) series++; else missing++; return { f, P, p0: P ? P(now) : 0 }; });
        times.forEach((t, i) => {
          const eq = Math.max(0, eq0 + fs.reduce((a, x) => a + (x.P ? futPnlUsd(x.f, x.p0, x.P(t)) || 0 : 0), 0));
          v[i] += h.value * (eq0 > 0 ? eq / eq0 : 0) * (rate('USD', t) / u0);
        });
      } else times.forEach((t, i) => { v[i] += h.value; });
    });
    if (!series && missing) return null;   // nenhuma série de preços: não desenhar uma linha plana a fingir
    return { t0, step: R.step, now, v: v.map(x => Math.round(x * 100) / 100), missing };
  }

  return { build, history, RANGES, REALIZED, yahooSym, cleanTicker, priceAt, futPnlUsd, isInverse };
});
