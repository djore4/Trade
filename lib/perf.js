/*
 * perf.js — cálculo PURO do Asset Manager (sem DOM nem rede). Corre no browser
 * (window.AMP) e em Node (require) — por isso é testável: `node --test tests/*.test.js`.
 *
 * Conteúdo: beta/volatilidade vs BTC, distância à liquidação, carry de funding,
 * capital líquido por fonte e PnL de futuros (lineares e inversos).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AMP = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const fin = x => typeof x === 'number' && isFinite(x);

  /* ── beta / volatilidade vs BTC ────────────────────────── */
  const dayKey = t => Math.floor(t / 86400);
  function dailyReturns(candles) {
    const m = new Map();
    (candles || []).forEach(c => { if (fin(c.t) && fin(c.c) && c.c > 0) m.set(dayKey(c.t), c.c); });
    const keys = [...m.keys()].sort((a, b) => a - b), out = new Map();
    for (let i = 1; i < keys.length; i++) if (keys[i] === keys[i - 1] + 1) out.set(keys[i], Math.log(m.get(keys[i]) / m.get(keys[i - 1])));
    return out;
  }
  // beta = cov(a,b)/var(b) sobre dias comuns; sigmaD = desvio-padrão diário do ativo (retorno simples aprox.)
  function betaSigma(assetCandles, benchCandles, minN = 20) {
    const ra = dailyReturns(assetCandles), rb = dailyReturns(benchCandles);
    const xs = [], ys = [];
    ra.forEach((v, k) => { if (rb.has(k)) { xs.push(v); ys.push(rb.get(k)); } });
    const all = [...ra.values()];
    const sd = a => { if (a.length < 2) return null; const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
    const sigmaD = sd(all);
    if (xs.length < minN) return { beta: null, corr: null, sigmaD, n: xs.length };
    const mx = xs.reduce((s, x) => s + x, 0) / xs.length, my = ys.reduce((s, x) => s + x, 0) / ys.length;
    let cov = 0, vx = 0, vy = 0;
    for (let i = 0; i < xs.length; i++) { cov += (xs[i] - mx) * (ys[i] - my); vx += (xs[i] - mx) ** 2; vy += (ys[i] - my) ** 2; }
    return { beta: vy > 0 ? cov / vy : null, corr: vx > 0 && vy > 0 ? cov / Math.sqrt(vx * vy) : null, sigmaD, n: xs.length };
  }

  // que movimento do BTC liquida a posição? (null se beta fraco ou direção impossível)
  function btcMoveToLiquidate(pos, beta) {
    if (!fin(beta) || Math.abs(beta) < 0.15 || !(pos.liq > 0) || !(pos.mark > 0)) return null;
    const assetMove = (pos.liq / pos.mark - 1) * 100;
    const m = assetMove / beta;
    return fin(m) ? m : null;
  }
  // distância à liquidação medida em "dias de volatilidade" (distPct / σ diário em %)
  function liqSigmas(distPct, sigmaD) { return fin(distPct) && fin(sigmaD) && sigmaD > 0 ? distPct / (sigmaD * 100) : null; }

  // funding: rate por intervalo (fração, ex. 0.0001), intervalH horas. Long paga quando rate>0.
  function fundingCarry(positions, info) {
    let total = 0; const per = [];
    positions.forEach(p => {
      const i = info[p.symbol]; if (!i || !fin(i.rate)) return;
      const perDay = (24 / (i.intervalH || 8)) * i.rate * p.notional * (p.long ? -1 : 1);   // + recebe, − paga
      per.push({ symbol: p.symbol, usdDay: perDay, rate: i.rate, intervalH: i.intervalH || 8 });
      total += perDay;
    });
    return { total, per };
  }

  // Capital líquido de uma fonte: depósitos (+) menos levantamentos (−). items [{ts, eur}] (eur com sinal).
  // Retorno sobre capital líquido = (valor atual − capital líquido) / capital líquido. Vender posições e levantar
  // NÃO altera o capital investido "na mão" — o levantamento sai do valor E do capital, por isso o ganho fica correto.
  // x.skip = true: movimento que o utilizador mandou ignorar (ex.: levantamento do produto de uma venda com perda).
  // Fica fora de depósitos, levantamentos, líquido e resultado; somado à parte em `skipped` (com sinal) / `nSkip`.
  function netCapital(items, value) {
    let dep = 0, wd = 0, n = 0, first = null, skipped = 0, nSkip = 0;
    (items || []).forEach(x => {
      if (!fin(x.eur) || !fin(x.ts) || x.eur === 0) return;
      if (x.skip) { skipped += x.eur; nSkip++; return; }
      n++; if (first == null || x.ts < first) first = x.ts;
      if (x.eur > 0) dep += x.eur; else wd += -x.eur;
    });
    const net = dep - wd;
    const gain = fin(value) ? value - net : null;
    return { deposits: dep, withdrawals: wd, net, n, first, gain, skipped, nSkip, pct: gain != null && net > 0 ? gain / net * 100 : null };
  }

  /* ── PnL de futuros entre dois preços, em USD ─────────────────────────────
   * Lineares (…USDT/…USDC/…PERP, ou com '-' como BTC-26DEC25): size em moedas → size × Δp.
   * Inversos (BTCUSD, APTUSD, BTCUSDH26…): size é em CONTRATOS de 1 USD, não em moedas.
   * Tratá-los como moedas multiplicava o Δp por milhares (ex.: −8,8 M€ fantasma numa conta de 1 700 €).
   * PnL inverso em moeda = size × (1/pA − 1/pB); em USD ao preço pB = size × (pB/pA − 1).
   * Um salto > 50 % entre os dois preços é tratado como vela/preço inválido → null. */
  const isInverse = sym => !!sym && !/(USDT|USDC|PERP)$/.test(sym) && !sym.includes('-');
  function futPnlUsd(f, pA, pB) {
    if (!f || !fin(f.size) || !fin(pA) || !fin(pB) || pA <= 0 || pB <= 0) return null;
    if (Math.abs(pB / pA - 1) > 0.5) return null;
    const dir = f.long ? 1 : -1;
    return isInverse(f.symbol) ? dir * f.size * (pB / pA - 1) : dir * f.size * (pB - pA);
  }

  return { netCapital, betaSigma, btcMoveToLiquidate, liqSigmas, fundingCarry, dailyReturns, isInverse, futPnlUsd };
});
