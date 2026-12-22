/*
 * risk.ts — gestor de risco e disciplina (lógica pura, sem rede; testada em risk.test.ts).
 *
 * Avalia as posições abertas e os trades fechados da Bybit contra as regras do utilizador e devolve o estado:
 *   ok        tudo dentro das regras
 *   aviso     há algo a corrigir já (ex.: posição sem stop, risco acima do limite)
 *   bloqueio  não abrir mais trades (perda máxima do dia/semana, trades por dia, pausa depois de perdas seguidas)
 * R de um trade fechado = PnL ÷ risco por trade da regra (a Bybit não guarda o stop original de um trade fechado).
 */

export type Rules = {
  capital: number;            // margem de referência (USDT)
  risk_usd: number;           // risco por trade = 1 R
  max_daily_loss_r: number;   // parar o dia ao perder isto
  max_weekly_loss_r: number;
  max_trades_day: number;
  max_open: number;
  max_lev: number;            // alavancagem efetiva máxima (valor das posições ÷ capital)
  cooldown_losses: number;    // perdas seguidas que obrigam a pausa
  cooldown_min: number;
  min_stop_pct: number;       // stop mais apertado do que isto fica dentro do ruído (aviso na calculadora)
  tz: string;
};

export const DEFAULT_RULES: Rules = {
  capital: 1000, risk_usd: 20, max_daily_loss_r: 3, max_weekly_loss_r: 6, max_trades_day: 6, max_open: 2,
  max_lev: 25, cooldown_losses: 2, cooldown_min: 60, min_stop_pct: 0.15, tz: 'Europe/Lisbon',
};

export type Position = {
  symbol: string; side: 'long' | 'short'; size: number; entry: number; mark: number; value: number;
  stop: number | null; liq: number | null; upnl: number;
};
export type Closed = { symbol: string; side: 'long' | 'short'; entry: number; pnl: number; t: number };   // t = ms do fecho
export type Violation = { code: string; level: 'aviso' | 'bloqueio'; text: string; symbol?: string; until?: number };

const r2 = (v: number) => Math.round(v * 100) / 100;

// Início do dia e da semana (segunda-feira) no fuso do utilizador, em ms UTC.
export function periodStarts(now: number, tz: string): { day: number; week: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short' })
    .formatToParts(new Date(now)).reduce((a: Record<string, string>, p) => { a[p.type] = p.value; return a; }, {});
  const sinceMidnight = ((+parts.hour * 60 + +parts.minute) * 60 + +parts.second) * 1000 + (now % 1000);
  const day = now - sinceMidnight;
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday);
  return { day, week: day - dow * 86400000 };
}

// Risco de uma posição até ao stop (USDT). Stop já do lado do lucro → 0 (lucro trancado). Sem stop → null.
export function positionRisk(p: Position): number | null {
  if (!p.stop) return null;
  const loss = p.side === 'long' ? (p.entry - p.stop) * p.size : (p.stop - p.entry) * p.size;
  return Math.max(0, loss);
}

// Os fechos parciais do mesmo trade (mesmo ativo, lado e preço de entrada) contam como um só trade.
export function groupTrades(cl: Closed[]): Closed[] {
  const m = new Map<string, Closed>();
  for (const c of [...cl].sort((a, b) => a.t - b.t)) {
    const k = `${c.symbol}|${c.side}|${c.entry}`;
    const g = m.get(k);
    if (g) { g.pnl += c.pnl; g.t = Math.max(g.t, c.t); } else m.set(k, { ...c });
  }
  return [...m.values()].sort((a, b) => a.t - b.t);
}

export function evaluate(rules: Rules, positions: Position[], closed: Closed[], now: number, equity: number | null = null) {
  const R = rules.risk_usd;
  const { day, week } = periodStarts(now, rules.tz);
  const trades = groupTrades(closed.filter((c) => c.t >= week));
  const today = trades.filter((c) => c.t >= day);
  const v: Violation[] = [];

  const open = positions.map((p) => {
    const risk = positionRisk(p);
    return { ...p, risk: risk == null ? null : r2(risk), risk_r: risk == null ? null : r2(risk / R), lev: r2(p.value / rules.capital) };
  });
  for (const p of open) {
    if (p.risk == null) v.push({ code: 'sem_stop', level: 'aviso', symbol: p.symbol, text: `${p.symbol} ${p.side} está sem stop: põe o stop no ponto de invalidação já.` });
    else if (p.risk > R * 1.1) v.push({ code: 'risco_alto', level: 'aviso', symbol: p.symbol, text: `${p.symbol}: risco até ao stop de ${r2(p.risk)} USDT (${r2(p.risk / R)} R), acima do limite de ${R} USDT. Reduz o tamanho ou aproxima o stop.` });
  }
  if (open.length > rules.max_open) v.push({ code: 'posicoes', level: 'aviso', text: `${open.length} posições abertas; o máximo é ${rules.max_open}.` });
  const lev = r2(open.reduce((a, p) => a + p.value, 0) / rules.capital);
  if (lev > rules.max_lev) v.push({ code: 'alavancagem', level: 'aviso', text: `Exposição de ${lev}× o capital; o máximo é ${rules.max_lev}×.` });

  const pnlDay = today.reduce((a, c) => a + c.pnl, 0), pnlWeek = trades.reduce((a, c) => a + c.pnl, 0);
  if (pnlDay <= -rules.max_daily_loss_r * R) v.push({ code: 'perda_dia', level: 'bloqueio', text: `Perda de hoje: ${r2(pnlDay / R)} R (${r2(pnlDay)} USDT). Limite de −${rules.max_daily_loss_r} R atingido: acabou o dia.` });
  if (pnlWeek <= -rules.max_weekly_loss_r * R) v.push({ code: 'perda_semana', level: 'bloqueio', text: `Perda da semana: ${r2(pnlWeek / R)} R. Limite de −${rules.max_weekly_loss_r} R atingido: sem trades até segunda.` });
  if (today.length >= rules.max_trades_day) v.push({ code: 'trades_dia', level: 'bloqueio', text: `${today.length} trades hoje; o máximo é ${rules.max_trades_day}. Mais trades hoje é impulso, não plano.` });
  let streak = 0;
  for (let i = trades.length - 1; i >= 0 && trades[i].pnl < 0; i--) streak++;
  if (streak >= rules.cooldown_losses && trades.length) {
    const until = trades[trades.length - 1].t + rules.cooldown_min * 60000;
    if (now < until) v.push({ code: 'pausa', level: 'bloqueio', until, text: `${streak} perdas seguidas: pausa obrigatória de ${rules.cooldown_min} min. É aqui que nasce o trade de vingança.` });
  }

  const status = v.some((x) => x.level === 'bloqueio') ? 'bloqueio' : v.length ? 'aviso' : 'ok';
  return {
    status, violations: v, open, lev, equity,
    day: { trades: today.length, pnl: r2(pnlDay), r: r2(pnlDay / R), left_r: r2(rules.max_daily_loss_r + pnlDay / R), left_trades: Math.max(0, rules.max_trades_day - today.length) },
    week: { trades: trades.length, pnl: r2(pnlWeek), r: r2(pnlWeek / R), left_r: r2(rules.max_weekly_loss_r + pnlWeek / R) },
    streak,
  };
}

// Só avisar quando aparece algo novo (não repetir o mesmo alerta a cada 5 min).
export const violationKey = (x: Violation) => `${x.code}|${x.symbol ?? ''}`;
export function newViolations(prev: Violation[], cur: Violation[]): Violation[] {
  const seen = new Set(prev.map(violationKey));
  return cur.filter((x) => !seen.has(violationKey(x)));
}
