// backtest/cascade/report.ts — relatório do Cascade Fade (reaproveita a estatística e os gates I1–I6 do range).
import { summarize as sumRange, type Summary } from '../range/report.ts';
import type { RTrade, Variant } from '../range/core.ts';
import { MAIN_ID, VARIANT_NAMES, type CVariant } from './core.ts';

export function summarize(v: CVariant, tr: RTrade[], rndMeans: number[], fromMs: number, toMs: number): Summary {
  // O resumo do range só usa o id da variante; a estrutura é a mesma (trades em R, carteira, gates I1–I6).
  return sumRange(v as unknown as Variant, tr, rndMeans, fromMs, toMs);
}

const f2 = (x: number | null | undefined, d = 2) => x == null || !isFinite(x) ? '—' : (x >= 0 ? '+' : '') + x.toFixed(d).replace('.', ',');
const pc = (x: number | null | undefined, d = 1) => x == null || !isFinite(x) ? '—' : (x >= 0 ? '+' : '') + (100 * x).toFixed(d).replace('.', ',') + '%';
const pn = (x: number, d = 1) => (100 * x).toFixed(d).replace('.', ',') + '%';

export function cascadeReport(res: Summary[], meta: { from: string; to: string; symbols: string[]; commit: string; secs: number; coverage: Record<string, string>; events: Record<string, number> }): string {
  const main = res.find((s) => s.id === MAIN_ID)!;
  const L: string[] = [];
  L.push('# Cascade Fade com entrada maker — backtest pré-registado', '');
  L.push(`Período ${meta.from} → ${meta.to} · ${meta.symbols.length} moedas · velas de 3 min e OI a 5 min da Binance · commit ${meta.commit} · ${meta.secs.toFixed(0)} s`, '');
  L.push(`Pré-registo: docs/preregisto-cascade-fade.md. Principal: **${MAIN_ID}** → **${main.verdict}**.`, '');
  L.push('## Todas as variantes (custos base)', '');
  L.push('| Variante | Eventos | Trades | Por semana | Acerto | Ganho/perda médios (R) | Bruto | Custos | Funding | Líquido | IC 95% | Conservador | Aleatório (média / máx.) | Conta: total | Pior queda | Veredicto |');
  L.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---|');
  for (const s of res) {
    const rnd = s.rnd.seeds ? `${f2(s.rnd.mean, 3)} / ${f2(s.rnd.max, 3)}` : '—';
    L.push(`| ${s.id === MAIN_ID ? '**' + s.id + '**' : s.id} ${VARIANT_NAMES[s.id] ?? ''} | ${meta.events[s.id] ?? '—'} | ${s.n} | ${s.trPerWeek.toFixed(1).replace('.', ',')} | ${pn(s.win, 0)} | ${f2(s.avgWin)} / ${f2(s.avgLoss)} | ${f2(s.gross, 3)} | ${f2(-s.cost, 3)} | ${f2(-s.fund, 3)} | **${f2(s.net, 3)}** | [${f2(s.ci.lo, 3)}; ${f2(s.ci.hi, 3)}] | ${f2(s.netCons, 3)} | ${rnd} | ${pc(s.book.totalRet, 0)} | ${pn(s.book.maxDD, 0)} | ${s.id === MAIN_ID ? s.verdict.split(' (')[0] : '(leitura)'} |`);
  }
  L.push('', 'R por trade: 1 R = distância do stop planeada na ordem. Bruto − custos − funding = líquido. "Conta" = 1000 de capital, risco de 1% por trade, máx. 3 posições (2 no mesmo sentido), travão de −3 R por dia. O controlo de direção aleatória (20 sementes) corre só sobre a principal; as outras variantes não têm veredicto próprio.', '');
  const s = main;
  L.push(`## Principal: ${s.id} — ${VARIANT_NAMES[s.id]}`, '');
  L.push('| Gate | Critério | Resultado |', '|---|---|---|');
  for (const g of s.gates) L.push(`| ${g.id} | ${g.label} | ${g.ok ? '✅' : '❌'} |`);
  L.push('', `- Trades: ${s.n} em ${s.days} dias; stop médio ${s.stopPct.toFixed(2).replace('.', ',')}%; saídas: ${Object.entries(s.reasons).map(([k, n]) => `${k} ${n}`).join(', ')}.`);
  L.push(`- Long: ${s.long.n} trades, ${f2(s.long.net, 3)} R · Short: ${s.short.n} trades, ${f2(s.short.net, 3)} R.`);
  L.push(`- Custo de equilíbrio (ida e volta, % do nocional): ${s.beCost == null ? 'nenhum (o bruto já é negativo)' : s.beCost.toFixed(3).replace('.', ',') + '%'} · cenário otimista: ${f2(s.netOpt, 3)} R.`);
  L.push(`- Conta: ${pc(s.book.totalRet, 0)} no total (${s.book.cagr == null ? '—' : pc(s.book.cagr, 0) + '/ano'}), pior queda ${pn(s.book.maxDD, 0)}, ${s.book.qPos}/${s.book.qN} trimestres positivos (pior ${pc(s.book.qWorst, 0)}), ${s.book.taken} trades feitos, ${s.book.skipped} recusados (${s.book.braked} pelo travão), ${s.book.liq} liquidações.`);
  L.push(`- Por ano: ${Object.entries(s.byYear).map(([y, x]) => `${y} ${f2(x.net, 3)} (${x.n})`).join(' · ')}`);
  L.push(`- Por moeda: ${Object.entries(s.bySym).sort((a, b) => b[1].net - a[1].net).map(([k, x]) => `${k.replace('USDT', '')} ${f2(x.net, 2)} (${x.n})`).join(' · ')}`, '');
  L.push('## Cobertura', '', Object.entries(meta.coverage).map(([k, x]) => `${k.replace('USDT', '')}: ${x}`).join(' · '), '');
  return L.join('\n');
}
