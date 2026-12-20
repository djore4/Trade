// _shared/features/registry.ts — Feature Engine do CryptoScan: definição canónica das features.
//
// O que é: descreve o mercado em números. Não decide nada (sem long/short); isso é do laboratório / Research.
// O mesmo código serve o laboratório (histórico) e, mais tarde, a produção (cs-bot / snapshots ao vivo).
//
// Tempo (sem olhar para o futuro): tudo é calculado para um instante de decisão `t` (ms) e só usa dados
// DISPONÍVEIS em t — available_at ≤ t:
//   - vela de 1 h com abertura b.t → disponível no fecho, b.t + 1 h;
//   - funding liquidado com timestamp f.t → disponível em f.t;
//   - open interest com timestamp o.t → disponível em o.t + OI_LAG (margem para publicação);
// Dados em falta/insuficientes/desatualizados → a feature fica sem valor, com o motivo (nunca zero).
//
// Versionamento: FEATURE_SET_VERSION muda sempre que uma fórmula, janela ou normalização muda;
// cada feature tem também a sua versão. Resultados de versões diferentes não se misturam.
import {
  adx, atr, bbWidths, emaTail, logRet, pctRankLast, pearson, rets, rsi, std, zOf, type Bar,
} from './math.ts';

export const FEATURE_SET_VERSION = 'fs-2026.12.21-v2';   // v2: + ret_14d, ret_28d, tsmom_vn (tendência de dias); v1 sem alterações
export const H1 = 3_600_000;
export const OI_LAG = 5 * 60_000;

export type Family = 'tendencia' | 'volatilidade' | 'volume' | 'derivados' | 'relativa' | 'mercado';
export type Missing = 'insuficiente' | 'desatualizado' | 'em_falta' | 'nao_aplicavel';
export type Kind = 'num' | 'cat';
// Onde a feature pode ser calculada AO VIVO: 'bybit' = com os endpoints que o cs-bot já usa;
// 'binance' = só com dados da Binance (ex.: volume agressor). Uma feature 'binance' só serve produção se
// o bot passar a ler a Binance — senão é investigação pura.
export type Live = 'bybit' | 'binance';

export interface Series1h {
  symbol: string;
  k60: Bar[];                                   // velas de 1 h, por ordem
  funding: { t: number; r: number }[];          // liquidado, r em fração
  oi: { t: number; v: number }[];
}

// Contexto já cortado ao instante de decisão: índices do último elemento DISPONÍVEL (−1 = nenhum).
export interface Ctx {
  t: number; symbol: string;
  b: Bar[]; i: number;
  f: { t: number; r: number }[]; fi: number;
  oi: { t: number; v: number }[]; oii: number;
  btc: Bar[] | null; bi: number;
}

const lastLE = <T>(a: T[], t: number, key: (x: T) => number) => {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (key(a[m]) <= t) lo = m + 1; else hi = m; }
  return lo - 1;
};

// Constrói o contexto point-in-time. É o ÚNICO sítio onde se decide o que é "conhecido em t".
export function contextAt(s: Series1h, t: number, btc: Bar[] | null): Ctx {
  return {
    t, symbol: s.symbol,
    b: s.k60, i: lastLE(s.k60, t, (x) => x.t + H1),
    f: s.funding, fi: lastLE(s.funding, t, (x) => x.t),
    oi: s.oi, oii: lastLE(s.oi, t, (x) => x.t + OI_LAG),
    btc, bi: btc ? lastLE(btc, t, (x) => x.t + H1) : -1,
  };
}

export interface FeatureDef {
  id: string; family: Family; kind: Kind; version: number; live: Live;
  window: string;        // dados que lê (documentação)
  desc: string;          // o que mede, em português simples
  formula: string;
  calc(c: Ctx): number | Missing;
}

// ── verificações comuns ──────────────────────────────────────────────────
// A última vela fechada tem de ser a da hora anterior (senão há buraco nos dados).
const fresh = (c: Ctx): Missing | null => c.i < 0 ? 'em_falta' : c.b[c.i].t + H1 !== c.t ? 'desatualizado' : null;
const need = (c: Ctx, n: number): Missing | null => fresh(c) ?? (c.i - n < 0 ? 'insuficiente' : null);
const num = (x: number | null | undefined): number | Missing => x == null || !Number.isFinite(x) ? 'insuficiente' : x;

function retF(n: number) { return (c: Ctx) => need(c, n) ?? num(logRet(c.b, c.i, n)); }

