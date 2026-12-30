/*
 * strategies.js — estratégias mecânicas do Lab e o backtest que as corre. Lógica PURA (sem DOM nem rede), testável em Node.
 *
 * Para acrescentar uma estratégia: um objeto em STRATEGIES (ou AMST.register(obj)) com
 *   id, name, version, short (uma linha), rules (lista de frases, as regras tal como estão no código), tf (tempo gráfico
 *   por omissão), params: [{ key, label, type: 'num' | 'sel', def, min?, max?, step?, opts?: [[valor, rótulo]], help? }],
 *   warm(P): velas de histórico precisas antes da 1.ª decisão,
 *   signals(bars, P, atrs): lista de { i, side, type: 'mercado' | 'limite', entry, stop, tps: [{ px, frac }], be, why, ctx }
 *     i = índice da vela FECHADA em que a decisão é tomada (só pode usar bars[0..i]); a execução começa na vela i+1.
 * O backtest (run) trata do resto: uma posição de cada vez por moeda, resolução com AMX.resolve (os mesmos custos do
 * simulador), o acaso com a mesma geometria como controlo, e as estatísticas (stats).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim.js'));
  else root.AMST = factory(root.AMX);
})(typeof self !== 'undefined' ? self : this, function (AMX) {
  'use strict';
  const fin = v => typeof v === 'number' && isFinite(v);

  /* ── Varrimento do intervalo (v1, registada a 27 dez 2026) ─────────────────────────────────────────────────────────
     A ideia das contas de "níveis" do X: o meio do intervalo é ruído; só se entra num extremo, depois de o preço o furar
     (varrer a liquidez) e voltar para dentro; realiza-se parte no meio e o resto no lado oposto, com o stop na entrada
     depois do 1.º alvo. Diferenças para o range 15m/3m rejeitado a 21 dez (docs/backtest-range-3m-2026-12-21.md):
     intervalo = máximo/mínimo das últimas L velas (não pivôs), 1h por omissão e stop mínimo de 0,8% (os custos comiam
     ⅓ de R com stops de 0,5%), parcial no meio com stop à entrada. */
  const sweep = {
    id: 'varrimento', name: 'Varrimento do intervalo', version: 1, registered: '2026-12-27', tf: '60',
    short: 'Fura um extremo do intervalo e volta para dentro: entra contra o furo, metade no meio, o resto no lado oposto.',
    // teste pré-registado (parâmetros por omissão, 30 moedas, 1h, 2023-01 a 2026-11): docs/backtest-varrimento-2026-12-27.md
    result: { verdict: 'rejeitada', when: '27 dez 2026', text: '6664 trades em 2023–2026: −0,14 R por trade (IC −0,18 a −0,10), pior do que o acaso com o mesmo stop e alvos (−0,07 R), 0 de 16 trimestres positivos.' },
    rules: [
      'Intervalo: máximo e mínimo das últimas L velas fechadas, antes do furo. Tem de medir pelo menos W × ATR(14), e o extremo furado tem de ter pelo menos A velas (um máximo feito agora numa subida não é o topo de um intervalo).',
      'Furo: uma vela passa o extremo em pelo menos F × ATR. Recuperação: um fecho de volta para dentro até M velas depois do furo; se fechar fora mais tempo, é rutura e não há trade.',
      'Entrada contra o furo (short no máximo, long no mínimo): a mercado na abertura da vela seguinte, ou limite no extremo (reteste) válida durante E velas.',
      'Stop: para lá do ponto mais extremo do furo, mais B × ATR. Fora se o stop for menor do que o mínimo ou maior do que o máximo (% do preço).',
      'Alvos: o meio do intervalo (fração do 1.º alvo) e o resto perto do lado oposto (5% da largura para dentro). Fora se o meio der menos do que R1 × o risco.',
      'Depois do 1.º alvo o stop passa para a entrada. Fecha à força ao fim de H velas. Uma posição de cada vez por moeda.',
    ],
    params: [
      { key: 'L', label: 'Intervalo (velas)', type: 'num', def: 72, min: 12, max: 500, step: 1, help: '72 velas de 1h = 3 dias' },
      { key: 'W', label: 'Largura mínima (× ATR)', type: 'num', def: 4, min: 1, max: 30, step: 0.5 },
      { key: 'A', label: 'Idade mínima do extremo (velas)', type: 'num', def: 12, min: 1, max: 200, step: 1 },
      { key: 'F', label: 'Furo mínimo (× ATR)', type: 'num', def: 0.1, min: 0, max: 3, step: 0.05 },
      { key: 'M', label: 'Velas para recuperar', type: 'num', def: 3, min: 1, max: 12, step: 1 },
      { key: 'entry', label: 'Entrada', type: 'sel', def: 'mercado', opts: [['mercado', 'a mercado no fecho da recuperação'], ['reteste', 'limite no extremo (reteste)']] },
      { key: 'E', label: 'Validade da limite (velas)', type: 'num', def: 6, min: 1, max: 48, step: 1 },
      { key: 'B', label: 'Folga do stop (× ATR)', type: 'num', def: 0.1, min: 0, max: 2, step: 0.05 },
      { key: 'smin', label: 'Stop mínimo (%)', type: 'num', def: 0.8, min: 0.1, max: 5, step: 0.1 },
      { key: 'smax', label: 'Stop máximo (%)', type: 'num', def: 4, min: 0.5, max: 15, step: 0.5 },
      { key: 'R1', label: 'Meio do intervalo ≥ (R)', type: 'num', def: 1, min: 0, max: 5, step: 0.1 },
      { key: 'f1', label: '1.º alvo (fração)', type: 'num', def: 0.5, min: 0.1, max: 1, step: 0.1 },
      { key: 'H', label: 'Tempo máximo (velas)', type: 'num', def: 48, min: 4, max: 500, step: 1, help: '48 velas de 1h = 2 dias' },
      { key: 'side', label: 'Lados', type: 'sel', def: 'ambos', opts: [['ambos', 'long e short'], ['long', 'só long'], ['short', 'só short']] },
    ],
    warm: P => P.L + 20,
    signals(bars, P, atrs) {
      const out = [], n = bars.length, L = P.L | 0, M = Math.max(1, P.M | 0);
      // máximos/mínimos das L velas antes de cada j (janela deslizante simples; L ≤ 500)
      const hiBefore = new Array(n).fill(null), loBefore = new Array(n).fill(null), hiAt = new Array(n).fill(-1), loAt = new Array(n).fill(-1);
      for (let j = L; j < n; j++) {
        let h = -Infinity, l = Infinity, hk = -1, lk = -1;
        for (let k = j - L; k < j; k++) { if (bars[k].h >= h) { h = bars[k].h; hk = k; } if (bars[k].l <= l) { l = bars[k].l; lk = k; } }
        hiBefore[j] = h; loBefore[j] = l; hiAt[j] = hk; loAt[j] = lk;
      }
      for (let i = L + 15; i < n; i++) {
        for (const s of [-1, 1]) {                 // −1 short no máximo, +1 long no mínimo
          if ((P.side === 'long' && s < 0) || (P.side === 'short' && s > 0)) continue;
          // o furo mais antigo j em [i−M+1, i] que ainda não tinha fechado dentro antes de i
          let pick = null;
          for (let j = Math.max(L + 1, i - M + 1); j <= i; j++) {
            const ext = s < 0 ? hiBefore[j] : loBefore[j], a = atrs[j - 1];
            if (!fin(ext) || !fin(a) || a <= 0) continue;
            if (j - (s < 0 ? hiAt[j] : loAt[j]) < (P.A ?? 12)) continue;      // extremo acabado de fazer: é tendência, não intervalo
            const poke = s < 0 ? bars[j].h > ext + P.F * a : bars[j].l < ext - P.F * a;
            if (!poke) continue;
            let outside = true;
            for (let k = j; k < i; k++) if (s < 0 ? bars[k].c < ext : bars[k].c > ext) { outside = false; break; }
            const back = s < 0 ? bars[i].c < ext : bars[i].c > ext;
            if (outside && back) { pick = { j, ext, a }; break; }
          }
          if (!pick) continue;
          const { j, ext, a } = pick, other = s < 0 ? loBefore[j] : hiBefore[j], width = Math.abs(ext - other);
          if (width < P.W * a) continue;
          let far = s < 0 ? -Infinity : Infinity;
          for (let k = j; k <= i; k++) far = s < 0 ? Math.max(far, bars[k].h) : Math.min(far, bars[k].l);
          const side = s < 0 ? 'short' : 'long', d = s < 0 ? -1 : 1;
          const stop = far - d * P.B * a;
          const e0 = P.entry === 'reteste' ? ext : bars[i].c;
          const risk = Math.abs(e0 - stop) / e0;
          if (d * (e0 - stop) <= 0 || risk < P.smin / 100 || risk > P.smax / 100) continue;
          const mid = (ext + other) / 2, tp2 = other - d * 0.05 * width;
          if (d * (mid - e0) <= 0 || Math.abs(mid - e0) < P.R1 * Math.abs(e0 - stop)) continue;
          const f1 = Math.min(1, Math.max(0.1, P.f1));
          const tps = f1 >= 0.999 ? [{ px: mid, frac: 1 }] : [{ px: mid, frac: f1 }, { px: tp2, frac: +(1 - f1).toFixed(6) }];
          out.push({ i, side, type: P.entry === 'reteste' ? 'limite' : 'mercado', entry: P.entry === 'reteste' ? ext : null, stop, tps, be: true,
            why: `${side === 'short' ? 'furo do máximo' : 'furo do mínimo'} de ${L} velas e recuperação em ${i - j + 1}`,
            ctx: { width_atr: +(width / a).toFixed(1), risk_pct: +(risk * 100).toFixed(2), r1: +(Math.abs(mid - e0) / Math.abs(e0 - stop)).toFixed(2), ext, other } });
        }
      }
      return out;
    },
  };

  const STRATEGIES = [sweep];
  function register(s) {
    if (!s || !s.id || typeof s.signals !== 'function' || !Array.isArray(s.params)) throw new Error('estratégia inválida');
    const k = STRATEGIES.findIndex(x => x.id === s.id); if (k >= 0) STRATEGIES[k] = s; else STRATEGIES.push(s);
    return s;
  }
  const get = id => STRATEGIES.find(s => s.id === id) || null;
  // parâmetros: os por omissão, por cima os dados (números fora dos limites ficam nos limites)
  function params(s, given = {}) {
    const P = {};
    for (const p of s.params) {
      let v = given[p.key];
      if (p.type === 'num') { v = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : v; if (!fin(v)) v = p.def; if (fin(p.min)) v = Math.max(p.min, v); if (fin(p.max)) v = Math.min(p.max, v); }
      else if (!p.opts.some(o => o[0] === v)) v = p.def;
      P[p.key] = v;
    }
    return P;
  }
  const isDefault = (s, P) => s.params.every(p => P[p.key] === p.def);

  // gerador determinístico (mulberry32), para o acaso ser o mesmo em cada corrida
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  /* Corre uma estratégia nas velas de UMA moeda. opts: { from, to } (segundos: só decisões nesse intervalo), seeds (acaso).
     Devolve os trades (com e sem entrada) e, para cada trade com entrada, o acaso com a mesma geometria: mesmo lado, mesma
     distância do stop e dos alvos em % do preço, entrada a mercado num momento ao calhas do mesmo período. */
  function runSymbol(sym, bars, s, P, opts = {}) {
    const atrs = AMX.atrSeries(bars, 14);
    const from = opts.from ?? -Infinity, to = opts.to ?? Infinity;
    const sigs = s.signals(bars, P, atrs).filter(g => bars[g.i].t >= from && bars[g.i].t <= to).sort((a, b) => a.i - b.i);
    const fillBars = P.E ?? 6, hold = P.H ?? 48;
    const trades = []; let busyUntil = -Infinity;
    const idxFrom = bars.findIndex(b => b.t >= from), idxTo = (() => { let k = bars.length - 1; while (k > 0 && bars[k].t > to) k--; return k; })();
    const rnd = rng(opts.seed ?? 7 + sym.split('').reduce((a, c) => a + c.charCodeAt(0), 0));
    for (const g of sigs) {
      const tDec = bars[g.i].t; if (tDec < busyUntil) continue;
      const fut = bars.slice(g.i + 1, g.i + 1 + fillBars + hold + 1);
      if (!fut.length) continue;
      const plan = { side: g.side, type: g.type, entry: g.entry, stop: g.stop, tps: g.tps, be: !!g.be };
      const res = AMX.resolve(fut, plan, { fillBars, maxBars: hold, closeAtEnd: fut.length >= fillBars + hold });
      busyUntil = res.exitT != null ? res.exitT + 1 : (fut[Math.min(fut.length, fillBars) - 1] || fut[0]).t + 1;
      const tr = { sym, t: tDec, i: g.i, side: g.side, plan, why: g.why, ctx: g.ctx || {}, ref: bars[g.i].c, status: res.status, R: res.R, fill: res.fill, fillT: res.fillT,
        exitT: res.exitT, legs: res.legs, mfeR: res.mfeR, maeR: res.maeR, riskPct: res.riskPct, ambig: res.ambig };
      // acaso com a mesma geometria (só para trades com entrada)
      if (fin(res.R) && res.fill && idxFrom >= 0 && idxTo - idxFrom > hold + 2) {
        const seeds = opts.seeds ?? 3, rr = [];
        const e = res.fill, sg = g.side === 'long' ? 1 : -1, dS = Math.abs(e - g.stop) / e;
        for (let k = 0; k < seeds; k++) {
          const j = idxFrom + Math.floor(rnd() * (idxTo - idxFrom - hold - 1));
          const f = bars.slice(j + 1, j + 1 + hold + 1); if (!f.length) continue;
          const r0 = f[0].o, p2 = { side: g.side, type: 'mercado', entry: null, stop: r0 * (1 - sg * dS), be: !!g.be,
            tps: g.tps.map(t => ({ px: r0 * (1 + sg * Math.abs(t.px - e) / e), frac: t.frac })) };
          const x = AMX.resolve(f, p2, { maxBars: hold, closeAtEnd: true });
          if (fin(x.R)) rr.push(x.R);
        }
        tr.rndR = rr.length ? rr.reduce((a, v) => a + v, 0) / rr.length : null;
      }
      trades.push(tr);
    }
    return trades;
  }

  /* Estatísticas de uma lista de trades (os sem entrada só contam como "não executou").
     Curva e pior queda em R, pela ordem do momento da decisão (todas as moedas juntas). */
  function stats(trades) {
    const done = (trades || []).filter(t => fin(t.R) && t.status !== 'em aberto').sort((a, b) => a.t - b.t);
    const R = done.map(t => t.R), n = R.length;
    const mean = n ? R.reduce((a, v) => a + v, 0) / n : null;
    const sd = n > 1 ? Math.sqrt(R.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1)) : null;
    const se = sd != null ? sd / Math.sqrt(n) : null;
    const gw = R.filter(v => v > 0).reduce((a, v) => a + v, 0), gl = -R.filter(v => v < 0).reduce((a, v) => a + v, 0);
    let cum = 0, peak = 0, dd = 0; const curve = [];
    for (const v of R) { cum += v; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum); curve.push(cum); }
    const rnd = done.filter(t => fin(t.rndR)).map(t => t.rndR);
    const rndMean = rnd.length ? rnd.reduce((a, v) => a + v, 0) / rnd.length : null;
    // diferença emparelhada estratégia − acaso (mesmos trades)
    const pair = done.filter(t => fin(t.rndR)).map(t => t.R - t.rndR);
    const pm = pair.length ? pair.reduce((a, v) => a + v, 0) / pair.length : null;
    const psd = pair.length > 1 ? Math.sqrt(pair.reduce((a, v) => a + (v - pm) ** 2, 0) / (pair.length - 1)) : null;
    const months = new Map();
    for (const t of done) { const k = new Date(t.t * 1000).toISOString().slice(0, 7); months.set(k, (months.get(k) || 0) + t.R); }
    const quarters = new Map();
    for (const t of done) { const d = new Date(t.t * 1000), k = d.getUTCFullYear() + '-T' + (Math.floor(d.getUTCMonth() / 3) + 1); quarters.set(k, (quarters.get(k) || 0) + t.R); }
    const qv = [...quarters.values()];
    return {
      signals: (trades || []).length, n, noFill: (trades || []).filter(t => t.status === 'sem entrada').length,
      meanR: mean, se, ci: se != null ? [mean - 1.96 * se, mean + 1.96 * se] : null, totR: n ? curve[n - 1] : 0,
      win: n ? R.filter(v => v > 0).length / n : null, pf: gl > 0 ? gw / gl : null, maxDD: dd, curve,
      rndMean, edge: pm, edgeCi: psd != null ? [pm - 1.96 * psd / Math.sqrt(pair.length), pm + 1.96 * psd / Math.sqrt(pair.length)] : null,
      months: [...months.entries()].sort(), quarters: [...quarters.entries()].sort(),
      qPos: qv.length ? qv.filter(v => v > 0).length / qv.length : null,
      exits: done.reduce((o, t) => (o[t.status] = (o[t.status] || 0) + 1, o), {}),
    };
  }

  // Veredicto pelos critérios fixados antes de correr (docs/preregisto-varrimento.md).
  function verdict(st) {
    const g = [
      ['R médio > 0 com IC 95% acima de 0', st.ci != null && st.ci[0] > 0],
      ['acima do acaso com a mesma geometria (IC 95% da diferença acima de 0)', st.edgeCi != null && st.edgeCi[0] > 0],
      ['≥ 60% dos trimestres positivos', st.qPos != null && st.qPos >= 0.6],
      ['≥ 300 trades', st.n >= 300],
    ];
    return { gates: g, pass: g.every(x => x[1]) };
  }

  return { STRATEGIES, register, get, params, isDefault, runSymbol, stats, verdict, rng };
});
