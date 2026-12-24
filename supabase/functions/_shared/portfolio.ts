// _shared/portfolio.ts — pesos das carteiras entre moedas (puro). Usado pelo backtest (backtest/portfolio/core.ts)
// e pelo paper trading ao vivo (cs-paper): a mesma regra nos dois sítios.

// Sinais transversais (long nas melhores, short nas piores): lowvol, reversal, combo, random, xsmom.
// Sinais direcionais (cada moeda pela sua própria tendência; ver docs/preregisto-tendencia-regime.md):
//   tsmom = long se tsmom_vn > 0, short se < 0 · tsmom-long = só a parte long (o resto fica em dinheiro)
//   hold = sempre long (referência: o mercado) · random-ts = direção aleatória (controlo)
export type Signal = 'lowvol' | 'reversal' | 'combo' | 'random' | 'xsmom' | 'tsmom' | 'tsmom-long' | 'hold' | 'random-ts' | 'carry' | 'xsm-carry';
export const DIRECTIONAL: ReadonlySet<Signal> = new Set<Signal>(['tsmom', 'tsmom-long', 'hold', 'random-ts']);
export type Weighting = 'ivol' | 'equal';

export interface PortConfig {
  id: string;
  signal: Signal;
  stepH: number;          // horas entre marcações (24 = diária)
  rebalEvery: number;     // rebalancear a cada N marcações (1 = sempre, 7 com stepH 24 = semanal)
  weighting: Weighting;   // ivol: peso ∝ 1/σ (pernas com o mesmo risco); equal: mesmo nocional
  q: number;              // fração do universo em cada perna (0,2 = quintil)
  buffer?: number;        // histerese: uma posição mantém-se enquanto estiver nos `buffer` de cima (0 = sem)
  seed?: number;          // só para 'random' e 'random-ts'
  symbols?: string[];     // restringe o universo (ex.: só BTCUSDT)
  minN?: number;          // mínimo de moedas elegíveis para rebalancear (10 por omissão)
  leg?: 'long' | 'short'; // investigação: só uma perna, a 1× bruto (o resto em dinheiro)
  breadth?: number;       // investigação: com leg 'long', fica em dinheiro se a fração de moedas com tendência > 0 for < breadth
}

export interface Row { atr: number; ret24: number; tsm: number; fund?: number }   // fund = funding médio por liquidação nos últimos 7 dias

export function scores(rows: Row[] | { atr: number; ret24: number; tsm?: number; fund?: number }[], signal: Signal, R?: () => number): number[] {
  const n = rows.length;
  const pct = (v: number[]) => {           // percentil 0..1 (empates pela média)
    const idx = v.map((x, k) => [x, k] as const).sort((a, b) => a[0] - b[0]), out = new Array(n);
    let i = 0;
    while (i < n) { let j = i; while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++; const r = n > 1 ? ((i + j) / 2) / (n - 1) : 0.5; for (let k = i; k <= j; k++) out[idx[k][1]] = r; i = j + 1; }
    return out as number[];
  };
  if (signal === 'random') return rows.map(() => (R ?? Math.random)());
  if (signal === 'xsmom') return pct(rows.map((r) => r.tsm ?? 0));
  // carry: long nas moedas com funding mais baixo (recebe ou paga menos), short nas de funding mais alto
  if (signal === 'carry') return pct(rows.map((r) => -(r.fund ?? 0)));
  if (signal === 'xsm-carry') { const a = pct(rows.map((r) => r.tsm ?? 0)), b = pct(rows.map((r) => -(r.fund ?? 0))); return a.map((x, k) => (x + b[k]) / 2); }
  const lv = pct(rows.map((r) => -r.atr)), rv = pct(rows.map((r) => -r.ret24));
  if (signal === 'lowvol') return lv;
  if (signal === 'reversal') return rv;
  return lv.map((x, k) => (x + rv[k]) / 2);
}

// Pesos-alvo (com sinal) a partir dos scores. `held` = pesos atuais, para a histerese.
export function targetWeights(syms: string[], sc: number[], sigma: number[], cfg: PortConfig, held: Map<string, number>): Map<string, number> {
  const n = syms.length, k = Math.max(1, Math.round(cfg.q * n));
  const order = sc.map((s, i) => [s, i] as const).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  const rank = new Array(n); order.forEach((i, r) => { rank[i] = r; });
  const keep = cfg.buffer ? Math.max(k, Math.round(cfg.buffer * n)) : k;
  const L = new Set<number>(), S = new Set<number>();
  for (let i = 0; i < n; i++) {
    const h = held.get(syms[i]) ?? 0;
    if (rank[i] < k || (h > 0 && rank[i] < keep)) L.add(i);
    else if (rank[i] >= n - k || (h < 0 && rank[i] >= n - keep)) S.add(i);
  }
  const out = new Map<string, number>();
  if (!L.size || !S.size) return out;
  const raw = (i: number) => cfg.weighting === 'ivol' ? 1 / sigma[i] : 1;
  if (cfg.weighting === 'ivol') {
    // peso ∝ 1/σ em toda a carteira e pernas com o mesmo risco (Σ w·σ igual nos dois lados) → aproximadamente neutra ao beta
    const rl = [...L].reduce((s, i) => s + raw(i) * sigma[i], 0), rs = [...S].reduce((s, i) => s + raw(i) * sigma[i], 0);
    const cl = 1 / rl, cs = 1 / rs;
    let g = 0; for (const i of L) g += raw(i) * cl; for (const i of S) g += raw(i) * cs;
    for (const i of L) out.set(syms[i], raw(i) * cl / g);
    for (const i of S) out.set(syms[i], -raw(i) * cs / g);
  } else {
    for (const i of L) out.set(syms[i], 0.5 / L.size);
    for (const i of S) out.set(syms[i], -0.5 / S.size);
  }
  return out;
}

// Pesos direcionais: w_i = d_i·(1/σ_i) / Σ_j (1/σ_j) com d_i ∈ {−1, 0, +1} (ivol) ou d_i / n (equal).
// Com todas as direções ≠ 0 a exposição bruta é 1×; moedas com d = 0 ficam em dinheiro (bruto < 1).
export function directionalWeights(syms: string[], dir: number[], sigma: number[], weighting: Weighting): Map<string, number> {
  const raw = (i: number) => weighting === 'ivol' ? 1 / sigma[i] : 1;
  let tot = 0; for (let i = 0; i < syms.length; i++) tot += raw(i);
  const out = new Map<string, number>();
  for (let i = 0; i < syms.length; i++) if (dir[i]) out.set(syms[i], dir[i] * raw(i) / tot);
  return out;
}

export function directions(rows: { tsm: number }[], signal: Signal, R: () => number): number[] {
  return rows.map((r) => signal === 'hold' ? 1 : signal === 'random-ts' ? (R() < 0.5 ? -1 : 1)
    : signal === 'tsmom-long' ? (r.tsm > 0 ? 1 : 0) : Math.sign(r.tsm));
}
