/*
 * spot.js — moedas spot da conta Bybit, PURO (sem DOM nem rede). Browser: window.AMC; Node: require; servidor: cópia igual em
 * supabase/functions/_shared/spot.js (usada por get-bybit-wallet para apurar o custo).
 *
 *  spotHoldings(wallet)       moedas não estáveis da carteira: [{ coin, qty, px, usd }] (USD). O que sobra da equity é USDT/futuros.
 *  spotCost(execs, coin, qty) custo da posição ATUAL: desfaz as execuções da mais recente para a mais antiga até a quantidade chegar
 *                             a zero e refaz o custo médio desde aí. { cost (USD da parte conhecida), known (0..1), complete }
 *  valued(h, c)               junta os dois: { ...h, costUsd, avg, known }. A parte sem compra conhecida (depósito, Convert, histórico
 *                             antigo) conta pelo valor atual, ou seja, com resultado 0: nunca inventa lucro nem perda.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AMC = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const n = v => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  const USD = ['USDT', 'USDC', 'USDE', 'FDUSD', 'DAI', 'USD1', 'USDTB', 'PYUSD', 'TUSD', 'USD'];
  const STABLE = new Set([...USD, 'EUR', 'EURC', 'GBP', 'BRL', 'TRY', 'PLN']);   // dinheiro, não posições
  const MIN_USD = 1;

  function spotHoldings(w) {
    return ((w && w.coin) || []).map(c => {
      const eq = n(c.equity), qty = n(c.walletBalance) - n(c.spotBorrow), px = eq > 0 ? n(c.usdValue) / eq : 0;
      return { coin: String(c.coin || '').toUpperCase(), qty, px, usd: qty * px };
    }).filter(h => h.coin && !STABLE.has(h.coin) && h.qty > 0 && h.usd >= MIN_USD).sort((a, b) => b.usd - a.usd);
  }

  // execução relativa a `coin`: { d: variação da quantidade, usd: valor pago/recebido (null se o par não é em dólares) }
  function parse(e, coin) {
    const sym = String(e.symbol || '').toUpperCase();
    if (e.execType && e.execType !== 'Trade') return null;
    const quote = sym.startsWith(coin) ? sym.slice(coin.length) : '';
    if (!quote || !(USD.includes(quote) || STABLE.has(quote) || quote === 'BTC' || quote === 'ETH')) return null;
    const q = n(e.execQty), v = n(e.execValue) || q * n(e.execPrice), fee = n(e.execFee), fc = String(e.feeCurrency || '').toUpperCase();
    if (!(q > 0)) return null;
    const buy = e.side === 'Buy', feeBase = fc === coin ? fee : 0, feeQuote = fc === quote ? fee : 0;
    return { t: n(e.execTime), d: (buy ? q : -q) - feeBase, usd: USD.includes(quote) ? v + (buy ? feeQuote : -feeQuote) : null };
  }

  function spotCost(execs, coin, qty) {
    const tol = qty * 0.005, L = (execs || []).map(e => parse(e, coin)).filter(Boolean).sort((a, b) => b.t - a.t), cyc = [];
    let rem = qty, complete = false;
    for (const x of L) {
      cyc.push(x); rem -= x.d;
      if (rem <= tol) { complete = true; break; }
    }
    let q = complete ? 0 : rem, known = 0, cost = 0;           // saldo de partida sem compra conhecida
    for (const x of cyc.reverse()) {
      if (x.d > 0) { q += x.d; if (x.usd != null) { known += x.d; cost += x.usd; } }
      else if (q > 0) { const k = Math.max(0, 1 + x.d / q); q += x.d; known *= k; cost *= k; }   // venda: sai ao custo médio
    }
    const share = q > 0 ? Math.min(1, known / q) : 0;
    return { cost: known > 0 ? cost : 0, known: share > 0.995 ? 1 : share, complete };
  }

  function valued(h, c) {
    const known = c ? Math.max(0, Math.min(1, n(c.known))) : 0, cost = known > 0 ? n(c.cost) : 0;
    return { ...h, known, costUsd: cost + (1 - known) * h.usd, avg: known > 0 && h.qty > 0 ? cost / (h.qty * known) : 0 };
  }

  return { spotHoldings, spotCost, valued, MIN_USD };
});
