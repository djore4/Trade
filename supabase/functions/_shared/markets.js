/*
 * markets.js — horários das bolsas, PURO (sem DOM nem rede). Corre no browser
 * (window.AMK) e em Node (require) — testável com `node --test tests/*.test.js`.
 *
 * A bolsa de cada posição da T212 sai do sufixo do ticker (AAPL_US_EQ → EUA,
 * VUAAl_EQ → Londres, SAPd_EQ → Xetra…). Os horários são definidos na hora local
 * da bolsa (fuso IANA), por isso a mudança de hora (DST) de cada lado fica certa
 * mesmo quando os EUA e a Europa mudam em semanas diferentes.
 * Feriados e sessões curtas: tabela de 2026–2027 (fora dela assume dia normal).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AMK = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MIN = 60000, DAY = 86400000;

  // pre = início da pré-abertura/leilão; post = fim do after-hours (só EUA).
  const EX = {
    us: { name: 'NYSE · Nasdaq', tz: 'America/New_York', pre: '04:00', open: '09:30', close: '16:00', post: '20:00',
      hol: ['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
        '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24'],
      early: { '2026-11-27': '13:00', '2026-12-24': '13:00', '2027-11-26': '13:00' } },
    xetra: { name: 'Xetra', tz: 'Europe/Berlin', pre: '08:00', open: '09:00', close: '17:30',
      hol: ['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-01', '2026-12-24', '2026-12-25', '2026-12-31',
        '2027-01-01', '2027-03-26', '2027-03-29', '2027-12-24', '2027-12-31'], early: {} },
    lse: { name: 'Londres', tz: 'Europe/London', pre: '07:50', open: '08:00', close: '16:30',
      hol: ['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-04', '2026-05-25', '2026-08-31', '2026-12-25', '2026-12-28',
        '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28'],
      early: { '2026-12-24': '12:30', '2026-12-31': '12:30', '2027-12-24': '12:30', '2027-12-31': '12:30' } },
    euronext: { name: 'Euronext', tz: 'Europe/Paris', pre: '07:15', open: '09:00', close: '17:30',
      hol: ['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-01', '2026-12-25', '2027-01-01', '2027-03-26', '2027-03-29'],
      early: { '2026-12-24': '14:05', '2026-12-31': '14:05', '2027-12-24': '14:05', '2027-12-31': '14:05' } },
    milan: { name: 'Milão', tz: 'Europe/Rome', pre: '08:00', open: '09:00', close: '17:30',
      hol: ['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-01', '2026-12-24', '2026-12-25', '2026-12-31',
        '2027-01-01', '2027-03-26', '2027-03-29', '2027-12-24', '2027-12-31'], early: {} },
  };
  const SUF = { d: 'xetra', l: 'lse', p: 'euronext', a: 'euronext', m: 'milan' };

  // Ticker da T212 → chave da bolsa (null se desconhecida).
  function exchangeOf(ticker) {
    const t = String(ticker || '');
    if (/_US_EQ$/.test(t)) return 'us';
    const m = t.match(/^[^_]*?([a-z])_EQ$/);
    return m && SUF[m[1]] || null;
  }

  /* ── fusos ────────────────────────────────────────────────────────────── */
  const fmts = {};
  function parts(ms, tz) {
    const f = fmts[tz] || (fmts[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    const o = {}; f.formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; });
    return { y: +o.year, m: +o.month, d: +o.day, hh: +o.hour % 24, mm: +o.minute, ss: +o.second };
  }
  const offset = (ms, tz) => { const p = parts(ms, tz); return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss) - Math.floor(ms / 1000) * 1000; };
  // Hora de parede (y, m, d, "HH:MM") no fuso tz → instante UTC (ms).
  function zoned(y, m, d, hm, tz) {
    const [h, mi] = hm.split(':').map(Number), g = Date.UTC(y, m - 1, d, h, mi);
    let t = g - offset(g, tz);
    t = g - offset(t, tz);          // segunda passagem acerta os dias de mudança de hora
    return t;
  }
  const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const addDays = (y, m, d, k) => { const t = new Date(Date.UTC(y, m - 1, d + k)); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; };

  // Sessões de um dia (data local da bolsa). null se fim de semana ou feriado.
  function sessions(key, y, m, d) {
    const e = EX[key], wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay(), id = ymd(y, m, d);
    if (wd === 0 || wd === 6) return { closed: 'weekend' };
    if (e.hol.includes(id)) return { closed: 'holiday' };
    const cl = e.early[id] || e.close;
    const pre = zoned(y, m, d, e.pre, e.tz), open = zoned(y, m, d, e.open, e.tz), close = zoned(y, m, d, cl, e.tz);
    let post = null;
    if (e.post) post = Math.min(zoned(y, m, d, e.post, e.tz), close + 4 * 3600000);   // sessão curta → after-hours também encurta
    return { pre, open, close, post, short: !!e.early[id] };
  }

  // Próxima abertura (sessão regular) estritamente depois de `now`.
  function nextOpen(key, now) {
    const p = parts(now, EX[key].tz);
    for (let k = 0; k < 15; k++) {
      const s = sessions(key, ...addDays(p.y, p.m, p.d, k));
      if (!s.closed && s.open > now) return s.open;
    }
    return null;
  }

  /*
   * Estado da bolsa em `now`:
   *  phase: 'open' | 'pre' | 'post' | 'closed'
   *  at:    instante do próximo evento relevante (fecho se aberta, abertura caso contrário;
   *         fim do after-hours em 'post')
   *  next:  próxima abertura regular (sempre que não está aberta)
   *  why:   'weekend' | 'holiday' quando o dia local da bolsa está fechado
   *  short: sessão curta hoje
   */
  function status(key, now) {
    const p = parts(now, EX[key].tz), s = sessions(key, p.y, p.m, p.d);
    if (!s.closed) {
      if (now >= s.open && now < s.close) return { phase: 'open', at: s.close, short: s.short };
      if (now >= s.pre && now < s.open) return { phase: 'pre', at: s.open, next: s.open, short: s.short };
      if (s.post && now >= s.close && now < s.post) return { phase: 'post', at: s.post, next: nextOpen(key, now) };
    }
    const nx = nextOpen(key, now);
    return { phase: 'closed', at: nx, next: nx, why: s.closed || null };
  }

  // Segmentos da janela [a, b) (ms) para uma barra de 24h: [{k:'pre'|'reg'|'post', a, b}] em frações 0..1.
  function timeline(key, a, b) {
    const out = [], tz = EX[key].tz, p = parts(a, tz);
    for (let k = -1; k <= 1; k++) {
      const s = sessions(key, ...addDays(p.y, p.m, p.d, k));
      if (s.closed) continue;
      const segs = [['pre', s.pre, s.open], ['reg', s.open, s.close]];
      if (s.post) segs.push(['post', s.close, s.post]);
      segs.forEach(([kk, x, y]) => {
        const x0 = Math.max(x, a), y0 = Math.min(y, b);
        if (y0 > x0) out.push({ k: kk, a: (x0 - a) / (b - a), b: (y0 - a) / (b - a) });
      });
    }
    return out;
  }

  return { EX, exchangeOf, parts, zoned, sessions, status, nextOpen, timeline, MIN, DAY };
});
