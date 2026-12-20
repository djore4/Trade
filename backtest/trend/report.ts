// backtest/trend/report.ts — configurações pré-registadas e relatório da tendência a 3–7 dias e do regime (puro).
import { COST_SCENARIOS } from '../lab/stats.ts';
import type { PortConfig, PortStats } from '../portfolio/core.ts';
import { beCost, f2, pc, pn, type Gate, type PortResult } from '../portfolio/report.ts';

// docs/preregisto-tendencia-regime.md — não mudar depois de ver resultados.
export const MAIN_ID = 'tsm-w', REF_ID = 'hold-w';
const w = { stepH: 24, rebalEvery: 7, weighting: 'ivol', q: 0.2 } as const, BTC = { symbols: ['BTCUSDT'], minN: 1 };
export const GRID: PortConfig[] = [
  { id: 'tsm-w', signal: 'tsmom', ...w },
  { id: 'tsm-3d', signal: 'tsmom', ...w, rebalEvery: 3 },
  { id: 'tsm-w-long', signal: 'tsmom-long', ...w },
  { id: 'xsm-w', signal: 'xsmom', ...w },
  { id: 'btc-tsm-w', signal: 'tsmom', ...w, ...BTC },
  { id: 'hold-w', signal: 'hold', ...w },
  { id: 'btc-hold', signal: 'hold', ...w, ...BTC },
  { id: 'random-ts-w', signal: 'random-ts', ...w, seed: 42 },
];
const ROLE: Record<string, string> = { 'tsm-w': 'principal', 'hold-w': 'referência', 'btc-hold': 'referência', 'random-ts-w': 'controlo' };

export function trendGates(b: PortStats, cons: PortStats, ref: PortStats | null): Gate[] {
  const yp = b.byYear.filter((y) => y.net > 0).length, y22 = b.byYear.find((y) => y.y === '2022');
  return [
    { id: 'G1', text: 'Sharpe líquido com IC 95% acima de zero', pass: b.sharpeLo > 0, value: `${f2(b.sharpe)} [${f2(b.sharpeLo)}; ${f2(b.sharpeHi)}]` },
    { id: 'G2', text: 'Retorno anual positivo com custos conservadores (0,30%)', pass: cons.annNet > 0, value: pc(cons.annNet) },
    { id: 'G3', text: '≥ 60% dos anos positivos e positivo em 2022 (ano de queda)', pass: yp / b.byYear.length >= 0.6 && !!y22 && y22.net > 0, value: `${yp}/${b.byYear.length} anos · 2022 ${y22 ? pc(y22.net) : '—'}` },
    { id: 'G4', text: 'Sharpe acima do mercado sem fazer nada (hold-w)', pass: !!ref && b.sharpe > ref.sharpe, value: ref ? `${f2(b.sharpe)} vs ${f2(ref.sharpe)}` : '—' },
    { id: 'G5', text: 'Pior queda ≤ 25% a 15% de volatilidade (provisório)', pass: b.maxDD <= 0.25, value: pc(b.maxDD, 0) },
  ];
}

// Pré-registo: todos os gates → candidata a dinheiro (depois do período trancado e do paper);
// G2 + G3 + G5 e Sharpe ≥ 0,5 → candidata a paper; o resto → rejeitada.
export function verdict(gs: Gate[], b: PortStats): string {
  const ok = (id: string) => gs.find((g) => g.id === id)!.pass;
  if (gs.every((g) => g.pass)) return 'passa todos os gates → candidata ao período trancado e a paper trading';
  if (ok('G2') && ok('G3') && ok('G5') && b.sharpe >= 0.5) return 'candidata a paper trading (nível intermédio: falha o IC, mas o resto aguenta)';
  return 'rejeitada';
}

export interface StratIn { ann: number; sharpe: number; n: number }
export interface RegimeRow {
  id: string; label: string; state: string; days: number; episodes: number;
  nW: number; btcW: number; btcT: number | null; altW: number; altT: number | null;
  main: StratIn | null; hold: StratIn | null;
}
export interface TodayRow { id: string; label: string; value: string; state: string | null; note: string }

const tt = (x: number | null) => x == null ? '—' : (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(1).replace('.', ',');
const ws = (x: number) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2).replace('.', ',') + '%';

