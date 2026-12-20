// backtest/lab/report.ts — relatório Markdown de uma corrida do laboratório (puro).
import { groupBy, quarter, stats, type Stats, type Trade } from '../engine.ts';
import { verdict } from '../report.ts';
import { simulateAccount, type AccountOpts, type AccountResult } from './account.ts';
import type { LabTrade, Strategy } from './core.ts';

export interface LabResult {
  strategy: Pick<Strategy, 'id' | 'name' | 'hypothesis' | 'tf'>;
  fromMs: number; toMs: number; symbols: string[]; source: string; costRT: number; holdout: boolean;
  trades: LabTrade[]; base: LabTrade[]; acctOpts: AccountOpts;
}

const R = (v: number | null | undefined) => v == null || !isFinite(v) ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(3).replace('.', ',')} R`;
const P = (v: number | null | undefined, d = 0) => v == null || !isFinite(v) ? '—' : `${(v * 100).toFixed(d).replace('.', ',')}%`;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const mean = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const asT = (t: LabTrade[]) => t as unknown as Trade[];

const HEAD = '| | Trades | Eventos | R médio líquido | IC 95% (por evento) | Acerto | Bruto | Custos | Funding | Duração média |\n|---|---|---|---|---|---|---|---|---|---|';
function row(label: string, tr: LabTrade[]) {
  const s = stats(asT(tr));
  const hold = mean(tr.map((x) => (x.exitT - x.entryT) / 3_600_000));
  return `| ${label} | ${s.n} | ${s.events} | ${R(s.avg)} | ${R(s.lo)} a ${R(s.hi)} | ${P(s.win)} | ${R(mean(tr.map((x) => x.grossR)))} | ${R(mean(tr.map((x) => -x.costR)))} | ${R(mean(tr.map((x) => -x.fundR)))} | ${hold == null ? '—' : hold < 48 ? hold.toFixed(1).replace('.', ',') + ' h' : (hold / 24).toFixed(1).replace('.', ',') + ' d'} |`;
}
function table(g: Map<string, LabTrade[]>, sort: 'key' | 'n' = 'key') {
  const rows = [...g.entries()].sort(sort === 'key' ? (a, b) => a[0].localeCompare(b[0]) : (a, b) => b[1].length - a[1].length);
  return `${HEAD}\n${rows.map(([k, v]) => row(k, v)).join('\n')}`;
}

function monthlyGrid(a: AccountResult) {
  const years = [...new Set([...a.monthly.keys()].map((k) => k.slice(0, 4)))].sort();
  const m = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const lines = years.map((y) => {
    let yr = 1;
    const cells = m.map((_, i) => { const v = a.monthly.get(`${y}-${String(i + 1).padStart(2, '0')}`); if (v != null) yr *= 1 + v; return v == null ? '' : P(v, 1); });
    return `| ${y} | ${cells.join(' | ')} | ${P(yr - 1, 1)} |`;
  });
  return `| Ano | ${m.join(' | ')} | Ano |\n|---|${m.map(() => '---').join('|')}|---|\n${lines.join('\n')}`;
}

export function labReport(r: LabResult): string {
  const s: Stats = stats(asT(r.trades)), b: Stats = stats(asT(r.base));
  const a = simulateAccount(r.trades, r.acctOpts);
  const o = r.acctOpts;
  const riskGrid = [0.25, 0.5, 1, 2].map((risk) => ({ risk, a: simulateAccount(r.trades, { ...o, riskPct: risk }) }));
  const reasons = groupBy(r.trades, (t) => t.reason);
  return `# Laboratório — ${r.strategy.name}

${r.holdout ? '> ⚠️ **Inclui o PERÍODO TRANCADO** (a partir de ' + day(Date.UTC(2026, 5, 1)) + '). Só é válido como veredicto final de uma hipótese fixada antes.\n\n' : ''}**Hipótese:** ${r.strategy.hypothesis}

Período **${day(r.fromMs)} → ${day(r.toMs)}** · ${r.symbols.length} moedas · velas de ${r.strategy.tf} · dados ${r.source}.
Custos ${String(r.costRT).replace('.', ',')}% ida e volta + funding real enquanto a posição está aberta. Uma posição de cada vez por moeda.

## Veredicto (por trade)

${verdict(s, b)}

${HEAD}
${row('Estratégia', r.trades)}
${row('Baseline: direção ao calhas', r.base)}

- Saídas: ${[...reasons.entries()].map(([k, v]) => `${k} ${v.length} (${P(v.length / (s.n || 1))})`).join(' · ') || '—'}.
- "Eventos" agrupa trades com entrada na mesma hora e direção (uma só aposta); o intervalo de confiança usa os eventos.

## Conta simulada

Capital inicial ${o.capital} · risco ${String(o.riskPct).replace('.', ',')}% do capital atual por trade (capitalização) · máx. ${o.maxPos} posições · alavancagem máx. ${o.maxLev}×.

| Capital final | Retorno total | Retorno anual | Pior queda | Maior período abaixo do máximo | Trades feitos | Ignorados (limites) |
|---|---|---|---|---|---|---|
| ${a.final.toFixed(0)}${a.ruined ? ' (ruína)' : ''} | ${P(a.totalRet, 1)} | ${P(a.cagr, 1)} | ${P(-a.maxDD, 1)} | ${a.underwaterDays.toFixed(0)} dias | ${a.taken} | ${a.skipped} |

Sensibilidade ao risco por trade (o resto igual):

| Risco por trade | Retorno total | Retorno anual | Pior queda |
|---|---|---|---|
${riskGrid.map((g) => `| ${String(g.risk).replace('.', ',')}% | ${P(g.a.totalRet, 1)} | ${P(g.a.cagr, 1)} | ${P(-g.a.maxDD, 1)} |`).join('\n')}

### Retorno por mês

${monthlyGrid(a)}

## Estabilidade (por trimestre)

${table(groupBy(r.trades, (t) => quarter(t.t)))}

## Por setup

${table(groupBy(r.trades, (t) => t.setup), 'n')}

## Por moeda

${table(groupBy(r.trades, (t) => t.symbol), 'n')}
`;
}
