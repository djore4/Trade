// backtest/lab/account.ts — simulação de conta: risco fixo em % do capital ATUAL (capitalização),
// máximo de posições em simultâneo e teto de alavancagem sobre o nocional total aberto.
import type { LabTrade } from './core.ts';

export interface AccountOpts { capital: number; riskPct: number; maxPos: number; maxLev: number }
export interface AccountResult {
  start: number; final: number; totalRet: number; cagr: number | null;
  maxDD: number;               // fração (0,25 = −25%)
  underwaterDays: number;      // maior período abaixo do máximo anterior
  taken: number; skipped: number; ruined: boolean;
  curve: { t: number; eq: number }[];
  monthly: Map<string, number>;   // 'AAAA-MM' → retorno do mês (fração)
}

export function simulateAccount(trades: LabTrade[], o: AccountOpts): AccountResult {
  const ev: { t: number; kind: 0 | 1; i: number }[] = [];
  trades.forEach((tr, i) => { ev.push({ t: tr.entryT, kind: 1, i }, { t: tr.exitT, kind: 0, i }); });
  ev.sort((a, b) => a.t - b.t || a.kind - b.kind);   // no mesmo instante, saídas antes de entradas
  let eq = o.capital, openNotional = 0, skipped = 0, taken = 0, ruined = false;
  const open = new Map<number, { risk: number; notional: number }>();
  const curve = [{ t: ev.length ? ev[0].t : 0, eq }];
  for (const e of ev) {
    const tr = trades[e.i];
    if (e.kind === 1) {
      if (open.size >= o.maxPos) { skipped++; continue; }
      let risk = eq * o.riskPct / 100, notional = risk / (tr.stopPct / 100);
      const room = o.maxLev * eq - openNotional;
      if (room <= 0) { skipped++; continue; }
      if (notional > room) { risk *= room / notional; notional = room; }
      open.set(e.i, { risk, notional }); openNotional += notional; taken++;
    } else {
      const p = open.get(e.i);
      if (!p) continue;
      open.delete(e.i); openNotional -= p.notional;
      eq += p.risk * tr.r;
      curve.push({ t: e.t, eq: Math.max(0, eq) });
      if (eq <= 0) { eq = 0; ruined = true; break; }
    }
  }
  let peak = o.capital, peakT = curve[0].t, maxDD = 0, uw = 0;
  for (const p of curve) {
    if (p.eq >= peak) { uw = Math.max(uw, p.t - peakT); peak = p.eq; peakT = p.t; }
    else maxDD = Math.max(maxDD, 1 - p.eq / peak);
  }
  if (curve.length) uw = Math.max(uw, curve[curve.length - 1].eq < peak ? curve[curve.length - 1].t - peakT : 0);
  const monthly = new Map<string, number>();
  let base = o.capital, curM = '', last = o.capital;
  for (const p of curve.slice(1)) {
    const m = new Date(p.t).toISOString().slice(0, 7);
    if (curM && m !== curM) { monthly.set(curM, last / base - 1); base = last; }
    curM = m; last = p.eq;
  }
  if (curM) monthly.set(curM, last / base - 1);
  const span = curve.length > 1 ? (curve[curve.length - 1].t - curve[0].t) / (365 * 86_400_000) : 0;
  return {
    start: o.capital, final: eq, totalRet: eq / o.capital - 1,
    cagr: span >= 0.25 && eq > 0 ? (eq / o.capital) ** (1 / span) - 1 : null,
    maxDD, underwaterDays: uw / 86_400_000, taken, skipped, ruined, curve, monthly,
  };
}