export function trendReport(res: PortResult[], reg: RegimeRow[], today: TodayRow[], meta: {
  commit: string; args: string; universe: string; fromMs: number; toMs: number; generatedAt: string; holdout: boolean; macroNote: string;
}): string {
  const d = (t: number) => new Date(t).toISOString().slice(0, 10);
  const L: string[] = [];
  const ref = res.find((r) => r.cfg.id === REF_ID)?.byCost.base ?? null;
  L.push(`# Tendência a 3–7 dias e regime de mercado${meta.holdout ? ' — PERÍODO TRANCADO' : ''}`, '');
  L.push(`Período **${d(meta.fromMs)} → ${d(meta.toMs)}** · ${meta.universe}`);
  L.push(`Gerado ${meta.generatedAt} · commit \`${meta.commit}\` · \`${meta.args}\``, '');
  L.push('> **Pré-registo:** `docs/preregisto-tendencia-regime.md`. Exposição bruta 1× (sem alavancagem); o Sharpe não depende disso. ' +
    'A pior queda é medida com a estratégia escalada para 15% de volatilidade anual. Intervalos por bootstrap de blocos semanais.', '');

  L.push('## 1. Todas as configurações (custos base 0,17% ida e volta)', '');
  L.push('| Configuração | Bruto/ano | Custos/ano | Funding/ano | **Líquido/ano** | Sharpe líquido [IC 95%] | Líquido c/ 0,30% | β BTC | Rotação/ano | Custo de equilíbrio | Trim. positivos | Pior queda (15% vol) |');
  L.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const r of res) {
    const b = r.byCost.base, c = r.byCost.conservador, role = ROLE[r.cfg.id];
    L.push(`| \`${r.cfg.id}\`${role ? ` (${role})` : ''} | ${pc(b.annGross)} | −${pn(b.annCost)} | ${b.annFund > 0 ? '−' : '+'}${pn(b.annFund)} | **${pc(b.annNet)}** | ${f2(b.sharpe)} [${f2(b.sharpeLo)}; ${f2(b.sharpeHi)}] | ${pc(c.annNet)} | ${f2(b.beta)} | ${Math.round(b.turnoverYr)}× | ${beCost(b)} | ${Math.round(b.posQ * 100)}% | ${pn(b.maxDD, 0)} |`);
  }
  L.push('', 'Sem alavancagem, as estratégias direcionais têm a volatilidade do mercado (60–80%/ano): compara pelo **Sharpe**, não pelo retorno. ' +
    '`tsm-w-long` fica em dinheiro nas moedas em queda (exposição média < 1×). `xsm-w` é neutra ao mercado (long 20% com mais tendência, short 20% com menos).', '');

  const main = res.find((r) => r.cfg.id === MAIN_ID) ?? res[0];
  const best = res.filter((r) => !ROLE[r.cfg.id] || r.cfg.id === MAIN_ID).reduce((a, b) => b.byCost.base.sharpe > a.byCost.base.sharpe ? b : a);
  for (const r of best === main ? [main] : [main, best]) {
    const b = r.byCost.base;
    L.push(`## ${r === main ? '2' : '3'}. \`${r.cfg.id}\`${r === main ? ' — configuração principal' : ' — a melhor na descoberta (escolhida depois de ver: só conta no período trancado)'}`, '');
    L.push('**Gates** (custos base):', '', '| Gate | Critério | Valor | |', '|---|---|---:|:---:|');
    const gs = trendGates(b, r.byCost.conservador, ref);
    for (const g of gs) L.push(`| ${g.id} | ${g.text} | ${g.value} | ${g.pass ? '✅' : '❌'} |`);
    L.push('', `**Veredicto:** ${verdict(gs, b)}`);
    L.push('', '**Por cenário de custos:**', '', '| Cenário | Custo ida e volta | Líquido/ano | Sharpe [IC 95%] |', '|---|---:|---:|---:|');
    for (const c of COST_SCENARIOS) { const s = r.byCost[c.id]; L.push(`| ${c.id} | ${c.costRT.toFixed(2).replace('.', ',')}% | ${pc(s.annNet)} | ${f2(s.sharpe)} [${f2(s.sharpeLo)}; ${f2(s.sharpeHi)}] |`); }
    L.push('', '**Por ano** (líquido, custos base, sem alavancagem; 2020 e 2026 são parciais):', '');
    L.push('| ' + b.byYear.map((y) => y.y).join(' | ') + ' |', '|' + b.byYear.map(() => '---:').join('|') + '|', '| ' + b.byYear.map((y) => pc(y.net)).join(' | ') + ' |', '');
    L.push('**Por trimestre:**', '');
    L.push('| ' + b.byQ.map((q) => q.q).join(' | ') + ' |', '|' + b.byQ.map(() => '---:').join('|') + '|', '| ' + b.byQ.map((q) => pc(q.net)).join(' | ') + ' |', '');
    L.push(`**Pernas** (bruto, por ano): long ${pc(r.legs.long / r.legs.years)} · short ${pc(r.legs.short / r.legs.years)}. ` +
      `Volatilidade anual sem alavancagem ${pn(b.annVol)} · alavancagem para 15% de vol ${b.lev.toFixed(2).replace('.', ',')}×.`, '');
  }

  L.push('## 4. Regime de mercado (diagnóstico; nenhum filtro entrou na estratégia)', '');
  L.push(`Fontes: ${meta.macroNote}`, '');
  L.push('Cada dia é marcado com o estado conhecido nesse dia (com atraso de publicação). **Episódios** = sequências de ≥ 14 dias seguidos no mesmo estado: ' +
    'é o número de vezes independentes que o regime aconteceu. **BTC/sem.** e **Alts/sem.** = retorno médio nos 7 dias seguintes, amostrado às segundas (sem sobreposição); ' +
    'alts = média simples dos membros do universo sem o BTC. **t** = diferença para as outras semanas, em erros-padrão (|t| < 2 é ruído). ' +
    'As duas últimas colunas são o Sharpe anualizado de `tsm-w` e de `hold-w` nos dias com esse estado.', '');
  L.push('| Variável | Estado | Dias | Episódios | Semanas | BTC/sem. | t | Alts/sem. | t | `tsm-w` Sharpe | `hold-w` Sharpe |');
  L.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const r of reg) {
    L.push(`| ${r.label} | ${r.state} | ${r.days} | ${r.episodes} | ${r.nW} | ${ws(r.btcW)} | ${tt(r.btcT)} | ${ws(r.altW)} | ${tt(r.altT)} | ${r.main ? f2(r.main.sharpe) : '—'} | ${r.hold ? f2(r.hold.sharpe) : '—'} |`);
  }
  L.push('', '## 5. Onde estamos hoje', '');
  L.push('| Variável | Valor | Estado | Nota |', '|---|---:|---|---|');
  for (const r of today) L.push(`| ${r.label} | ${r.value} | ${r.state ?? 'sem informação'} | ${r.note} |`);
  L.push('', 'Só descreve o estado: nenhum retorno do período trancado foi calculado.', '');
  return L.join('\n');
}
