// backtest/audit/replica-publica.ts — de onde vem a diferença entre o xsm-w (1,09) e a réplica pública (0,22–0,41).
// Critérios: docs/preregisto-replica-publica.md. Uso:
//   deno run -A backtest/audit/replica-publica.ts painel K   (K = 0..3, um quarto das moedas cada; podem correr em paralelo)
//   deno run -A backtest/audit/replica-publica.ts correr
import { loadSeriesBinance } from '../binance.ts';
import { buildUniverse, loadDailyUniverse, RULE_V1, TRADFI_BASES, TRADFI_SYMBOLS, type DailyMap } from '../universe/binance.ts';
import { FEATURES, snapshot, volPerHour, type Series1h } from '../../supabase/functions/_shared/features/registry.ts';
const DAY = 86_400_000, H1 = 3_600_000;
// «tradfi» no fim dos argumentos: só 2026 e com as ações/ETFs tokenizados, que o nosso universo exclui
const TF26 = Deno.args.at(-1) === 'tradfi'; if (TF26) { TRADFI_BASES.clear(); TRADFI_SYMBOLS.clear(); }
const FROM = TF26 ? Date.UTC(2026, 1, 1) : Date.UTC(2020, 6, 1), TO = Date.UTC(2026, 10, 30), here = new URL('..', import.meta.url).pathname, cache = `${here}.cache`;
const file = (k: number | string) => `${cache}/painel-replica-${TF26 ? 'tradfi-' : ''}${k}.json`;
const nDays = (TO - FROM) / DAY + 1;
const median = (a: number[]) => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
// colunas diárias (00:00 UTC) de cada moeda; null = sem dado. uw/um = posição na lista semanal (≥ 20 M$) e mensal (sem mínimo)
type Col = (number | null)[];
interface P { sym: string; o: Col; last: Col; f: Col; tsm: Col; r28: Col; s7: Col; s20: Col; adv: Col; uw: Col; um: Col; n7?: Col; n14?: Col; n28?: Col; r7?: Col; r14?: Col; rm?: Col }

// Lista mensal sem mínimo de volume: dia 1, só com dados anteriores, ≥ 60 dias de histórico.
function monthly(daily: DailyMap) {
  const out: { t: number; rank: Map<string, number> }[] = [];
  for (const d = new Date(FROM); d.getTime() <= TO; d.setUTCMonth(d.getUTCMonth() + 1, 1)) {
    const t = d.getTime(), c: [string, number][] = [];
    for (const [s, rows] of Object.entries(daily)) {
      const i = rows.findIndex((r) => r.t >= t), past = i < 0 ? rows : rows.slice(0, i);
      if (!past.length || past.at(-1)!.t < t - DAY || t - past[0].t < 60 * DAY) continue;
      const win = past.slice(-30).filter((r) => r.t >= t - 30 * DAY); c.push([s, median(win.map((r) => r.qv))]);
    }
    c.sort((a, b) => b[1] - a[1]); out.push({ t, rank: new Map(c.slice(0, 50).map((x, k) => [x[0], k + 1])) });
  }
  return out;
}

