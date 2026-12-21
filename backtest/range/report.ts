// backtest/range/report.ts — estatística, gates I1–I6 e relatório do range trading (puro).
import { blockBootstrap, FEE_SCENARIOS, withFees } from '../lab/stats.ts';
import { MAIN_ID, simulateBook, type RTrade, type Variant } from './core.ts';

const DAY = 86_400_000;
const mean = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;

export interface Summary {
  id: string; v: Variant; n: number; days: number; win: number; avgWin: number; avgLoss: number;
  gross: number; cost: number; fund: number; net: number; netOpt: number; netCons: number;
  ci: { lo: number | null; hi: number | null }; rnd: { mean: number; max: number; min: number; seeds: number };
  book: { totalRet: number; cagr: number | null; maxDD: number; taken: number; skipped: number; braked: number; liq: number; qPos: number; qN: number; qWorst: number };
  reasons: Record<string, number>; long: { n: number; net: number }; short: { n: number; net: number };
  byYear: Record<string, { n: number; net: number }>; bySym: Record<string, { n: number; net: number }>;
  stopPct: number; trPerWeek: number; beCost: number | null;
  gates: { id: string; ok: boolean; label: string }[]; verdict: string;
}

export function summarize(v: Variant, tr: RTrade[], rndMeans: number[], fromMs: number, toMs: number): Summary {
  const n = tr.length, r = tr.map((t) => t.r);
  const wins = tr.filter((t) => t.r > 0), loss = tr.filter((t) => t.r <= 0);
  const opt = tr.map((t) => withFees(t, FEE_SCENARIOS.otimista).r), cons = tr.map((t) => withFees(t, FEE_SCENARIOS.conservador).r);
  const bb = blockBootstrap(tr);
  const book = simulateBook(tr);
  const qs = [...book.quarters.values()];
  const reasons: Record<string, number> = {};
  for (const t of tr) reasons[t.reason] = (reasons[t.reason] ?? 0) + 1;
  const grp = (key: (t: RTrade) => string) => {
    const m: Record<string, { n: number; net: number }> = {};
    for (const t of tr) { const k = key(t); const x = m[k] ?? { n: 0, net: 0 }; x.n++; x.net += t.r; m[k] = x; }
    for (const k in m) m[k].net /= m[k].n;
    return m;
  };
  const L = tr.filter((t) => t.dir > 0), S = tr.filter((t) => t.dir < 0);
  const gross = mean(tr.map((t) => t.grossR)), fund = mean(tr.map((t) => t.fundR));
  // custo (% do nocional, ida e volta) que leva o R médio a zero: bruto − funding = custo/stop médio
  const invStop = mean(tr.map((t) => 1 / t.stopPct));
  const s: Summary = {
    id: v.id, v, n, days: new Set(tr.map((t) => Math.floor(t.entryT / DAY))).size,
    win: n ? wins.length / n : 0, avgWin: mean(wins.map((t) => t.r)), avgLoss: mean(loss.map((t) => t.r)),
    gross, cost: mean(tr.map((t) => t.costR)), fund, net: mean(r), netOpt: mean(opt), netCons: mean(cons),
    ci: { lo: bb.lo, hi: bb.hi },
    rnd: { mean: mean(rndMeans), max: rndMeans.length ? Math.max(...rndMeans) : NaN, min: rndMeans.length ? Math.min(...rndMeans) : NaN, seeds: rndMeans.length },
    book: { totalRet: book.totalRet, cagr: book.cagr, maxDD: book.maxDD, taken: book.taken, skipped: book.skipped, braked: book.braked, liq: book.liq,
      qPos: qs.filter((q) => q > 0).length, qN: qs.length, qWorst: qs.length ? Math.min(...qs) : 0 },
    reasons, long: { n: L.length, net: mean(L.map((t) => t.r)) }, short: { n: S.length, net: mean(S.map((t) => t.r)) },
    byYear: grp((t) => new Date(t.entryT).getUTCFullYear().toString()), bySym: grp((t) => t.symbol),
    stopPct: mean(tr.map((t) => t.stopPct)), trPerWeek: n / ((toMs - fromMs) / (7 * DAY)),
    beCost: invStop > 0 && gross - fund > 0 ? (gross - fund) / invStop : null,
    gates: [], verdict: '',
  };
  s.gates = rangeGates(s);
  s.verdict = verdict(s);
  return s;
}

export function rangeGates(s: Summary) {
  return [
    { id: 'I1', ok: s.net > 0 && s.ci.lo != null && s.ci.lo > 0, label: 'R médio líquido > 0 com IC 95% acima de 0' },
    { id: 'I2', ok: s.netCons > 0, label: 'R médio líquido > 0 no cenário conservador' },
    { id: 'I3', ok: s.rnd.seeds > 0 && s.net > s.rnd.max, label: 'acima do máximo das sementes de direção aleatória' },
    { id: 'I4', ok: s.book.qN > 0 && s.book.qPos / s.book.qN >= 0.6 && s.book.qWorst > -0.15, label: '≥ 60% dos trimestres positivos e nenhum pior que −15%' },
    { id: 'I5', ok: s.book.maxDD <= 0.25 && s.book.liq === 0, label: 'pior queda ≤ 25% e zero liquidações' },
    { id: 'I6', ok: s.n >= 300 && s.days >= 100, label: '≥ 300 trades em ≥ 100 dias' },
  ];
}

export function verdict(s: Summary): string {
  const g = Object.fromEntries(s.gates.map((x) => [x.id, x.ok]));
  if (s.gates.every((x) => x.ok)) return 'candidata (passa todos os gates; falta o período trancado e o paper trading)';
  if (g.I2 && g.I4 && g.I5 && s.net >= 0.05) return 'candidata a paper (nível intermédio)';
  return 'rejeitada';
}

