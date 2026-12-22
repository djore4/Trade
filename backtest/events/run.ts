// backtest/events/run.ts — corre o estudo de eventos (pré-registo v1, docs/estudo-eventos-catalogo.md).
//   deno run -A backtest/events/run.ts            # descoberta + validação progressiva (jan/2023 – mai/2026)
//   deno run -A backtest/events/run.ts --final    # período final intocado (jun – nov/2026), corrido uma só vez
// Escreve backtest/out/eventos-<de>_<até>.md e .json.
import { CORE } from '../universe.ts';
import { bhThreshold, buildCtx, COSTS, exitIndex, exitLabel, findEvents, H1, N_EXIT, netR, normSf, pathFrom, rng, session, SLS, TRIGGERS, type K3 } from './core.ts';
import { loadExtra, loadK3 } from './data.ts';

const args = Deno.args, FINAL = args.includes('--final');
const CACHE = new URL('../.cache', import.meta.url).pathname, OUT = new URL('../out', import.meta.url).pathname;
const WARM = Date.parse('2022-10-01T00:00:00Z');
const START = Date.parse('2023-01-01T00:00:00Z');            // início da contagem de eventos
const END = Date.parse('2026-05-31T23:59:59Z');              // fim da descoberta
const FIN0 = Date.parse('2026-06-01T00:00:00Z'), FIN1 = Date.parse('2026-11-30T23:59:59Z');
const N_RND = 2, MIN_N = 100, Q = 0.10;
const log = (s: string) => console.error(s);

