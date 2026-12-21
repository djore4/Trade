// _shared/micro.ts — laboratório intradiário ao vivo (microestrutura). Puro: sem rede nem base de dados.
//
// Mede, minuto a minuto, o estado do livro de ordens e o fluxo de negociações de cada moeda, e depois etiqueta cada
// minuto com o que teria acontecido a um long e a um short: alvo de +1% antes do stop de −0,5% em 60 min?
// Só recolha e medição: não decide trades nem abre ordens. Definição fixada em docs/laboratorio-intradiario.md.

export const MICRO_VERSION = 'micro-2026.12.21-v1';

// Etiqueta (fixada antes de recolher): alvo e stop em % do preço de entrada, horizonte em minutos.
export const LABEL = { tpPct: 1.0, slPct: 0.5, horizonMin: 60 };
// Custo de ida e volta (% do nocional) usado na avaliação: comissão taker 0,055% + slippage 0,03% em cada lado.
// O spread já está pago na entrada (long ao ask, short ao bid).
export const COST_RT = 0.17;
// Taxa de acerto mínima para dar lucro com o alvo, o stop e o custo acima: p·tp − (1−p)·sl − custo = 0.
export const breakEven = (tp = LABEL.tpPct, sl = LABEL.slPct, cost = COST_RT) => (sl + cost) / (tp + sl);
// Bandas de profundidade, em pontos-base (0,01%) a partir do preço médio.
export const BANDS_BPS = [5, 10, 25] as const;

export type Level = [number, number];   // [preço, quantidade]

export interface BookFeat {
  bid: number; ask: number; mid: number;
  spread_bps: number;
  micro_bps: number;        // microprice (ponderado pelas quantidades do 1.º nível) face ao preço médio, em pb
  imb_l1: number;           // (q_bid − q_ask) / (q_bid + q_ask) no 1.º nível
  cover_bps: number;        // até onde o livro recebido chega, do lado mais curto (bandas para lá disto ficam nulas)
  dep: Record<string, number | null>;   // b5, a5, b10, a10, b25, a25: nocional em USD dentro da banda
  imb: Record<string, number | null>;   // i5, i10, i25: (bid − ask) / (bid + ask) do nocional dentro da banda
}

const fin = (x: number) => Number.isFinite(x);

// Livro de ordens → características. bids por preço decrescente, asks crescente (como a Bybit devolve).
export function bookFeatures(bids: Level[], asks: Level[]): BookFeat | null {
  if (!bids.length || !asks.length) return null;
  const [bid, qb] = bids[0], [ask, qa] = asks[0];
  if (!(bid > 0 && ask > bid && qb > 0 && qa > 0)) return null;
  const mid = (bid + ask) / 2;
  const spread_bps = (ask - bid) / mid * 1e4;
  const micro = (bid * qa + ask * qb) / (qa + qb);
  const cover_bps = Math.min((mid - bids[bids.length - 1][0]) / mid, (asks[asks.length - 1][0] - mid) / mid) * 1e4;
  const dep: Record<string, number | null> = {}, imb: Record<string, number | null> = {};
  for (const w of BANDS_BPS) {
    if (cover_bps < w) { dep['b' + w] = null; dep['a' + w] = null; imb['i' + w] = null; continue; }
    const lo = mid * (1 - w / 1e4), hi = mid * (1 + w / 1e4);
    let b = 0, a = 0;
    for (const [p, q] of bids) { if (p < lo) break; b += p * q; }
    for (const [p, q] of asks) { if (p > hi) break; a += p * q; }
    dep['b' + w] = b; dep['a' + w] = a; imb['i' + w] = b + a > 0 ? (b - a) / (b + a) : null;
  }
  return { bid, ask, mid, spread_bps, micro_bps: (micro - mid) / mid * 1e4, imb_l1: (qb - qa) / (qb + qa), cover_bps, dep, imb };
}

export interface Trade { t: number; p: number; q: number; side: 'Buy' | 'Sell' }   // side = lado agressor (taker)
export interface TradeAgg {
  n: number; buy_usd: number; sell_usd: number; vwap: number | null; hi: number | null; lo: number | null;
  max_tr_usd: number; cov: number;   // cov: fração do minuto coberta pelos dados recebidos (1 = completo)
}