// Volatilidade por hora (σ dos retornos de 1 h, %) nas últimas n horas.
export function volPerHour(b: Bar[], i: number, n: number): number | null {
  const r = rets(b, i, n); if (!r) return null;
  const s = std(r); return Number.isFinite(s) && s > 0 ? s : null;
}

// OI em t−h (amostra disponível nesse instante, até 30 min de atraso).
function oiAt(c: Ctx, tt: number): number | null {
  const k = lastLE(c.oi, tt, (x) => x.t + OI_LAG);
  if (k < 0 || tt - (c.oi[k].t + OI_LAG) > 30 * 60_000) return null;
  return c.oi[k].v;
}
function oiChg(h: number) {
  return (c: Ctx): number | Missing => {
    if (c.oii < 0) return 'em_falta';
    const now = oiAt(c, c.t), then = oiAt(c, c.t - h * H1);
    if (now == null) return 'desatualizado';
    if (then == null) return 'insuficiente';
    return num(Math.log(now / then) * 100);
  };
}

const sumV = (b: Bar[], from: number, to: number) => { let s = 0; for (let j = from; j <= to; j++) s += b[j].v; return s; };

export const FEATURES: FeatureDef[] = [
  // ── Tendência e momentum ──
  { id: 'ret_1h', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '2 velas 1h', desc: 'Variação na última hora (%).', formula: 'ln(c_t / c_t−1)·100', calc: retF(1) },
  { id: 'ret_4h', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '5 velas 1h', desc: 'Variação nas últimas 4 horas (%).', formula: 'ln(c_t / c_t−4)·100', calc: retF(4) },
  { id: 'ret_24h', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '25 velas 1h', desc: 'Variação nas últimas 24 horas (%).', formula: 'ln(c_t / c_t−24)·100', calc: retF(24) },
  { id: 'ret_7d', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '169 velas 1h', desc: 'Variação nos últimos 7 dias (%).', formula: 'ln(c_t / c_t−168)·100', calc: retF(168) },
  {
    id: 'mom_7d_vn', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '169 velas 1h',
    desc: 'Momentum de 7 dias ajustado à volatilidade da própria moeda (comparável entre moedas).',
    formula: 'ret_7d / (σ_1h(168)·√168)',
    calc: (c) => need(c, 168) ?? num(logRet(c.b, c.i, 168)! / ((volPerHour(c.b, c.i, 168) ?? NaN) * Math.sqrt(168))),
  },
  { id: 'ret_14d', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '337 velas 1h', desc: 'Variação nos últimos 14 dias (%).', formula: 'ln(c_t / c_t−336)·100', calc: retF(336) },
  { id: 'ret_28d', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '673 velas 1h', desc: 'Variação nos últimos 28 dias (%).', formula: 'ln(c_t / c_t−672)·100', calc: retF(672) },
  {
    id: 'tsmom_vn', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '673 velas 1h',
    desc: 'Tendência de dias: média das variações a 7, 14 e 28 dias, cada uma em desvios-padrão da própria moeda. Positivo = a subir.',
    formula: 'média_n∈{168,336,672} ln(c_t / c_t−n) / (σ_1h(672)·√n)',
    calc: (c) => {
      const m = need(c, 672); if (m) return m;
      const sg = volPerHour(c.b, c.i, 672); if (!sg) return 'insuficiente';
      return num([168, 336, 672].reduce((a, n) => a + logRet(c.b, c.i, n)! / (sg * Math.sqrt(n)), 0) / 3);
    },
  },
  {
    id: 'ema_dist_20', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '100 velas 1h',
    desc: 'Distância do preço à EMA 20, em ATR (positivo = acima da média).', formula: '(c − EMA20) / ATR14',
    calc: (c) => {
      const m = need(c, 100); if (m) return m;
      const e = emaTail(c.b, c.i, 20, 100), a = atr(c.b, c.i, 14);
      return e && a ? num((c.b[c.i].c - e[0]) / a) : 'insuficiente';
    },
  },
  {
    id: 'ema_slope_20', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '100 velas 1h',
    desc: 'Inclinação da EMA 20 nas últimas 4 h, em ATR.', formula: '(EMA20_t − EMA20_t−4) / ATR14',
    calc: (c) => {
      const m = need(c, 100); if (m) return m;
      const e = emaTail(c.b, c.i, 20, 100, 5), a = atr(c.b, c.i, 14);
      return e && a ? num((e[4] - e[0]) / a) : 'insuficiente';
    },
  },
  {
    id: 'er_24h', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '25 velas 1h',
    desc: 'Eficiência do movimento em 24 h (0 = só ruído, 1 = linha reta). Mede tendência vs lateral.',
    formula: '|c_t − c_t−24| / Σ|Δc|',
    calc: (c) => {
      const m = need(c, 24); if (m) return m;
      let path = 0; for (let j = c.i - 23; j <= c.i; j++) path += Math.abs(c.b[j].c - c.b[j - 1].c);
      return path > 0 ? Math.abs(c.b[c.i].c - c.b[c.i - 24].c) / path : 'insuficiente';
    },
  },
  { id: 'rsi_14', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '100 velas 1h', desc: 'RSI 14 (Wilder) em velas de 1 h.', formula: 'RSI Wilder, janela fixa de 100 velas', calc: (c) => need(c, 100) ?? num(rsi(c.b, c.i, 14, 100)) },
  { id: 'adx_14', family: 'tendencia', kind: 'num', version: 1, live: 'bybit', window: '100 velas 1h', desc: 'ADX 14: força da tendência, sem direção.', formula: 'ADX Wilder, janela fixa de 100 velas', calc: (c) => need(c, 100) ?? num(adx(c.b, c.i, 14, 100)) },

  // ── Volatilidade ──
  { id: 'atr_pct', family: 'volatilidade', kind: 'num', version: 1, live: 'bybit', window: '15 velas 1h', desc: 'ATR 14 em % do preço.', formula: 'ATR14 / c · 100', calc: (c) => need(c, 14) ?? num(atr(c.b, c.i, 14)! / c.b[c.i].c * 100) },
  {
    id: 'rv_24h', family: 'volatilidade', kind: 'num', version: 1, live: 'bybit', window: '25 velas 1h',
    desc: 'Volatilidade realizada das últimas 24 h (% por dia).', formula: 'σ(ret 1h, 24)·√24',
    calc: (c) => need(c, 24) ?? num((volPerHour(c.b, c.i, 24) ?? NaN) * Math.sqrt(24)),
  },
  {
    id: 'rv_ratio', family: 'volatilidade', kind: 'num', version: 1, live: 'bybit', window: '169 velas 1h',
    desc: 'Volatilidade de 24 h a dividir pela de 7 dias (> 1 = a expandir, < 1 = comprimida).', formula: 'σ_1h(24) / σ_1h(168)',
    calc: (c) => need(c, 168) ?? num((volPerHour(c.b, c.i, 24) ?? NaN) / (volPerHour(c.b, c.i, 168) ?? NaN)),
  },
  {
    id: 'bbw_pct_30d', family: 'volatilidade', kind: 'num', version: 1, live: 'bybit', window: '739 velas 1h',
    desc: 'Largura das Bollinger (20) face aos últimos 30 dias (0 = a mais estreita, 1 = a mais larga).',
    formula: 'percentil de BBW20_t entre BBW20 das últimas 720 h',
    calc: (c) => { const m = need(c, 738); if (m) return m; const w = bbWidths(c.b, c.i, 20, 720); return w ? num(pctRankLast(w)) : 'insuficiente'; },
  },

  // ── Volume ──
  {
    id: 'vol_z_7d', family: 'volume', kind: 'num', version: 1, live: 'bybit', window: '169 velas 1h',
    desc: 'Volume da última hora face às 168 anteriores (z-score do log).', formula: 'z(ln v_t | ln v_t−168..t−1)',
    calc: (c) => {
      const m = need(c, 168); if (m) return m;
      if (!(c.b[c.i].v > 0)) return 'insuficiente';
      const h: number[] = []; for (let j = c.i - 168; j < c.i; j++) if (c.b[j].v > 0) h.push(Math.log(c.b[j].v));
      return h.length < 100 ? 'insuficiente' : num(zOf(Math.log(c.b[c.i].v), h));
    },
  },
  {
    id: 'vol_ratio_24h', family: 'volume', kind: 'num', version: 1, live: 'bybit', window: '192 velas 1h',
    desc: 'Volume das últimas 24 h a dividir pela média diária dos 7 dias anteriores.', formula: 'Σv(24) / (Σv(168 anteriores)/7)',
    calc: (c) => { const m = need(c, 191); if (m) return m; const prev = sumV(c.b, c.i - 191, c.i - 24) / 7; return prev > 0 ? num(sumV(c.b, c.i - 23, c.i) / prev) : 'insuficiente'; },
  },
  {
    id: 'taker_imb_4h', family: 'volume', kind: 'num', version: 1, live: 'binance', window: '4 velas 1h (volume agressor)',
    desc: 'Desequilíbrio do volume agressor nas últimas 4 h (+1 = só compras a mercado, −1 = só vendas).',
    formula: '(2·Σ taker_buy − Σv) / Σv',
    calc: (c) => {
      const m = need(c, 3); if (m) return m;
      let v = 0, tb = 0; for (let j = c.i - 3; j <= c.i; j++) { if (c.b[j].tb == null) return 'em_falta'; v += c.b[j].v; tb += c.b[j].tb!; }
      return v > 0 ? num((2 * tb - v) / v) : 'insuficiente';
    },
  },

  // ── Derivados e posicionamento ──
  {
    id: 'funding_bps', family: 'derivados', kind: 'num', version: 1, live: 'bybit', window: 'último funding liquidado',
    desc: 'Último funding LIQUIDADO, em pontos base por período (não o previsto).', formula: 'r·10⁴',
    calc: (c) => c.fi < 0 ? 'em_falta' : c.t - c.f[c.fi].t > 9 * H1 ? 'desatualizado' : num(c.f[c.fi].r * 1e4),
  },
  {
    id: 'funding_z_30d', family: 'derivados', kind: 'num', version: 1, live: 'bybit', window: 'fundings liquidados dos últimos 30 dias',
    desc: 'Funding atual face ao do último mês da mesma moeda (z-score).', formula: 'z(r_último | r dos 30 dias anteriores)',
    calc: (c) => {
      if (c.fi < 0) return 'em_falta';
      if (c.t - c.f[c.fi].t > 9 * H1) return 'desatualizado';
      const h: number[] = []; for (let k = c.fi - 1; k >= 0 && c.f[k].t > c.f[c.fi].t - 30 * 24 * H1; k--) h.push(c.f[k].r);
      return h.length < 20 ? 'insuficiente' : num(zOf(c.f[c.fi].r, h));
    },
  },
  { id: 'oi_chg_1h', family: 'derivados', kind: 'num', version: 1, live: 'bybit', window: 'OI agora e há 1 h', desc: 'Variação do open interest em 1 h (%).', formula: 'ln(OI_t / OI_t−1h)·100', calc: oiChg(1) },
  { id: 'oi_chg_4h', family: 'derivados', kind: 'num', version: 1, live: 'bybit', window: 'OI agora e há 4 h', desc: 'Variação do open interest em 4 h (%).', formula: 'ln(OI_t / OI_t−4h)·100', calc: oiChg(4) },
  { id: 'oi_chg_24h', family: 'derivados', kind: 'num', version: 1, live: 'bybit', window: 'OI agora e há 24 h', desc: 'Variação do open interest em 24 h (%).', formula: 'ln(OI_t / OI_t−24h)·100', calc: oiChg(24) },
  {
    id: 'oi_price_4h', family: 'derivados', kind: 'cat', version: 1, live: 'bybit', window: 'preço e OI, 4 h',
    desc: 'Quadrante preço/OI em 4 h: 1 preço↑ OI↑, 2 preço↑ OI↓, 3 preço↓ OI↑, 4 preço↓ OI↓.',
    formula: 'sinal(ret_4h), sinal(oi_chg_4h)',
    calc: (c) => {
      const m = need(c, 4); if (m) return m;
      const o = oiChg(4)(c); if (typeof o === 'string') return o;
      const p = logRet(c.b, c.i, 4)!;
      return p >= 0 ? (o >= 0 ? 1 : 2) : (o >= 0 ? 3 : 4);
    },
  },

  // ── Força relativa (face ao BTC) ──
  {
    id: 'rs_btc_24h', family: 'relativa', kind: 'num', version: 1, live: 'bybit', window: '25 velas 1h (moeda e BTC)',
    desc: 'Variação de 24 h da moeda menos a do BTC (pontos %).', formula: 'ret_24h − ret_24h(BTC)',
    calc: (c) => {
      if (c.symbol === 'BTCUSDT') return 'nao_aplicavel';
      const m = need(c, 24); if (m) return m;
      if (!c.btc || c.bi < 24 || c.btc[c.bi].t !== c.b[c.i].t) return 'em_falta';
      return num(logRet(c.b, c.i, 24)! - logRet(c.btc, c.bi, 24)!);
    },
  },
  {
    id: 'btc_corr_7d', family: 'relativa', kind: 'num', version: 1, live: 'bybit', window: '169 velas 1h (moeda e BTC)',
    desc: 'Correlação dos retornos de 1 h com o BTC nos últimos 7 dias.', formula: 'ρ(ret 1h moeda, ret 1h BTC; 168)',
    calc: (c) => {
      if (c.symbol === 'BTCUSDT') return 'nao_aplicavel';
      const m = need(c, 168); if (m) return m;
      if (!c.btc || c.bi < 168 || c.btc[c.bi].t !== c.b[c.i].t) return 'em_falta';
      return num(pearson(rets(c.b, c.i, 168)!, rets(c.btc, c.bi, 168)!));
    },
  },
];