const f2 = (x: number | null | undefined, d = 2) => x == null || !isFinite(x) ? '—' : (x >= 0 ? '+' : '') + x.toFixed(d).replace('.', ',');
const pc = (x: number | null | undefined, d = 1) => x == null || !isFinite(x) ? '—' : (x >= 0 ? '+' : '') + (100 * x).toFixed(d).replace('.', ',') + '%';
const pn = (x: number, d = 1) => (100 * x).toFixed(d).replace('.', ',') + '%';
const NAMES: Record<string, string> = { A: 'Toque (limite)', B: 'Rejeição 3 min', C: 'Furo e recuperação', brk: 'Rutura (controlo)' };
export const variantName = (v: Variant) => v.entry === 'brk' ? `${NAMES.brk}, ${v.ctx === 'a' ? 'ambos' : 'a favor'}` :
  `${NAMES[v.entry]}, alvo ${v.target === 'mid' ? 'meio' : 'longe'}, ${v.ctx === 'a' ? 'ambos os lados' : 'nunca contra a tendência'}`;

export function rangeReport(res: Summary[], meta: { from: string; to: string; symbols: string[]; commit: string; secs: number; coverage: Record<string, string> }): string {
  const main = res.find((s) => s.id === MAIN_ID)!;
  const best = [...res].filter((s) => s.v.entry !== 'brk').sort((a, b) => b.net - a.net)[0];
  const L: string[] = [];
  L.push(`# Range trading 15 min / 3 min — backtest pré-registado`, '');
  L.push(`Período ${meta.from} → ${meta.to} · ${meta.symbols.length} moedas · velas de 3 min da Binance · commit ${meta.commit} · ${meta.secs.toFixed(0)} s`, '');
  L.push(`Pré-registo: docs/preregisto-range-3m.md. Principal: **${MAIN_ID}** (${variantName(main.v)}) → **${main.verdict}**.`, '');
  L.push('## Todas as variantes (custos base)', '');
  L.push('| Variante | Trades | Por semana | Acerto | Ganho/perda médios (R) | Bruto | Custos | Funding | Líquido | IC 95% | Conservador | Aleatório (média / máx.) | Conta: total | Pior queda | Veredicto |');
  L.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---|');
  for (const s of res) {
    L.push(`| ${s.id === MAIN_ID ? '**' + s.id + '**' : s.id} | ${s.n} | ${s.trPerWeek.toFixed(1).replace('.', ',')} | ${pn(s.win, 0)} | ${f2(s.avgWin)} / ${f2(s.avgLoss)} | ${f2(s.gross, 3)} | ${f2(-s.cost, 3)} | ${f2(-s.fund, 3)} | **${f2(s.net, 3)}** | [${f2(s.ci.lo, 3)}; ${f2(s.ci.hi, 3)}] | ${f2(s.netCons, 3)} | ${f2(s.rnd.mean, 3)} / ${f2(s.rnd.max, 3)} | ${pc(s.book.totalRet, 0)} | ${pn(s.book.maxDD, 0)} | ${s.verdict.split(' (')[0]} |`);
  }
  L.push('', 'R por trade: 1 R = distância do stop. Bruto − custos − funding = líquido. "Conta" = 1000 de capital, risco de 1% por trade, máx. 3 posições (2 no mesmo sentido), travão de −3 R por dia.', '');
  for (const s of [main, ...(best.id !== main.id ? [best] : [])]) {
    L.push(`## ${s.id === main.id ? 'Principal' : 'Melhor das 12 (escolhida depois de ver — suspeita)'}: ${s.id} — ${variantName(s.v)}`, '');
    L.push('| Gate | Critério | Resultado |', '|---|---|---|');
    for (const g of s.gates) L.push(`| ${g.id} | ${g.label} | ${g.ok ? '✅' : '❌'} |`);
    L.push('', `- Trades: ${s.n} em ${s.days} dias; stop médio ${s.stopPct.toFixed(2).replace('.', ',')}%; saídas: ${Object.entries(s.reasons).map(([k, n]) => `${k} ${n}`).join(', ')}.`);
    L.push(`- Long: ${s.long.n} trades, ${f2(s.long.net, 3)} R · Short: ${s.short.n} trades, ${f2(s.short.net, 3)} R.`);
    L.push(`- Custo de equilíbrio (ida e volta, % do nocional): ${s.beCost == null ? 'nenhum (o bruto já é negativo)' : s.beCost.toFixed(3).replace('.', ',') + '%'} · cenário otimista: ${f2(s.netOpt, 3)} R.`);
    L.push(`- Conta: ${pc(s.book.totalRet, 0)} no total (${s.book.cagr == null ? '—' : pc(s.book.cagr, 0) + '/ano'}), pior queda ${pn(s.book.maxDD, 0)}, ${s.book.qPos}/${s.book.qN} trimestres positivos (pior ${pc(s.book.qWorst, 0)}), ${s.book.taken} trades feitos, ${s.book.skipped} recusados (${s.book.braked} pelo travão), ${s.book.liq} liquidações.`);
    L.push(`- Por ano: ${Object.entries(s.byYear).map(([y, x]) => `${y} ${f2(x.net, 3)} (${x.n})`).join(' · ')}`);
    L.push(`- Por moeda: ${Object.entries(s.bySym).sort((a, b) => b[1].net - a[1].net).map(([k, x]) => `${k.replace('USDT', '')} ${f2(x.net, 2)} (${x.n})`).join(' · ')}`, '');
  }
  L.push('## Cobertura', '', Object.entries(meta.coverage).map(([k, x]) => `${k.replace('USDT', '')}: ${x}`).join(' · '), '');
  return L.join('\n');
}