async function painel(k: number) {
  const daily = await loadDailyUniverse(FROM - 70 * DAY, TO + DAY - 1, cache, () => {});
  const wk = buildUniverse(daily, FROM - 7 * DAY, TO, RULE_V1).rebal.map((r) => ({ t: r.t, rank: new Map(r.members.map((m) => [m.symbol, m.rank])) })), mo = monthly(daily);
  const syms = [...new Set([...wk, ...mo].flatMap((r) => [...r.rank.keys()]))].sort().filter((_s, i) => i % 4 === k);
  const TF = FEATURES.filter((f) => f.id === 'tsmom_vn' || f.id === 'ret_28d'), out: P[] = [];
  for (const sym of syms) {
    const on = (L: typeof wk) => L.filter((r) => r.rank.has(sym)).map((r) => r.t), ts = [...on(wk), ...on(mo)];
    const a = Math.min(...ts) - 40 * DAY, b = Math.min(TO + H1, Math.max(...ts) + 45 * DAY);
    const x = await loadSeriesBinance(sym, a, b, cache, () => {}, { k15: false, metrics: false });
    const s: Series1h = { symbol: sym, k60: x.k60, funding: x.funding, oi: [] }, byT = new Map(x.k60.map((c, i) => [c.t, i])), dv = new Map(daily[sym].map((r) => [r.t, r.qv]));
    const p: P = { sym, o: [], last: [], f: [], tsm: [], r28: [], s7: [], s20: [], adv: [], uw: [], um: [] };
    let wi = -1, mi = -1, lp: number | null = null, bi = 0, fi = 0;
    for (let d = 0; d < nDays; d++) {
      const t = FROM + d * DAY;
      while (wi + 1 < wk.length && wk[wi + 1].t < t) wi++;      // lista de segunda: em vigor a partir de terça (como memberFn)
      while (mi + 1 < mo.length && mo[mi + 1].t <= t) mi++;
      while (bi < x.k60.length && x.k60[bi].t + H1 <= t) lp = x.k60[bi++].c;
      let fs = 0; while (fi < x.funding.length && x.funding[fi].t <= t) { if (x.funding[fi].t > t - DAY) fs += x.funding[fi].r; fi++; }
      const j = byT.get(t), i = byT.get(t - H1), uw = wk[wi]?.rank.get(sym) ?? null, um = mo[mi]?.rank.get(sym) ?? null;
      const sn = (uw || um) && j != null ? snapshot(s, t, null, TF).values : null, n = (v: unknown) => typeof v === 'number' ? v : null;
      const q: number[] = []; for (let h = 1; h <= 30; h++) { const v = dv.get(t - h * DAY); if (v != null) q.push(v); }
      p.o.push(j == null ? null : x.k60[j].o); p.last.push(lp); p.f.push(fs); p.uw.push(uw); p.um.push(um);
      p.tsm.push(n(sn?.tsmom_vn)); p.r28.push(n(sn?.ret_28d));
      p.s7.push(sn && i != null ? volPerHour(x.k60, i, 168) : null); p.s20.push(i != null ? volPerHour(x.k60, i, 480) : null); p.adv.push(q.length ? median(q) : null);
    }
    out.push(p);
  }
  await Deno.writeTextFile(file(k), JSON.stringify(out)); console.log(`painel ${k}: ${out.length} moedas`);
}

const EXTRA = ['n7', 'n14', 'n28', 'r7', 'r14', 'rm'] as const;   // decomposição posterior: n = ÷σ, r = simples, rm = média simples 7/14/28
interface V { sig: 'tsm' | 'r28' | typeof EXTRA[number]; legs: 'risco' | 'nocional'; uni: 'uw' | 'um'; top: number; cost: 'fixo' | 'replica' }
const XSM: V = { sig: 'tsm', legs: 'risco', uni: 'uw', top: 50, cost: 'fixo' }, REP: V = { sig: 'r28', legs: 'nocional', uni: 'um', top: 30, cost: 'replica' };
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length, sd = (a: number[]) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const sh = (a: number[]) => mean(a) / sd(a) * Math.sqrt(365);

