// backtest/portfolio/report.ts — configurações pré-registadas e relatório em markdown das carteiras (puro).
import { COST_SCENARIOS } from '../lab/stats.ts';
import type { PortConfig, PortStats } from './core.ts';

// docs/preregisto-carteira-ls.md — não mudar depois de ver resultados.
export const MAIN_ID = 'combo-d-ivol';
const base = { stepH: 24, rebalEvery: 1, weighting: 'ivol', q: 0.2 } as const;
export const GRID: PortConfig[] = [
  { id: 'combo-d-ivol', signal: 'combo', ...base },
  { id: 'lowvol-d-ivol', signal: 'lowvol', ...base },
  { id: 'reversal-d-ivol', signal: 'reversal', ...base },
  { id: 'combo-w-ivol', signal: 'combo', ...base, rebalEvery: 7 },
  { id: 'lowvol-w-ivol', signal: 'lowvol', ...base, rebalEvery: 7 },
  { id: 'combo-d-eq', signal: 'combo', ...base, weighting: 'equal' },
  { id: 'combo-d-ivol-buf', signal: 'combo', ...base, buffer: 0.35 },
  { id: 'random-d-ivol', signal: 'random', ...base, seed: 42 },
];

export interface Gate { id: string; text: string; pass: boolean; value: string }
export function gates(b: PortStats, cons: PortStats): Gate[] {
  const yearsPos = b.byYear.filter((y) => y.net > 0).length;
  return [
    { id: 'G1', text: 'Sharpe líquido com IC 95% acima de zero', pass: b.sharpeLo > 0, value: `${f2(b.sharpe)} [${f2(b.sharpeLo)}; ${f2(b.sharpeHi)}]` },
    { id: 'G2', text: 'Retorno anual positivo com custos conservadores', pass: cons.annNet > 0, value: pc(cons.annNet) },
    { id: 'G3', text: '≥ 3 anos positivos e ≥ 60% dos trimestres', pass: yearsPos >= Math.min(3, b.byYear.length) && b.posQ >= 0.6, value: `${yearsPos}/${b.byYear.length} anos · ${Math.round(b.posQ * 100)}% trimestres` },
    { id: 'G4', text: '|β| ao BTC ≤ 0,3', pass: Math.abs(b.beta) <= 0.3, value: f2(b.beta) },
    { id: 'G5', text: 'Pior queda ≤ 25% a 15% de volatilidade (provisório)', pass: b.maxDD <= 0.25, value: pc(b.maxDD, 0) },
  ];
}

export const f2 = (x: number) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2).replace('.', ',');
export const pc = (x: number, d = 1) => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(d).replace('.', ',') + '%';
export const pn = (x: number, d = 1) => Math.abs(x * 100).toFixed(d).replace('.', ',') + '%';

// Custo ida e volta (%) a que o líquido seria zero.
export const beCostRT = (b: PortStats, costRT = 0.17) => b.annCost > 0 ? costRT * (b.annGross - b.annFund) / b.annCost : NaN;
export const beCost = (b: PortStats) => { const x = beCostRT(b); return !Number.isFinite(x) ? '—' : x <= 0 ? 'nenhum' : x.toFixed(2).replace('.', ',') + '%'; };

export interface PortResult { cfg: PortConfig; byCost: Record<string, PortStats>; legs: { long: number; short: number; years: number } }

