// backtest/features/report.ts — relatório markdown do scan de features.
import { CROSS, FEATURE_SET_VERSION, FEATURES } from '../../supabase/functions/_shared/features/registry.ts';
import { bhQ, CAT_FEATURES, catMeans, COIN_FEATURES, crossIC, HORIZONS, MARKET_FEATURES, tsSpread, type ICRes, type Panel, type SpreadRes } from './scan.ts';

const COST_BPS = 17;   // 0,17% ida e volta (cenário base)
const f2 = (x: number, d = 2) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d).replace('.', ',');
const d = (t: number) => new Date(t).toISOString().slice(0, 10);
const desc = (id: string) => FEATURES.find((f) => f.id === id)?.desc ?? CROSS.find((c) => c.id === id)?.desc ?? '';
const live = (id: string) => (FEATURES.find((f) => f.id === id)?.live ?? CROSS.find((c) => c.id === id)?.live) === 'binance' ? ' ⚠️ só Binance' : '';

export interface ScanMeta { commit: string; args: string; universe: string; fromMs: number; toMs: number; generatedAt: string }

export function scanReport(P: Panel, m: ScanMeta) {
  // 1) cálculo de todas as leituras
  const ic: Record<string, Record<number, ICRes | null>> = {}, sp: Record<string, Record<number, SpreadRes | null>> = {};
  const tests: { key: string; p: number }[] = [];
  for (const id of COIN_FEATURES) {
    ic[id] = {}; sp[id] = {};
    for (const h of HORIZONS) {
      const a = crossIC(P, id, h); ic[id][h] = a; if (a) tests.push({ key: `ic|${id}|${h}`, p: a.p });
      const s = tsSpread(P, id, h); sp[id][h] = s; if (s) tests.push({ key: `sp|${id}|${h}`, p: s.p });
    }
  }
  for (const id of MARKET_FEATURES) {
    sp[id] = {};
    for (const h of HORIZONS) { const s = tsSpread(P, id, h); sp[id][h] = s; if (s) tests.push({ key: `sp|${id}|${h}`, p: s.p }); }
  }
  const cats = Object.fromEntries(CAT_FEATURES.map((id) => [id, Object.fromEntries(HORIZONS.map((h) => [h, catMeans(P, id, h)]))]));
  for (const id of CAT_FEATURES) for (const h of HORIZONS) for (const c of cats[id][h].cats) tests.push({ key: `cat|${id}|${h}|${c.cat}`, p: c.p });
  const q = bhQ(tests.map((t) => t.p)), Q = new Map(tests.map((t, k) => [t.key, q[k]]));
  const star = (key: string) => (Q.get(key) ?? 1) < 0.05 ? ' ★' : '';

  const nSym = new Set(P.sym).size, L: string[] = [];
  L.push(`# Scan de features — ${m.universe}`, '');
  L.push(`Período de decisão **${d(m.fromMs)} → ${d(m.toMs)}** · ${P.t.length.toLocaleString('pt-PT')} observações (moeda × hora) · ${nSym} moedas · features \`${FEATURE_SET_VERSION}\``);
  L.push(`Gerado ${m.generatedAt} · commit \`${m.commit}\` · \`${m.args}\``, '');
  L.push('> **Como ler.** Não é uma estratégia nem um backtest com custos: mede se cada variável traz informação sobre o retorno seguinte. ' +
    'O retorno conta da **abertura da vela seguinte** à decisão até ao fecho daqui a h horas. ' +
    `Foram feitos **${tests.length} testes**: por acaso, ~${Math.round(tests.length * 0.05)} pareceriam "significativos" a 5%. ` +
    'Por isso só marco ★ o que sobrevive à correção de Benjamini–Hochberg (taxa de falsas descobertas < 5%). ' +
    'Incerteza por bootstrap de blocos semanais.', '');

  // 2) IC transversal
  L.push('## 1. Ordena as moedas entre si? (IC transversal)', '');
  L.push('Correlação de ranks, hora a hora, entre a feature e o retorno seguinte ajustado à volatilidade. Valores ×100. ' +
    'Em ações, um IC estável de 2–5 já é útil; abaixo de 1 é ruído para efeitos práticos. "Estável" = % de trimestres com o mesmo sinal da média; "recente" = média dos 2 últimos trimestres.', '');
  L.push('| Feature | 1 h | 4 h | 8 h | 24 h | estável (24 h) | recente (24 h) |', '|---|---:|---:|---:|---:|---:|---:|');
  const rowsIC = COIN_FEATURES.map((id) => ({ id, best: Math.max(...HORIZONS.map((h) => Math.abs(ic[id][h]?.mean ?? 0) / Math.max(1e-9, ((ic[id][h]?.hi ?? 1) - (ic[id][h]?.lo ?? 0)) / 3.92))) }))
    .sort((a, b) => b.best - a.best);
  for (const { id } of rowsIC) {
    const c = HORIZONS.map((h) => { const a = ic[id][h]; return a ? `${f2(a.mean * 100, 1)}${star(`ic|${id}|${h}`)}` : '—'; });
    const a24 = ic[id][24];
    L.push(`| \`${id}\`${live(id)} | ${c.join(' | ')} | ${a24 ? Math.round(a24.sameSign * 100) + '%' : '—'} | ${a24?.recent != null ? f2(a24.recent * 100, 1) : '—'} |`);
  }
  L.push('');

  // 3) spread temporal
  L.push('## 2. Dá direção? Quintil de cima vs de baixo, em pontos base', '');
  L.push(`Retorno médio seguinte quando a feature está no quintil mais alto (Q5) menos o mais baixo (Q1), quintis por moeda. ` +
    `**Líquido por trade** ≈ (Q5 − Q1)/2 − ${COST_BPS} pb: o que sobraria a quem fosse long em Q5 e short em Q1, com custos base. ` +
    'Leitura exploratória: os cortes dos quintis usam o período inteiro.', '');
  L.push('| Feature | 1 h | 4 h | 8 h | 24 h | melhor líquido/trade |', '|---|---:|---:|---:|---:|---:|');
  const allSp = [...COIN_FEATURES, ...MARKET_FEATURES];
  const rowsSp = allSp.map((id) => ({ id, net: Math.max(...HORIZONS.map((h) => sp[id][h] ? Math.abs(sp[id][h]!.spread) / 2 - COST_BPS : -999)) })).sort((a, b) => b.net - a.net);
  for (const { id, net } of rowsSp) {
    const c = HORIZONS.map((h) => { const s = sp[id][h]; return s ? `${f2(s.spread, 0)}${star(`sp|${id}|${h}`)}` : '—'; });
    L.push(`| \`${id}\`${live(id)}${MARKET_FEATURES.includes(id) ? ' (mercado)' : ''} | ${c.join(' | ')} | ${net > -999 ? f2(net, 0) + ' pb' : '—'} |`);
  }
  L.push('');

  // 4) categóricas
  for (const id of CAT_FEATURES) {
    L.push(`## 3. \`${id}\` — ${desc(id)}`, '');
    L.push('Retorno seguinte em cada quadrante MENOS a média de todas as observações (pb).', '');
    L.push('| Quadrante | ' + HORIZONS.map((h) => `${h} h`).join(' | ') + ' | n |', '|---|' + HORIZONS.map(() => '---:').join('|') + '|---:|');
    const lab = ['', 'preço↑ OI↑', 'preço↑ OI↓', 'preço↓ OI↑', 'preço↓ OI↓'];
    for (const cat of [1, 2, 3, 4]) {
      const cells = HORIZONS.map((h) => { const c = cats[id][h].cats.find((x) => x.cat === cat); return c ? `${f2(c.mean, 1)}${star(`cat|${id}|${h}|${cat}`)}` : '—'; });
      const n = cats[id][1].cats.find((x) => x.cat === cat)?.n ?? 0;
      L.push(`| ${cat} ${lab[cat]} | ${cells.join(' | ')} | ${n.toLocaleString('pt-PT')} |`);
    }
    L.push('');
  }

  // 5) estabilidade das que passaram
  const sig = COIN_FEATURES.flatMap((id) => HORIZONS.map((h) => ({ id, h, a: ic[id][h] }))).filter((x) => x.a && (Q.get(`ic|${x.id}|${x.h}`) ?? 1) < 0.05);
  L.push('## 4. No tempo: o IC trimestre a trimestre (só as que passaram a correção)', '');
  if (!sig.length) L.push('Nenhuma feature passou a correção para testes múltiplos no IC transversal.', '');
  else {
    const qs = [...new Set(sig.flatMap((x) => x.a!.byQ.map((b) => b.q)))].sort();
    L.push(`| Feature | h | ${qs.join(' | ')} |`, `|---|---:|${qs.map(() => '---:').join('|')}|`);
    for (const x of sig) L.push(`| \`${x.id}\` | ${x.h} | ${qs.map((qq) => { const b = x.a!.byQ.find((y) => y.q === qq); return b ? f2(b.ic * 100, 1) : '—'; }).join(' | ')} |`);
    L.push('');
  }

  // 6) cobertura
  L.push('## 5. Cobertura (porque falta valor)', '');
  L.push('| Feature | com valor | insuficiente | desatualizado | em falta | não aplicável |', '|---|---:|---:|---:|---:|---:|');
  for (const id of P.ids) {
    const x = P.x[id]; let n = 0; for (let r = 0; r < x.length; r++) if (Number.isFinite(x[r])) n++;
    const mm = P.missing[id];
    L.push(`| \`${id}\` | ${(n / x.length * 100).toFixed(0)}% | ${mm.insuficiente ?? 0} | ${mm.desatualizado ?? 0} | ${mm.em_falta ?? 0} | ${mm.nao_aplicavel ?? 0} |`);
  }
  L.push('');
  return { md: L.join('\n'), ic, sp, cats, tests: tests.length, Q };
}