const monthIdx = (t: number) => { const d = new Date(t); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
const monthName = (m: number) => `${Math.floor(m / 12)}-${String(m % 12 + 1).padStart(2, '0')}`;

// Fatias de cenário (uma variável de cada vez, como no pré-registo).
const SLICES = ['all', 'trend:up', 'trend:flat', 'trend:down', 'vol:baixa', 'vol:média', 'vol:alta', 'sess:Ásia', 'sess:Europa', 'sess:EUA', 'sess:fim', 'btc:a favor', 'btc:contra'];
const sliceOf = (trend: number, vol: number, sess: number, btc: number): number[] => {
  const s = [0];
  if (trend === 1) s.push(1); else if (trend === 0) s.push(2); else if (trend === -1) s.push(3);
  if (vol >= 0) s.push(4 + vol);
  s.push(7 + sess);
  if (btc === 1) s.push(11); else if (btc === -1) s.push(12);
  return s;
};

// ── armazenamento colunar dos eventos ───────────────────────────────────────────────────────────────────────────
interface Store { n: number; trig: Uint8Array; sym: Uint8Array; t: Float64Array; dir: Int8Array; slices: Uint16Array; rg: Float32Array; risk: Float32Array; rnd: Float32Array; ret: Float32Array; mfe: Float32Array; mae: Float32Array }
const newStore = (cap: number): Store => ({ n: 0, trig: new Uint8Array(cap), sym: new Uint8Array(cap), t: new Float64Array(cap), dir: new Int8Array(cap), slices: new Uint16Array(cap), rg: new Float32Array(cap * N_EXIT), risk: new Float32Array(cap * 3), rnd: new Float32Array(cap * N_EXIT), ret: new Float32Array(cap * 3), mfe: new Float32Array(cap), mae: new Float32Array(cap) });
const stores: Store[] = [];

const from = FINAL ? FIN0 - (START - WARM) - 92 * 86_400_000 : WARM, to = FINAL ? FIN1 : END;
const count0 = FINAL ? FIN0 : START;
const symbols = CORE;
log(`Estudo de eventos ${FINAL ? 'FINAL' : 'descoberta'}: ${symbols.length} moedas, ${new Date(count0).toISOString().slice(0, 10)} – ${new Date(to).toISOString().slice(0, 10)}`);

// BTC: sinal do retorno da última hora fechada, para o cenário das alts
const btcK = await loadK3('BTCUSDT', from, to, CACHE);
const btcHour = new Map<number, number>();
{ const cx = buildCtx(btcK); for (let j = 0; j < cx.k1h.n; j++) btcHour.set(cx.k1h.t[j], Math.sign(cx.k1h.c[j] - cx.k1h.o[j])); }

for (let si = 0; si < symbols.length; si++) {
  const sym = symbols[si], t0 = Date.now();
  const k: K3 = sym === 'BTCUSDT' ? btcK : await loadK3(sym, from, to, CACHE);
  if (k.n < 10_000) { log(`  ${sym}: sem dados`); continue; }
  const ex = await loadExtra(sym, from, to, CACHE);
  const cx = buildCtx(k);
  const evs = findEvents(k, cx, ex).filter((e) => k.t[e.k + 1] >= count0 && k.t[e.k + 1] <= to);
  // índices para as entradas ao acaso: mesma moeda, mês, tendência, volatilidade e sessão
  const bucket = new Map<number, number[]>();
  const keyAt = (i: number) => {
    const j1 = cx.i1h[i], j4 = cx.i4h[i];
    if (j1 < 0 || j4 < 0) return -1;
    const tr = cx.trend4h[j4], vt = cx.volT[j1];
    if (tr < -1 || vt < 0) return -1;
    return monthIdx(k.t[i]) * 100 + (tr + 1) * 20 + vt * 4 + session(k.t[i] + 180_000);
  };
  for (let i = 0; i + 81 < k.n; i++) { if (k.t[i] < count0 - 31 * 86_400_000) continue; const key = keyAt(i); if (key < 0) continue; let a = bucket.get(key); if (!a) bucket.set(key, a = []); a.push(i); }
  const st = newStore(evs.length), R = rng(1000 + si);
  for (const e of evs) {
    const j1 = cx.i1h[e.k], j4 = cx.i4h[e.k];
    const atr = j1 >= 0 ? cx.atr1h[j1] : NaN;
    const p = pathFrom(k, e.k, e.dir, atr);
    const key = keyAt(e.k);
    if (!p || key < 0) continue;
    const pool = bucket.get(key)!;
    const rs: Float32Array[] = [];
    for (let r = 0; r < N_RND * 3 && rs.length < N_RND; r++) {
      const ri = pool[Math.floor(R() * pool.length)];
      const ra = cx.atr1h[cx.i1h[ri]], rp = pathFrom(k, ri, e.dir, ra);
      if (rp) rs.push(Float32Array.from(rp.rg.map((g, x) => netR(g, rp.riskPct[Math.floor(x / 2) % 3], COSTS.base))));
    }
    if (!rs.length) continue;
    const n = st.n++;
    const tEntry = k.t[e.k + 1], hourStart = Math.floor((k.t[e.k] + 180_000) / H1) * H1 - H1;
    const btcDir = sym === 'BTCUSDT' ? 0 : (btcHour.get(hourStart) ?? 0) * e.dir;
    st.trig[n] = TRIGGERS.indexOf(e.trig as typeof TRIGGERS[number]); st.sym[n] = si; st.t[n] = tEntry; st.dir[n] = e.dir;
    let mask = 0; for (const s of sliceOf(cx.trend4h[j4], cx.volT[j1], session(tEntry), Math.sign(btcDir))) mask |= 1 << s; st.slices[n] = mask;
    st.rg.set(p.rg, n * N_EXIT); st.risk.set(p.riskPct, n * 3); st.ret.set(p.ret, n * 3); st.mfe[n] = p.mfe; st.mae[n] = p.mae;
    for (let x = 0; x < N_EXIT; x++) { let s = 0; for (const r of rs) s += r[x]; st.rnd[n * N_EXIT + x] = s / rs.length; }
  }
  stores.push(st);
  log(`  ${sym}: ${k.n} velas, ${st.n} eventos (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

// ── acesso aos eventos ───────────────────────────────────────────────────────────────────────────────────────────
interface EvRef { s: Store; i: number }
const all: EvRef[] = []; for (const s of stores) for (let i = 0; i < s.n; i++) all.push({ s, i });
const rNet = (e: EvRef, x: number, cost: number = COSTS.base) => netR(e.s.rg[e.i * N_EXIT + x], e.s.risk[e.i * 3 + (Math.floor(x / 2) % 3)], cost);
const rDiff = (e: EvRef, x: number) => rNet(e, x) - e.s.rnd[e.i * N_EXIT + x];
log(`Total: ${all.length} eventos`);

// Agrupamento por hora (eventos do mesmo gatilho e fatia na mesma hora, em várias moedas, contam como um).
interface Cl { m: number; n: number; r: Float32Array; d: Float32Array }
function clusters(evs: EvRef[]): Cl[] {
  const by = new Map<number, Cl>();
  for (const e of evs) {
    const h = Math.floor(e.s.t[e.i] / H1);
    let c = by.get(h); if (!c) by.set(h, c = { m: monthIdx(e.s.t[e.i]), n: 0, r: new Float32Array(N_EXIT), d: new Float32Array(N_EXIT) });
    c.n++; for (let x = 0; x < N_EXIT; x++) { c.r[x] += rNet(e, x); c.d[x] += rDiff(e, x); }
  }
  const out = [...by.values()]; for (const c of out) for (let x = 0; x < N_EXIT; x++) { c.r[x] /= c.n; c.d[x] /= c.n; }
  return out.sort((a, b) => a.m - b.m);
}
const stat = (n: number, s: number, ss: number) => { const m = s / n, sd = Math.sqrt(Math.max(1e-12, (ss - n * m * m) / (n - 1))); return { m, t: m / (sd / Math.sqrt(n)) }; };

// Grupos gatilho × fatia
interface Grp { trig: number; slice: number; evs: EvRef[]; cl: Cl[] }
const groups: Grp[] = [];
for (let g = 0; g < TRIGGERS.length; g++) for (let s = 0; s < SLICES.length; s++) {
  const evs = all.filter((e) => e.s.trig[e.i] === g && (e.s.slices[e.i] >> s) & 1);
  if (evs.length) groups.push({ trig: g, slice: s, evs, cl: clusters(evs) });
}

// ── descritivo (dentro da amostra, não conta para a decisão) ─────────────────────────────────────────────────────
const CANON = exitIndex(1.5, 1, 80);
const desc = TRIGGERS.map((name, g) => {
  const G = groups.find((x) => x.trig === g && x.slice === 0);
  if (!G) return { trig: name, n: 0 };
  const n = G.cl.length;
  const per = Array.from({ length: N_EXIT }, (_, x) => { let s = 0, ss = 0, d = 0; for (const c of G.cl) { s += c.r[x]; ss += c.r[x] ** 2; d += c.d[x]; } return { x, ...stat(n, s, ss), diff: d / n }; });
  const best = per.reduce((a, b) => (b.t > a.t ? b : a));
  const mean = (f: (e: EvRef) => number) => G.evs.reduce((a, e) => a + f(e), 0) / G.evs.length;
  return {
    trig: name, n: G.evs.length, clusters: n,
    canon: { r: per[CANON].m, t: per[CANON].t, diff: per[CANON].diff },
    best: { exit: exitLabel(best.x), r: best.m, t: best.t, diff: best.diff },
    ret60: mean((e) => e.s.ret[e.i * 3 + 1]), ret240: mean((e) => e.s.ret[e.i * 3 + 2]),
    mfe: mean((e) => e.s.mfe[e.i]), mae: mean((e) => e.s.mae[e.i]),
  };
});

// ── validação progressiva ───────────────────────────────────────────────────────────────────────────────────────
interface Sel { trig: number; slice: number; exit: number; tTrain: number; nTrain: number }
interface Oos { m: number; t: number; sym: number; trig: number; slice: number; exit: number; r: number; rc: number; ro: number; d: number }
const oos: Oos[] = [], selLog: { month: string; sel: { trig: string; slice: string; exit: string; n: number; t: number }[]; tested: number; thr: number }[] = [];
const banned = new Set<string>(), comboMonths = new Map<string, { m: number; s: number; n: number }[]>();
const firstM = monthIdx(FINAL ? FIN0 : Date.parse('2024-01-01T00:00:00Z')), lastM = monthIdx(to);
if (!FINAL) for (let M = firstM; M <= lastM; M++) {
  const cand: (Sel & { p: number; dTrain: number })[] = [];
  for (const G of groups) {
    let n = 0; const s = new Float64Array(N_EXIT), ss = new Float64Array(N_EXIT), d = new Float64Array(N_EXIT);
    for (const c of G.cl) { if (c.m >= M) break; n++; for (let x = 0; x < N_EXIT; x++) { s[x] += c.r[x]; ss[x] += c.r[x] ** 2; d[x] += c.d[x]; } }
    if (n < MIN_N) continue;
    for (let x = 0; x < N_EXIT; x++) { const z = stat(n, s[x], ss[x]); cand.push({ trig: G.trig, slice: G.slice, exit: x, tTrain: z.t, nTrain: n, p: normSf(z.t), dTrain: d[x] / n }); }
  }
  const thr = bhThreshold(cand.map((c) => c.p), Q);
  const pass = thr < 0 ? [] : cand.filter((c) => c.p <= thr && c.dTrain > 0 && !banned.has(`${c.trig}|${c.slice}|${c.exit}`));
  const best = new Map<number, typeof pass[number]>();
  for (const c of pass) { const b = best.get(c.trig); if (!b || c.tTrain > b.tTrain) best.set(c.trig, c); }
  const sel = [...best.values()];
  selLog.push({ month: monthName(M), tested: cand.length, thr, sel: sel.map((c) => ({ trig: TRIGGERS[c.trig], slice: SLICES[c.slice], exit: exitLabel(c.exit), n: c.nTrain, t: +c.tTrain.toFixed(2) })) });
  for (const c of sel) {
    const G = groups.find((g) => g.trig === c.trig && g.slice === c.slice)!;
    let s = 0, n = 0;
    for (const e of G.evs) {
      if (monthIdx(e.s.t[e.i]) !== M) continue;
      const r = rNet(e, c.exit);
      oos.push({ m: M, t: e.s.t[e.i], sym: e.s.sym[e.i], trig: c.trig, slice: c.slice, exit: c.exit, r, rc: rNet(e, c.exit, COSTS.conservador), ro: rNet(e, c.exit, COSTS.otimista), d: rDiff(e, c.exit) });
      s += r; n++;
    }
    const key = `${c.trig}|${c.slice}|${c.exit}`, hist = comboMonths.get(key) ?? [];
    if (n) hist.push({ m: M, s, n }); comboMonths.set(key, hist);
    const last3 = hist.slice(-3);
    if (last3.length === 3 && last3.reduce((a, b) => a + b.s, 0) / last3.reduce((a, b) => a + b.n, 0) < 0) banned.add(key);
  }
  log(`  ${monthName(M)}: ${cand.length} combinações testadas, ${sel.length} selecionadas`);
}

// ── registo fora da amostra ─────────────────────────────────────────────────────────────────────────────────────
function boot(xs: { t: number; v: number }[], B = 2000, seed = 11) {
  if (xs.length < 2) return { m: NaN, lo: NaN, hi: NaN };
  const wk = new Map<number, number[]>(); for (const x of xs) { const w = Math.floor(x.t / (7 * 86_400_000)); let a = wk.get(w); if (!a) wk.set(w, a = []); a.push(x.v); }
  const blocks = [...wk.values()], R = rng(seed), ms: number[] = [];
  for (let b = 0; b < B; b++) { let s = 0, n = 0; for (let k = 0; k < blocks.length; k++) { const bl = blocks[Math.floor(R() * blocks.length)]; for (const v of bl) { s += v; n++; } } ms.push(s / n); }
  ms.sort((a, b) => a - b);
  return { m: xs.reduce((a, x) => a + x.v, 0) / xs.length, lo: ms[Math.floor(0.025 * B)], hi: ms[Math.floor(0.975 * B)] };
}
const hours = new Set(oos.map((o) => Math.floor(o.t / H1))).size;
const rec = {
  n: oos.length, independentes: hours,
  base: boot(oos.map((o) => ({ t: o.t, v: o.r }))), conservador: boot(oos.map((o) => ({ t: o.t, v: o.rc }))), otimista: boot(oos.map((o) => ({ t: o.t, v: o.ro }))),
  vsAcaso: boot(oos.map((o) => ({ t: o.t, v: o.d }))),
};
const byQ = new Map<string, { s: number; n: number }>();
for (const o of oos) { const q = `${Math.floor(o.m / 12)}T${Math.floor((o.m % 12) / 3) + 1}`; const a = byQ.get(q) ?? { s: 0, n: 0 }; a.s += o.r; a.n++; byQ.set(q, a); }
const bySym = new Map<number, { s: number; n: number }>();
for (const o of oos) { const a = bySym.get(o.sym) ?? { s: 0, n: 0 }; a.s += o.r; a.n++; bySym.set(o.sym, a); }
const byTrig = new Map<number, { s: number; n: number; d: number }>();
for (const o of oos) { const a = byTrig.get(o.trig) ?? { s: 0, n: 0, d: 0 }; a.s += o.r; a.n++; a.d += o.d; byTrig.set(o.trig, a); }
const qPos = [...byQ.values()].filter((q) => q.s > 0).length / Math.max(1, byQ.size);
const symPos = [...bySym.values()].filter((q) => q.s > 0).length / Math.max(1, bySym.size);
const gates = [
  { g: 'Registo fora da amostra ≥ 300 eventos independentes', ok: hours >= 300, v: `${hours}` },
  { g: 'R médio (custos base) com intervalo de 95% todo acima de 0', ok: rec.base.lo > 0, v: `${rec.base.m.toFixed(3)} [${rec.base.lo.toFixed(3)}; ${rec.base.hi.toFixed(3)}]` },
  { g: 'Positivo em ≥ 60% dos trimestres', ok: qPos >= 0.6, v: `${(100 * qPos).toFixed(0)}%` },
  { g: 'Positivo em ≥ metade das moedas', ok: symPos >= 0.5, v: `${(100 * symPos).toFixed(0)}%` },
  { g: 'Melhor do que o acaso no mesmo cenário (intervalo acima de 0)', ok: rec.vsAcaso.lo > 0, v: `${rec.vsAcaso.m.toFixed(3)} [${rec.vsAcaso.lo.toFixed(3)}; ${rec.vsAcaso.hi.toFixed(3)}]` },
];

// ── relatório ───────────────────────────────────────────────────────────────────────────────────────────────────
const f = (x: number, d = 3) => (Number.isFinite(x) ? x.toFixed(d) : '—');
const tag = `${new Date(count0).toISOString().slice(0, 10)}_${new Date(to).toISOString().slice(0, 10)}`;
const L: string[] = [];
L.push(`# Estudo de eventos intradiário — ${FINAL ? 'período final' : 'descoberta e validação progressiva'}`, '');
L.push(`Pré-registo: \`docs/estudo-eventos-catalogo.md\` (v1). ${symbols.length} moedas, ${tag.replace('_', ' a ')}. ${all.length.toLocaleString('pt-PT')} eventos. Entrada na abertura da vela de 3 min seguinte; R depois de custos (base 0,17% ida e volta).`, '');
L.push('## Veredicto', '');
L.push(gates.every((g) => g.ok) ? '**Passa os critérios da validação progressiva.** Falta o período final intocado.' : '**Não passa.** O registo fora da amostra não mostra edge que cumpra os critérios.', '');
L.push('| Critério | Valor | Passa |', '|---|---|---|');
for (const g of gates) L.push(`| ${g.g} | ${g.v} | ${g.ok ? 'sim' : 'não'} |`);
L.push('', '## Registo fora da amostra (validação progressiva, 2024-01 a 2026-05)', '');
L.push('Cada mês só usa o passado: escolhe, por gatilho, a melhor combinação de cenário e saída que passa o controlo de falsas descobertas (q = 0,10) e bate o acaso, e "negoceia-a" no mês seguinte. Uma combinação com os últimos 3 meses fora da amostra negativos é desligada.', '');
L.push(`- Eventos: ${rec.n}; horas independentes: ${hours}`);
L.push(`- R médio por evento: base ${f(rec.base.m)} [${f(rec.base.lo)}; ${f(rec.base.hi)}], conservador ${f(rec.conservador.m)}, otimista (maker) ${f(rec.otimista.m)}`);
L.push(`- Face ao acaso no mesmo cenário: ${f(rec.vsAcaso.m)} [${f(rec.vsAcaso.lo)}; ${f(rec.vsAcaso.hi)}]`, '');
L.push('| Gatilho | Eventos fora da amostra | R médio | Face ao acaso |', '|---|---|---|---|');
for (const [g, a] of [...byTrig.entries()].sort((x, y) => y[1].n - x[1].n)) L.push(`| ${TRIGGERS[g]} | ${a.n} | ${f(a.s / a.n)} | ${f(a.d / a.n)} |`);
L.push('', '| Trimestre | Eventos | R médio |', '|---|---|---|');
for (const [q, a] of [...byQ.entries()].sort()) L.push(`| ${q} | ${a.n} | ${f(a.s / a.n)} |`);
L.push('', '### Seleções por mês', '');
for (const s of selLog) L.push(`- ${s.month}: ${s.sel.length ? s.sel.map((x) => `${x.trig} (${x.slice}; ${x.exit}; t=${x.t})`).join(', ') : 'nenhuma'} — ${s.tested} combinações testadas`);
L.push('', '## Descritivo por gatilho (toda a descoberta, dentro da amostra: não serve para decidir)', '');
L.push(`Saída de referência: ${exitLabel(CANON)}. "Melhor saída" é a de maior t entre 30 — é escolhida a posteriori e por isso otimista.`, '');
L.push('| Gatilho | Eventos | Horas | R (referência) | t | face ao acaso | Melhor saída | R | t | Ret. 60 min % | Ret. 240 min % |', '|---|---|---|---|---|---|---|---|---|---|---|');
for (const d of desc as any[]) {
  if (!d.n) { L.push(`| ${d.trig} | 0 | | | | | | | | | |`); continue; }
  L.push(`| ${d.trig} | ${d.n} | ${d.clusters} | ${f(d.canon.r)} | ${f(d.canon.t, 1)} | ${f(d.canon.diff)} | ${d.best.exit} | ${f(d.best.r)} | ${f(d.best.t, 1)} | ${f(d.ret60)} | ${f(d.ret240)} |`);
}
L.push('', '## Limitações', '');
L.push('- Os preços e o fluxo são da Binance (proxy da Bybit). A lista de moedas é a de hoje (viés de sobrevivência).');
L.push('- Os padrões D usam pivôs de 15 m (±4 velas, conhecidos 1 h depois) em vez do alisamento por núcleo de Lo et al.');
L.push('- F2 e E4 são medidos na mesma grelha de saídas (até 240 min), não até ao fim da sessão ou do funding.');
L.push('- Eventos do mesmo gatilho podem sobrepor-se no tempo (posições simultâneas); isto mede a informação do sinal, não ainda uma carteira.');
await Deno.mkdir(OUT, { recursive: true });
await Deno.writeTextFile(`${OUT}/eventos-${tag}.md`, L.join('\n') + '\n');
await Deno.writeTextFile(`${OUT}/eventos-${tag}.json`, JSON.stringify({ version: 'eventos-v1', final: FINAL, from: count0, to, n: all.length, gates, rec, desc, byTrig: Object.fromEntries([...byTrig].map(([g, a]) => [TRIGGERS[g], a])), byQ: Object.fromEntries(byQ), selLog }, null, 1));
log(`Relatório: backtest/out/eventos-${tag}.md`);
