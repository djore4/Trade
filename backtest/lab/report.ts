// backtest/lab/report.ts — relatório Markdown de uma corrida do laboratório (puro).
import { groupBy, quarter, stats, type Trade } from '../engine.ts';
import { simulateAccount, type AccountOpts, type AccountResult } from './account.ts';
import { HOLDOUT_FROM, type LabTrade, type Strategy } from './core.ts';
import { blockBootstrap, COST_SCENARIOS, withCost } from './stats.ts';

export interface LabMeta { commit: string; args: string; entry: 'close' | 'next'; generatedAt: string; skipped: number }
export interface LabResult {
  strategy: Pick<Strategy, 'id' | 'name' | 'hypothesis' | 'tf'>;
  fromMs: number; toMs: number; symbols: string[]; source: string; costRT: number; holdout: boolean;
  trades: LabTrade[]; base: LabTrade[]; acctOpts: AccountOpts; meta?: LabMeta;
}

const R = (v: number | null | undefined) => v == null || !isFinite(v) ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(3).replace('.', ',')} R`;
const P = (v: number | null | undefined, d = 0) => v == null || !isFinite(v) ? '—' : `${(v * 100).toFixed(d).replace('.', ',')}%`;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const mean = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const asT = (t: LabTrade[]) => t as unknown as Trade[];
const ok = (b: boolean | null) => b == null ? '—' : b ? '✅' : '❌';

const HEAD = '| | Trades | Eventos | R médio líquido | IC 95% (blocos semanais) | Acerto | Bruto | Custos | Funding | Duração média |\n|---|---|---|---|---|---|---|---|---|---|';
function row(label: string, tr: LabTrade[]) {
  const s = stats(asT(tr)), bb = blockBootstrap(tr);
  const hold = mean(tr.map((x) => (x.exitT - x.entryT) / 3_600_000));
  return `| ${label} | ${s.n} | ${s.events} | ${R(s.avg)} | ${R(bb.lo)} a ${R(bb.hi)} | ${P(s.win)} | ${R(mean(tr.map((x) => x.grossR)))} | ${R(mean(tr.map((x) => -x.costR)))} | ${R(mean(tr.map((x) => -x.fundR)))} | ${hold == null ? '—' : hold < 48 ? hold.toFixed(1).replace('.', ',') + ' h' : (hold / 24).toFixed(1).replace('.', ',') + ' d'} |`;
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

// Gates fixados antes de ver resultados (docs/auditoria-2026-12.md · Gate 1 exploratório / Gate 2 fora da amostra).
export function gates(tr: LabTrade[], base: LabTrade[]) {
  const s = stats(asT(tr)), b = stats(asT(base)), bb = blockBootstrap(tr);
  const cons = tr.map((t) => withCost(t, COST_SCENARIOS[2].costRT));
  const qs = [...groupBy(tr, (t) => quarter(t.t)).values()].filter((v) => v.length >= 10);
  const posQ = qs.filter((v) => (mean(v.map((t) => t.r)) ?? 0) > 0).length;
  const list = [
    { t: 'Pelo menos 100 eventos independentes', pass: s.events >= 100, v: `${s.events}` },
    { t: 'Intervalo de 95% (blocos semanais) todo acima de zero', pass: bb.lo == null ? null : bb.lo > 0, v: `${R(bb.lo)} a ${R(bb.hi)}` },
    { t: 'Melhor do que a direção ao calhas', pass: s.avg == null || b.avg == null ? null : s.avg > b.avg, v: `${R(s.avg)} vs ${R(b.avg)}` },
    { t: 'Positivo com custos conservadores (0,30%)', pass: s.n ? (mean(cons.map((t) => t.r)) ?? 0) > 0 : null, v: R(mean(cons.map((t) => t.r))) },
    { t: 'Positivo na maioria dos trimestres', pass: qs.length >= 2 ? posQ > qs.length / 2 : null, v: `${posQ} de ${qs.length}` },
  ];
  const all = list.every((g) => g.pass === true);
  const verdict = s.n < 30 ? `**Sem leitura**: só ${s.n} trades.`
    : all ? '**Passa os gates neste período.** Se este período foi o de descoberta, o passo seguinte é o teste fora da amostra; não é prova de edge.'
    : bb.hi != null && bb.hi < 0 ? `**Sem edge**: intervalo todo abaixo de zero (${R(bb.lo)} a ${R(bb.hi)}).`
    : `**Não passa os gates.** Falha em: ${list.filter((g) => g.pass === false).map((g) => g.t.toLowerCase()).join('; ') || 'dados insuficientes'}.`;
  return { list, verdict, mde: bb.mde };
}

export function labReport(r: LabResult): string {
  const o = r.acctOpts, a = simulateAccount(r.trades, o);
  const riskGrid = [0.25, 0.5, 1, 2].map((risk) => ({ risk, a: simulateAccount(r.trades, { ...o, riskPct: risk }) }));
  const reasons = groupBy(r.trades, (t) => t.reason);
  const g = gates(r.trades, r.base);
  const scen = COST_SCENARIOS.map((c) => {
    const tr = r.trades.map((t) => withCost(t, c.costRT)), bb = blockBootstrap(tr), ac = simulateAccount(tr, o);
    return `| ${c.id} (${String(c.costRT).replace('.', ',')}%) | ${c.note} | ${R(mean(tr.map((t) => t.r)))} | ${R(bb.lo)} a ${R(bb.hi)} | ${P(ac.cagr, 1)} | ${P(-ac.maxDD, 1)} |`;
  });
  const m = r.meta;
  return `# Laboratório — ${r.strategy.name}

