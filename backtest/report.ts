// backtest/report.ts — junta as peças do engine.ts e escreve o relatório em Markdown (puro: testável).
import {
  baselines, buildConfig, evaluateSeries, groupBy, H1, quarter, signals, stats,
  type Knobs, type Obs, type Series, type Stats, type Trade,
} from './engine.ts';

export interface Result {
  fromMs: number; toMs: number; sens: string; source: string; symbols: string[]; knobs: Knobs;
  steps: number; obs: number; lsrCov: number; oiCov: number;
  trades: Trade[]; base: { A: Trade[]; B: Trade[] };
  grid: { score: number; conf: number; s: Stats }[];
}

export function runBacktest(series: Series[], o: { fromMs: number; toMs: number; sens: string; log?: (m: string) => void; source?: string }): Result {
  const cfg = buildConfig({ sensitivity: o.sens, capital: 100, leverage: 12, riskPct: 0.75 });
  const knobs: Knobs = { score: cfg.scoreThreshold, conf: cfg.minConfidence, stop: cfg.maxStopPct };
  const by = new Map(series.map((s) => [s.symbol, s]));
  const obs: Obs[] = [];
  let steps = 0;
  for (const s of series) {
    const t0 = Date.now();
    const ob = evaluateSeries(s, cfg, o.fromMs, o.toMs);
    steps += s.k15.filter((b) => b.t + 900_000 >= o.fromMs && b.t + 900_000 <= o.toMs).length;
    obs.push(...ob);
    o.log?.(`  ${s.symbol}: ${ob.length} leituras com direção (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }
  obs.sort((a, b) => a.t - b.t);
  const trades = signals(obs, by, knobs);
  const base = baselines(obs, by, knobs, cfg, Math.max(500, trades.length * 5));
  const grid: Result['grid'] = [];
  for (const score of [16, 22, 30]) for (const conf of [3.0, 3.5, 4.0]) grid.push({ score, conf, s: stats(signals(obs, by, { ...knobs, score, conf })) });
  return {
    fromMs: o.fromMs, toMs: o.toMs, sens: o.sens, source: o.source ?? '—', symbols: series.map((s) => s.symbol), knobs, steps, obs: obs.length,
    lsrCov: obs.length ? obs.filter((x) => x.hasLsr).length / obs.length : 0,
    oiCov: obs.length ? obs.filter((x) => x.hasOi).length / obs.length : 0,
    trades, base, grid,
  };
}

const f = (v: number | null | undefined, d = 2) => v == null || !isFinite(v) ? '—' : (v >= 0 && d === 3 ? '+' : '') + v.toFixed(d).replace('.', ',');
const R = (v: number | null | undefined) => v == null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(3).replace('.', ',')} R`;
const P = (v: number | null | undefined) => v == null ? '—' : `${Math.round(v * 100)}%`;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

// Veredicto pelos critérios fixados antes de correr (ver README): o intervalo de 95% por evento decide.
export function verdict(s: Stats, base: Stats): string {
  if (s.n < 30) return `**Sem leitura**: só ${s.n} sinais (mínimo 30). O motor quase não dispara neste período.`;
  if (s.events < 100) {
    if (s.hi != null && s.hi < 0) return `**Negativo**, já com confiança, apesar de só ${s.events} eventos independentes: o intervalo de 95% fica todo abaixo de zero.`;
    return `**Inconclusivo**: ${s.events} eventos independentes (mínimo 100 para um veredicto). Intervalo de 95%: ${R(s.lo)} a ${R(s.hi)}.`;
  }
  if (s.lo != null && s.lo > 0 && s.avg! > (base.avg ?? 0)) return `**Edge estatístico**: intervalo de 95% acima de zero (${R(s.lo)} a ${R(s.hi)}) e melhor que a baseline. Confirmar fora da amostra antes de acreditar.`;
  if (s.hi != null && s.hi < 0) return `**Sem edge**: intervalo de 95% todo abaixo de zero (${R(s.lo)} a ${R(s.hi)}). Depois de custos, o motor perde dinheiro.`;
  return `**Sem edge demonstrado**: o intervalo de 95% inclui zero (${R(s.lo)} a ${R(s.hi)}).`;
}

function row(label: string, s: Stats) {
  return `| ${label} | ${s.n} | ${s.events} | ${R(s.avg)} | ${R(s.lo)} a ${R(s.hi)} | ${P(s.win)} | ${f(s.sum, 1)} | ${f(s.maxDD, 1)} |`;
}
const HEAD = '| | Sinais | Eventos | R médio | IC 95% (por evento) | Acerto | Soma R | Pior queda R |\n|---|---|---|---|---|---|---|---|';

function table(groups: Map<string, Trade[]>, min = 1, sort: 'key' | 'n' = 'key') {
  const rows = [...groups.entries()].filter(([, v]) => v.length >= min);
  rows.sort(sort === 'key' ? (a, b) => a[0].localeCompare(b[0]) : (a, b) => b[1].length - a[1].length);
  return `${HEAD}\n${rows.map(([k, v]) => row(k, stats(v))).join('\n')}`;
}

export function report(r: Result): string {
  const s = stats(r.trades), A = stats(r.base.A), B = stats(r.base.B);
  const hits = groupBy(r.trades, (t) => t.hit);
  const be = s.avgCostR != null ? (1 + s.avgCostR) / 2 : null;   // acerto de empate com TP1≈1R e custos
  return `# Backtest CryptoScan — motor ${r.sens}

Período **${day(r.fromMs)} → ${day(r.toMs)}** · ${r.symbols.length} símbolos · dados ${r.source === 'binance' ? 'Binance (arquivo público, proxy da Bybit)' : r.source} · ${r.steps.toLocaleString('pt-PT')} decisões de 15 min · ${r.obs.toLocaleString('pt-PT')} leituras com direção.
Limites: score ≥ ${r.knobs.score}, confiança ≥ ${r.knobs.conf}, stop ≤ ${r.knobs.stop}%. Fecho igual ao cs-settle: 1.º toque stop/TP1, custos 0,17% ida e volta, máx. 24 h.
Cobertura de dados nas leituras: open interest ${P(r.oiCov)}, rácio long/short ${P(r.lsrCov)}${r.lsrCov < 0.9 ? ' (sem L/S o sentimento fica neutro: a confiança fica aproximada)' : ''}.

## Veredicto

${verdict(s, A)}

${HEAD}
${row('Motor (limites atuais)', s)}
${row('Baseline A: sem filtro de score/confiança', A)}
${row('Baseline B: direção ao calhas', B)}

- "Eventos" = sinais agrupados por hora e direção (cripto mexe em bloco: sinais simultâneos são uma só aposta). O intervalo de confiança usa os eventos.
- Custo médio por trade: ${R(s.avgCostR)}. Com TP1 ≈ 1 R, o acerto de empate é cerca de ${P(be)}; o motor acertou ${P(s.win)}.
- Saídas: ${[...hits.entries()].map(([k, v]) => `${k} ${v.length} (${P(v.length / (s.n || 1))})`).join(' · ') || '—'}.

## Robustez (score × confiança)

Um edge real não desaparece com pequenas mudanças de limites. Se só uma célula é positiva, é sorte.

| Score \\ Confiança | ${[3.0, 3.5, 4.0].map((c) => f(c, 1)).join(' | ')} |
|---|---|---|---|
${[16, 22, 30].map((sc) => `| ${sc} | ${[3.0, 3.5, 4.0].map((c) => { const g = r.grid.find((x) => x.score === sc && x.conf === c)!.s; return `${R(g.avg)} (n=${g.n})`; }).join(' | ')} |`).join('\n')}

## Estabilidade no tempo (por trimestre)

${table(groupBy(r.trades, (t) => quarter(t.t)))}

## Por tipo de setup

${table(groupBy(r.trades, (t) => t.setup), 1, 'n')}

## Por regime de mercado

${table(groupBy(r.trades, (t) => t.regime), 1, 'n')}

## Por símbolo

${table(groupBy(r.trades, (t) => t.symbol), 1, 'n')}

## Limitações conhecidas

- Decide no fecho de cada vela de 15 min; o bot ao vivo decide a :05/:20/:35/:50 com a vela aberta.
- O funding "previsto" do ticker é aproximado pelo último funding liquidado.
- A lista de símbolos é a de hoje: em períodos antigos há enviesamento de sobrevivência (moedas que morreram não estão cá).
- O resultado mede só o TP1 (≈1 R), como o cs-settle; os TP2/TP3 do plano não são simulados.
- Sinais simultâneos em moedas diferentes são tratados como trades separados (o intervalo de confiança corrige isso agrupando por evento).
`;
}
