// backtest/regime/regime.ts — estado do mercado num instante t (puro; só dados conhecidos em t).
// Diagnóstico, não filtro: docs/preregisto-tendencia-regime.md. Sete variáveis, cada uma com 2 ou 3 estados.
import { asOf, type MacroId, type Obs } from './macro.ts';

const DAY = 86_400_000;
export interface DayClose { t: number; c: number }      // t = abertura do dia (UTC); o fecho é conhecido em t + 1 dia

export interface RegimeInputs { macro: Record<MacroId | 'FNG', Obs[]>; btcDaily: DayClose[] }

export const REGIME_VARS = [
  { id: 'btc_ma200', label: 'BTC vs média de 200 dias', states: ['acima', 'abaixo'] },
  { id: 'alts_btc', label: 'Altcoins vs BTC, 28 dias (proxy BTC/TOTAL2)', states: ['alts a ganhar', 'BTC a ganhar'] },
  { id: 'dxy', label: 'Dólar amplo, 60 dias', states: ['a descer', 'a subir'] },
  { id: 'liq', label: 'Liquidez líquida da Fed, 13 semanas', states: ['a crescer', 'a encolher'] },
  { id: 'juro2a', label: 'Juro a 2 anos, 90 dias', states: ['a descer', 'a subir'] },
  { id: 'fng', label: 'Fear & Greed', states: ['medo extremo', 'neutro', 'ganância extrema'] },
  { id: 'vix', label: 'VIX', states: ['calmo', 'stress'] },
] as const;
export type RegimeId = typeof REGIME_VARS[number]['id'];
export type Regime = Record<RegimeId, string | null>;
export type RegimeValues = Record<RegimeId, number | null>;

// Liquidez líquida (mM$) = balanço da Fed − conta do Tesouro − reverse repo.
export function netLiq(m: RegimeInputs['macro'], t: number): number | null {
  const w = asOf(m.WALCL, t), g = asOf(m.WTREGEN, t), r = asOf(m.RRPONTSYD, t, 10);
  return w == null || g == null || r == null ? null : w / 1000 - g - r;
}

export function btcVsMa(d: DayClose[], t: number, n = 200): number | null {
  let hi = d.length; while (hi > 0 && d[hi - 1].t + DAY > t) hi--;       // só dias já fechados em t
  if (hi < n || t - (d[hi - 1].t + DAY) > 3 * DAY) return null;
  let s = 0; for (let k = hi - n; k < hi; k++) s += d[k].c;
  return (d[hi - 1].c / (s / n) - 1) * 100;
}

const chg = (s: Obs[], t: number, days: number, stale = 21) => {
  const a = asOf(s, t, stale), b = asOf(s, t - days * DAY, stale); return a == null || b == null ? null : a - b;
};

// Valores numéricos em t. altsVsBtc vem de fora (precisa do universo): mediana das altcoins − BTC, ret 28 d (%).
export function regimeValues(inp: RegimeInputs, t: number, altsVsBtc: number | null): RegimeValues {
  const m = inp.macro, l0 = netLiq(m, t), l1 = netLiq(m, t - 91 * DAY);
  const d0 = asOf(m.DTWEXBGS, t), d1 = asOf(m.DTWEXBGS, t - 60 * DAY);
  return {
    btc_ma200: btcVsMa(inp.btcDaily, t),
    alts_btc: altsVsBtc,
    dxy: d0 == null || d1 == null ? null : (d0 / d1 - 1) * 100,
    liq: l0 == null || l1 == null ? null : l0 - l1,
    juro2a: chg(m.DGS2, t, 90, 10),
    fng: asOf(m.FNG, t, 5),
    vix: asOf(m.VIXCLS, t, 10),
  };
}

export function classify(v: RegimeValues): Regime {
  const two = (x: number | null, pos: string, neg: string) => x == null ? null : x > 0 ? pos : neg;
  return {
    btc_ma200: two(v.btc_ma200, 'acima', 'abaixo'),
    alts_btc: two(v.alts_btc, 'alts a ganhar', 'BTC a ganhar'),
    dxy: two(v.dxy, 'a subir', 'a descer'),
    liq: two(v.liq, 'a crescer', 'a encolher'),
    juro2a: two(v.juro2a, 'a subir', 'a descer'),
    fng: v.fng == null ? null : v.fng < 25 ? 'medo extremo' : v.fng > 75 ? 'ganância extrema' : 'neutro',
    vix: v.vix == null ? null : v.vix > 25 ? 'stress' : 'calmo',
  };
}

// Episódios: sequências seguidas (diárias) do mesmo estado com pelo menos minDays dias.
export function episodes(daily: (string | null)[], state: string, minDays = 14): number {
  let n = 0, run = 0;
  for (const s of [...daily, null]) { if (s === state) run++; else { if (run >= minDays) n++; run = 0; } }
  return n;
}

// Diferença de médias (Welch): t da média de `a` contra a de `b`.
export function welchT(a: number[], b: number[]): number | null {
  if (a.length < 3 || b.length < 3) return null;
  const m = (x: number[]) => x.reduce((s, y) => s + y, 0) / x.length;
  const v = (x: number[]) => { const u = m(x); return x.reduce((s, y) => s + (y - u) ** 2, 0) / (x.length - 1); };
  const se = Math.sqrt(v(a) / a.length + v(b) / b.length);
  return se > 0 ? (m(a) - m(b)) / se : null;
}