// Features de corte transversal: dependem de TODAS as moedas no mesmo instante. Calculam-se depois das
// individuais, a partir dos valores destas (o cs-bot tem o universo inteiro em cada corrida, por isso é igual ao vivo).
export interface CrossDef { id: string; family: Family; kind: Kind; version: number; live: Live; desc: string; formula: string; scope: 'moeda' | 'mercado' }
export const CROSS: CrossDef[] = [
  { id: 'xs_rank_7d', family: 'relativa', kind: 'num', version: 1, live: 'bybit', scope: 'moeda', desc: 'Posição da moeda no universo pelo momentum de 7 dias ajustado à volatilidade (0 = mais fraca, 1 = mais forte).', formula: 'rank(mom_7d_vn) / (n−1)' },
  { id: 'xs_rank_24h', family: 'relativa', kind: 'num', version: 1, live: 'bybit', scope: 'moeda', desc: 'Posição da moeda no universo pela variação de 24 h (0 = pior, 1 = melhor).', formula: 'rank(ret_24h) / (n−1)' },
  { id: 'breadth_24h', family: 'mercado', kind: 'num', version: 1, live: 'bybit', scope: 'mercado', desc: 'Fração das moedas do universo a subir nas últimas 24 h.', formula: '#(ret_24h > 0) / n' },
  { id: 'disp_24h', family: 'mercado', kind: 'num', version: 1, live: 'bybit', scope: 'mercado', desc: 'Dispersão das variações de 24 h entre moedas (σ, pontos %).', formula: 'σ(ret_24h entre moedas)' },
];
export const MIN_UNIVERSE = 8;   // abaixo disto as features transversais ficam 'insuficiente'