// Negociações recentes → fluxo do minuto [from, to). `limit` = máximo que a API devolve: se veio o máximo e a mais antiga
// é posterior a `from`, faltam negociações no início do minuto e a cobertura fica abaixo de 1.
export function tradeAgg(all: Trade[], from: number, to: number, limit: number): TradeAgg {
  let n = 0, buy = 0, sell = 0, pq = 0, q = 0, hi = -Infinity, lo = Infinity, mx = 0, oldest = Infinity;
  for (const x of all) {
    if (x.t < oldest) oldest = x.t;
    if (x.t < from || x.t >= to || !(x.p > 0 && x.q > 0)) continue;
    const usd = x.p * x.q;
    n++; pq += usd; q += x.q; if (x.p > hi) hi = x.p; if (x.p < lo) lo = x.p; if (usd > mx) mx = usd;
    if (x.side === 'Buy') buy += usd; else sell += usd;
  }
  const cov = all.length < limit || oldest <= from ? 1 : Math.max(0, Math.min(1, (to - oldest) / (to - from)));
  return { n, buy_usd: buy, sell_usd: sell, vwap: q > 0 ? pq / q : null, hi: n ? hi : null, lo: n ? lo : null, max_tr_usd: mx, cov };
}

export interface Bar1 { t: number; o: number; h: number; l: number; c: number }
export type Outcome = 'tp' | 'sl' | 'amb' | 'time';
export interface Label { out: Outcome; mins: number; ret: number; mfe: number; mae: number }

// Percurso de um trade a partir da entrada, com velas de 1 min a começar no minuto da entrada.
// dir 1 = long (entrada ao ask), −1 = short (entrada ao bid). Alvo e stop em % do preço de entrada.
// Stop e alvo na mesma vela → 'amb' (não se sabe qual veio primeiro; na avaliação conta como perda).
// Sem nenhum dos dois até ao fim do horizonte → 'time', com o retorno no fecho da última vela.
// Devolve null se faltarem velas para cobrir o horizonte.
export function labelPath(entry: number, dir: 1 | -1, bars: Bar1[], tpPct = LABEL.tpPct, slPct = LABEL.slPct, horizonMin = LABEL.horizonMin): Label | null {
  if (!(entry > 0) || bars.length < horizonMin) return null;
  let mfe = 0, mae = 0;
  for (let k = 0; k < horizonMin; k++) {
    const b = bars[k];
    const fav = dir > 0 ? (b.h / entry - 1) * 100 : (1 - b.l / entry) * 100;
    const adv = dir > 0 ? (b.l / entry - 1) * 100 : (1 - b.h / entry) * 100;
    const tp = fav >= tpPct, sl = adv <= -slPct;
    if (tp && sl) return { out: 'amb', mins: k + 1, ret: -slPct, mfe: Math.max(mfe, fav), mae: Math.min(mae, adv) };
    if (sl) return { out: 'sl', mins: k + 1, ret: -slPct, mfe: Math.max(mfe, fav), mae: Math.min(mae, adv) };
    if (tp) return { out: 'tp', mins: k + 1, ret: tpPct, mfe: Math.max(mfe, fav), mae: Math.min(mae, adv) };
    if (fav > mfe) mfe = fav; if (adv < mae) mae = adv;
  }
  const last = bars[horizonMin - 1];
  const ret = dir > 0 ? (last.c / entry - 1) * 100 : (1 - last.c / entry) * 100;
  return fin(ret) ? { out: 'time', mins: horizonMin, ret, mfe, mae } : null;
}

// Velas de 1 min contíguas a partir de t0 (exatamente n, sem buracos), ou null.
export function barsFrom(bars: Bar1[], t0: number, n: number): Bar1[] | null {
  const i = bars.findIndex((b) => b.t === t0);
  if (i < 0 || i + n > bars.length) return null;
  const out = bars.slice(i, i + n);
  for (let k = 1; k < n; k++) if (out[k].t - out[k - 1].t !== 60_000) return null;
  return out;
}