export function portReport(res: PortResult[], meta: { commit: string; args: string; universe: string; fromMs: number; toMs: number; generatedAt: string; holdout: boolean }): string {
  const d = (t: number) => new Date(t).toISOString().slice(0, 10);
  const L: string[] = [];
  L.push(`# Carteiras long/short entre moedas${meta.holdout ? ' — PERÍODO TRANCADO' : ''}`, '');
  L.push(`Período **${d(meta.fromMs)} → ${d(meta.toMs)}** · ${meta.universe}`);
  L.push(`Gerado ${meta.generatedAt} · commit \`${meta.commit}\` · \`${meta.args}\``, '');
  L.push('> **Pré-registo:** `docs/preregisto-carteira-ls.md` (configurações e gates fixados antes de correr). ' +
    'Retornos sem alavancagem (exposição bruta 1×: 50% long, 50% short em nocional médio). Sharpe não depende da alavancagem; ' +
    'a pior queda é medida com a carteira escalada para 15% de volatilidade anual. Intervalos por bootstrap de blocos semanais.', '');

  L.push('## 1. Todas as configurações (custos base 0,17% ida e volta)', '');
  L.push('| Configuração | Bruto/ano | Custos/ano | Funding/ano | **Líquido/ano** | Sharpe líquido [IC 95%] | Líquido c/ 0,30% | β BTC | Rotação/ano | Custo de equilíbrio | Trim. positivos | Pior queda (15% vol) |');
  L.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const r of res) {
    const b = r.byCost.base, c = r.byCost.conservador;
    const tag = r.cfg.id === MAIN_ID ? ' (principal)' : r.cfg.signal === 'random' ? ' (controlo)' : '';
    L.push(`| \`${r.cfg.id}\`${tag} | ${pc(b.annGross)} | −${pn(b.annCost)} | ${b.annFund > 0 ? '−' : '+'}${pn(b.annFund)} | **${pc(b.annNet)}** | ${f2(b.sharpe)} [${f2(b.sharpeLo)}; ${f2(b.sharpeHi)}] | ${pc(c.annNet)} | ${f2(b.beta)} | ${Math.round(b.turnoverYr)}× | ${beCost(b)} | ${Math.round(b.posQ * 100)}% | ${pn(b.maxDD, 0)} |`);
  }
  L.push('', 'Rotação/ano = nocional transacionado por ano em múltiplos da equity. Com 0,17% ida e volta, cada 100× de rotação custa 8,5% ao ano. ' +
    '**Custo de equilíbrio** = custo ida e volta a que o líquido seria zero (bruto − funding = custos). Abaixo de 0,08% só com ordens limite e quase sem slippage. ' +
    'Nota: com volatilidade de ~21%/ano e 3,4 anos, o erro-padrão do retorno anual é ~11 pontos; diferenças de bruto menores que isso são ruído (vê o controlo aleatório).', '');

  const main = res.find((r) => r.cfg.id === MAIN_ID) ?? res[0];
  const best = res.filter((r) => r.cfg.signal !== 'random').reduce((a, b) => b.byCost.base.sharpe > a.byCost.base.sharpe ? b : a);
  for (const r of best === main ? [main] : [main, best]) {
    const b = r.byCost.base;
    L.push(`## ${r === main ? '2' : '3'}. \`${r.cfg.id}\`${r === main ? ' — configuração principal' : ' — a melhor na descoberta (escolhida depois de ver: só conta no período trancado)'}`, '');
    L.push('**Gates** (custos base):', '');
    L.push('| Gate | Critério | Valor | |', '|---|---|---:|:---:|');
    for (const g of gates(b, r.byCost.conservador)) L.push(`| ${g.id} | ${g.text} | ${g.value} | ${g.pass ? '✅' : '❌'} |`);
    L.push('', '**Por cenário de custos:**', '');
    L.push('| Cenário | Custo ida e volta | Líquido/ano | Sharpe [IC 95%] |', '|---|---:|---:|---:|');
    for (const c of COST_SCENARIOS) { const s = r.byCost[c.id]; L.push(`| ${c.id} | ${c.costRT.toFixed(2).replace('.', ',')}% | ${pc(s.annNet)} | ${f2(s.sharpe)} [${f2(s.sharpeLo)}; ${f2(s.sharpeHi)}] |`); }
    L.push('', '**Por ano** (líquido, custos base, sem alavancagem):', '');
    L.push('| ' + b.byYear.map((y) => y.y).join(' | ') + ' |', '|' + b.byYear.map(() => '---:').join('|') + '|', '| ' + b.byYear.map((y) => pc(y.net)).join(' | ') + ' |', '');
    L.push('**Por trimestre:**', '');
    L.push('| ' + b.byQ.map((q) => q.q).join(' | ') + ' |', '|' + b.byQ.map(() => '---:').join('|') + '|', '| ' + b.byQ.map((q) => pc(q.net)).join(' | ') + ' |', '');
    L.push(`**Pernas** (bruto, por ano): long ${pc(r.legs.long / r.legs.years)} · short ${pc(r.legs.short / r.legs.years)}. ` +
      `Alavancagem para 15% de vol: ${b.lev.toFixed(1).replace('.', ',')}× · volatilidade anual sem alavancagem ${pn(b.annVol)}.`, '');
  }
  return L.join('\n');
}