export type Value = number | Missing;
export interface Snapshot { symbol: string; t: number; version: string; values: Record<string, Value> }

export function snapshot(s: Series1h, t: number, btc: Bar[] | null, defs: FeatureDef[] = FEATURES): Snapshot {
  const c = contextAt(s, t, btc), values: Record<string, Value> = {};
  for (const d of defs) values[d.id] = d.calc(c);
  return { symbol: s.symbol, t, version: FEATURE_SET_VERSION, values };
}

// Acrescenta as features transversais a um conjunto de snapshots do MESMO instante.
export function addCross(snaps: Snapshot[]): void {
  const pick = (id: string) => snaps.map((s) => s.values[id]).map((v) => typeof v === 'number' ? v : NaN);
  const rankInto = (src: string, dst: string) => {
    const x = pick(src), idx = x.map((v, k) => [v, k] as const).filter(([v]) => Number.isFinite(v)).sort((a, b) => a[0] - b[0]);
    for (const s of snaps) s.values[dst] = 'insuficiente';
    if (idx.length < MIN_UNIVERSE) return;
    idx.forEach(([, k], r) => { snaps[k].values[dst] = r / (idx.length - 1); });
  };
  rankInto('mom_7d_vn', 'xs_rank_7d');
  rankInto('ret_24h', 'xs_rank_24h');
  const r24 = pick('ret_24h').filter(Number.isFinite);
  const br: Value = r24.length < MIN_UNIVERSE ? 'insuficiente' : r24.filter((v) => v > 0).length / r24.length;
  const dp: Value = r24.length < MIN_UNIVERSE ? 'insuficiente' : std(r24);
  for (const s of snaps) { s.values.breadth_24h = br; s.values.disp_24h = dp; }
}

export const ALL_IDS = [...FEATURES.map((f) => f.id), ...CROSS.map((f) => f.id)];