function sim(D: P[], v: V, d0: number, d1: number, off: number) {
  const pos = new Map<P, { v: number; px: number }>(), net = new Map<number, number>(), gross = new Map<number, number>(); let turn = 0, costs = 0;
  for (let d = d0 + off; d <= d1; d++) {
    let g = 0, fu = 0, c = 0;
    for (const [p, x] of pos) { const px = p.o[d] ?? p.last[d] ?? x.px, r = x.v * (px / x.px - 1); g += r; fu += x.v * p.f[d]!; x.v += r; x.px = px; }
    for (const x of pos.values()) x.v /= 1 + g - fu;
    if ((d - d0 - off) % 7 === 0) {
      const sg = v.legs === 'risco' ? 's7' : 's20';
      const C = D.filter((p) => p[v.uni][d] != null && p[v.uni][d]! <= v.top && p.o[d] != null && p[v.sig]![d] != null && p[sg][d]).sort((a, b) => b[v.sig]![d]! - a[v.sig]![d]!);
      if (C.length >= 10) {
        const k = Math.max(1, Math.round(0.2 * C.length)), tgt = new Map<P, number>();
        const legs = [C.slice(0, k), C.slice(-k)], inv = legs.map((l) => l.reduce((s, p) => s + 1 / p[sg][d]!, 0)), G = inv[0] + inv[1];   // ambas com k moedas → mesmo risco = mesmo multiplicador de 1/σ
        legs.forEach((l, i) => l.forEach((p) => tgt.set(p, (i ? -1 : 1) / p[sg][d]! / (v.legs === 'risco' ? G : 2 * inv[i]))));
        const trade = (p: P, dw: number) => {
          const a = Math.abs(dw); turn += a; if (v.cost === 'fixo') { c += a * 0.00085; return; }
          const adv = Math.max(p.adv[d] ?? 0, 1e6),   // moeda já sem volume (retirada): custo de 1 M$/dia
             sD = (p.s20[d] ?? 1) * Math.sqrt(24) / 100;
          c += a * (0.0005 + Math.min(25, Math.max(0.5, 2 * Math.sqrt(1e8 / adv))) / 1e4 + 0.7 * sD * Math.sqrt(a * 1e5 / 7 / adv));
        };
        for (const [p, x] of pos) if (!tgt.has(p)) { trade(p, x.v); pos.delete(p); }
        for (const [p, w] of tgt) { trade(p, w - (pos.get(p)?.v ?? 0)); pos.set(p, { v: w, px: p.o[d]! }); }
      }
    }
    net.set(d, g - fu - c); gross.set(d, g); costs += c;
  }
  return { net, gross, turn, costs };
}
function split(D: P[], v: V, a: number, b: number) {
  const d0 = Math.round((a - FROM) / DAY), d1 = Math.round((b - FROM) / DAY), R = [0, 1, 2, 3, 4, 5, 6].map((k) => sim(D, v, d0, d1, k)), ds: number[] = []; for (let d = d0 + 7; d <= d1; d++) ds.push(d);
  const r = ds.map((d) => mean(R.map((x) => x.net.get(d)!))), y = (d1 - d0) / 365;
  let eq = 1, pk = 1, dd = 0; const yr: Record<string, number[]> = {};
  ds.forEach((d, i) => { eq *= 1 + r[i]; pk = Math.max(pk, eq); dd = Math.max(dd, 1 - eq / pk); (yr[new Date(FROM + d * DAY).getUTCFullYear()] ??= []).push(r[i]); });
  const f = (x: number, n = 2) => +x.toFixed(n);
  return { r, ds, s: { sharpe: f(sh(r)), net: f(mean(r) * 36500, 1), bruto: f(mean(ds.map((d) => mean(R.map((x) => x.gross.get(d)!)))) * 36500, 1), custos: f(mean(R.map((x) => x.costs)) / y * 100, 1), rot: f(mean(R.map((x) => x.turn)) / y, 0), dd: f(dd * 100, 0),
    dias: R.map((x) => f(sh(ds.map((d) => x.net.get(d)!)))), anos: Object.fromEntries(Object.entries(yr).map(([k, a]) => [k, f(sh(a))])) } };
}