${r.holdout ? `> ⚠️ **Inclui o PERÍODO TRANCADO** (a partir de ${day(HOLDOUT_FROM)}). Só é válido como veredicto final de uma hipótese fixada antes.\n\n` : ''}**Hipótese:** ${r.strategy.hypothesis}

Período **${day(r.fromMs)} → ${day(r.toMs)}** · ${r.symbols.length} moedas · velas de ${r.strategy.tf} · dados ${r.source}.
Entrada ${(m?.entry ?? 'next') === 'next' ? 'na **abertura da vela seguinte** ao sinal (primeiro preço negociável)' : 'ao **preço de fecho** da vela do sinal (otimista)'} · custos base ${String(r.costRT).replace('.', ',')}% ida e volta + funding real · uma posição de cada vez por moeda.
${m ? `Reprodução: commit \`${m.commit}\` · \`${m.args}\` · gerado ${m.generatedAt}.${m.skipped ? ` Entradas falhadas (a abertura seguinte já tinha passado o stop/alvo): ${m.skipped}.` : ''}` : ''}

## Veredicto

${g.verdict}

| Gate | Resultado | Valor |
|---|---|---|
${g.list.map((x) => `| ${x.t} | ${ok(x.pass)} | ${x.v} |`).join('\n')}

Efeito mínimo detetável com estes dados (80% de potência): ${R(g.mde)} por trade. Um edge real menor do que isto não se distingue de zero aqui.

${HEAD}
${row('Estratégia', r.trades)}
${row('Baseline: direção ao calhas', r.base)}

- Saídas: ${[...reasons.entries()].map(([k, v]) => `${k} ${v.length} (${P(v.length / (r.trades.length || 1))})`).join(' · ') || '—'}.
- O intervalo usa bootstrap por semanas: trades da mesma semana são reamostrados juntos (correlação entre moedas e posições sobrepostas).

## Sensibilidade aos custos

| Cenário | Pressuposto | R médio | IC 95% | Retorno anual (conta) | Pior queda |
|---|---|---|---|---|---|
${scen.join('\n')}

## Conta simulada

Capital inicial ${o.capital} · risco ${String(o.riskPct).replace('.', ',')}% do capital atual por trade (capitalização) · máx. ${o.maxPos} posições · alavancagem máx. ${o.maxLev}× · custos base.

| Capital final | Retorno total | Retorno anual | Pior queda | Maior período abaixo do máximo | Trades feitos | Ignorados (limites) |
|---|---|---|---|---|---|---|
| ${a.final.toFixed(0)}${a.ruined ? ' (ruína)' : ''} | ${P(a.totalRet, 1)} | ${P(a.cagr, 1)} | ${P(-a.maxDD, 1)} | ${a.underwaterDays.toFixed(0)} dias | ${a.taken} | ${a.skipped} |

Sensibilidade ao risco por trade (o resto igual):

| Risco por trade | Retorno total | Retorno anual | Pior queda |
|---|---|---|---|
${riskGrid.map((x) => `| ${String(x.risk).replace('.', ',')}% | ${P(x.a.totalRet, 1)} | ${P(x.a.cagr, 1)} | ${P(-x.a.maxDD, 1)} |`).join('\n')}

### Retorno por mês

${monthlyGrid(a)}

## Estabilidade (por trimestre)

${table(groupBy(r.trades, (t) => quarter(t.t)))}

## Por setup

${table(groupBy(r.trades, (t) => t.setup), 'n')}

## Por direção

${table(groupBy(r.trades, (t) => t.dir > 0 ? 'long' : 'short'))}

## Por moeda

${table(groupBy(r.trades, (t) => t.symbol), 'n')}
`;
}