if (Deno.args[0] === 'painel') await painel(+Deno.args[1]);
else {
  const D: P[] = (await Promise.all([0, 1, 2, 3].map(async (k) => JSON.parse(await Deno.readTextFile(file(k)))))).flat();
  if (TF26) {
    const a = Date.UTC(2026, 2, 29), b = Date.UTC(2026, 9, 21), P = (top: number) => split(D, { ...REP, top }, a, b), tot = (x: { r: number[] }) => +((x.r.reduce((e, y) => e * (1 + y), 1) - 1) * 100).toFixed(1);
    for (const top of [30, 50]) { const x = P(top); console.log(`com ações tokenizadas, top ${top}: total ${tot(x)}%`, JSON.stringify(x.s)); }
    Deno.exit(0);
  }
  const A0 = FROM, A1 = Date.UTC(2026, 4, 31), B0 = Date.UTC(2021, 0, 1), B1 = Date.UTC(2026, 2, 28), out: Record<string, unknown> = {};
  const show = (k: string, x: { s: unknown }) => { out[k] = x.s; console.log(k.padEnd(44), JSON.stringify(x.s)); };
  const base0 = sim(D, XSM, 0, Math.round((A1 - FROM) / DAY), 0), b0 = [...base0.net.values()];
  out.motor = +sh(b0).toFixed(3); console.log('motor: xsm-w só à quarta =', out.motor);
  console.log('\n— passo a passo —'); show('xsm-w', split(D, XSM, A0, A1));
  const steps: [string, Partial<V>][] = [['custos da réplica', { cost: 'replica' }], ['pernas 50/50, σ 20 d', { legs: 'nocional' }], ['universo mensal sem mínimo', { uni: 'um' }], ['top 30', { top: 30 }], ['sinal 28 d', { sig: 'r28' }]];
  const P0 = split(D, XSM, B0, B1); show('1 período da réplica', P0);
  let v = XSM, last = P0; steps.forEach(([n, x], i) => { v = { ...v, ...x }; last = split(D, v, B0, B1); show(`${i + 2} + ${n}`, last); });
  show('réplica com top 50', split(D, { ...REP, top: 50 }, B0, B1));
  console.log('\n— cada troca isolada (período da réplica) —'); for (const [n, x] of steps) show(`só ${n}`, split(D, { ...XSM, ...x }, B0, B1));
  // diferença emparelhada, bootstrap por semanas
  let seed = 11; const U = () => (seed = (seed * 48271) % 2147483647) / 2147483647, nW = Math.ceil(P0.r.length / 7);
  const diffs = Array.from({ length: 3000 }, () => { const a: number[] = [], b: number[] = []; for (let j = 0; j < nW; j++) { const w = Math.floor(U() * nW) * 7; a.push(...P0.r.slice(w, w + 7)); b.push(...last.r.slice(w, w + 7)); } return sh(a) - sh(b); }).sort((a, b) => a - b);
  out.diferenca = { valor: +(sh(P0.r) - sh(last.r)).toFixed(2), lo: +diffs[75].toFixed(2), hi: +diffs[2924].toFixed(2) }; console.log('diferença de Sharpe', JSON.stringify(out.diferenca));
  const g: { k: string; s: number; h: number }[] = [];
  for (const sig of ['tsm', 'r28'] as const) for (const legs of ['risco', 'nocional'] as const) for (const uni of ['uw', 'um'] as const) for (const top of [50, 30]) {
    const c: V = { sig, legs, uni, top, cost: 'replica' }; g.push({ k: [sig, legs, uni, top].join(' '), s: split(D, c, B0, B1).s.sharpe, h: split(D, c, Date.UTC(2026, 2, 29), Date.UTC(2026, 9, 21)).s.sharpe });
  }
  g.sort((a, b) => b.s - a.s); out.grelha = g; out.mediana = +median(g.map((x) => x.s)).toFixed(2); console.log('\n— 16 combinações: Sharpe no período | descritivo 29/3→21/10/2026 —'); g.forEach((x) => console.log(x.k.padEnd(24), x.s, '|', x.h)); console.log('mediana', out.mediana);
  for (const n of ['tsm', 'r28', 'risco', 'nocional', 'uw', 'um', '50', '30']) console.log('média com', n.padEnd(9), mean(g.filter((x) => x.k.split(' ').includes(n)).map((x) => x.s)).toFixed(2));
  // verificação: meses de 2026, e o período trancado dividido (autopsia.ts dá 0,37)
  for (const [n, v] of [['réplica top 30', REP], ['réplica top 50', { ...REP, top: 50 }], ['xsm-w', XSM]] as [string, V][]) {
    const x = split(D, v, Date.UTC(2026, 0, 1), TO), m: Record<string, number> = {}; x.ds.forEach((d, i) => { const k = new Date(FROM + d * DAY).toISOString().slice(0, 7); m[k] = (m[k] ?? 0) + x.r[i] * 100; });
    console.log('2026 por mês (%)', n, JSON.stringify(Object.fromEntries(Object.entries(m).map(([k, y]) => [k, +y.toFixed(1)]))));
  }
  show('xsm-w jun–nov/2026 dividido', split(D, XSM, Date.UTC(2026, 5, 1), TO));
  show('réplica top 30, 29/3→21/10/2026', split(D, REP, Date.UTC(2026, 2, 29), Date.UTC(2026, 9, 21)));
  // decomposição do sinal, feita DEPOIS de ver o resultado
  for (const p of D) {
    const ret = (d: number, n: number) => p.tsm[d] != null && p.o[d] != null && p.o[d - n] ? Math.log(p.o[d]! / p.o[d - n]!) : null;
    for (const n of [7, 14, 28] as const) { const a = p.o.map((_x, d) => n === 28 ? p.r28[d] : ret(d, n)); if (n !== 28) p[n === 7 ? 'r7' : 'r14'] = a; p[`n${n}`] = a.map((x, d) => x != null && p.s20[d] ? x / p.s20[d]! : null); }
    p.rm = p.o.map((_x, d) => p.r7![d] != null && p.r14![d] != null && p.r28[d] != null ? p.r7![d]! / Math.sqrt(7) + p.r14![d]! / Math.sqrt(14) + p.r28[d]! / 100 / Math.sqrt(28) : null);
  }
  console.log('\n— posterior: só muda o sinal, resto = xsm-w com custos da réplica —');
  for (const sig of ['tsm', 'n7', 'n14', 'n28', 'r7', 'r14', 'r28', 'rm'] as const) show(`sinal ${sig}`, split(D, { ...XSM, cost: 'replica', sig }, A0, A1));
  for (const sig of ['tsm', 'n7', 'n14', 'n28', 'r7', 'r14', 'r28', 'rm'] as const) show(`sinal ${sig} (regra da réplica, top 50)`, split(D, { ...REP, top: 50, sig }, B0, B1));
  await Deno.writeTextFile(`${here}out/replica-publica.json`, JSON.stringify(out, null, 1));
}
