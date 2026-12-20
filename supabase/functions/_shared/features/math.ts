// _shared/features/math.ts — funções numéricas puras do Feature Engine.
//
// Regra de desenho: cada função lê só a JANELA que declara, terminando no índice `i` (inclusive).
// O resultado não depende de quanto histórico existe antes da janela. Assim o cálculo ao vivo
// (com poucas centenas de velas) dá exatamente o mesmo valor que o recálculo sobre anos de dados.
// (O cs-engine atual não cumpre isto: o ATR/ADX com suavização de Wilder muda consoante o n.º de velas recebidas.)
// Sem dados suficientes devolve null; nunca substitui por zero.

export interface Bar { t: number; o: number; h: number; l: number; c: number; v: number; tb?: number }

export const mean = (a: ArrayLike<number>, from = 0, to = a.length) => {
  let s = 0; for (let k = from; k < to; k++) s += a[k];
  return to > from ? s / (to - from) : NaN;
};
// Desvio-padrão amostral (n − 1).
export const std = (a: ArrayLike<number>, from = 0, to = a.length) => {
  const n = to - from; if (n < 2) return NaN;
  const m = mean(a, from, to); let s = 0;
  for (let k = from; k < to; k++) s += (a[k] - m) ** 2;
  return Math.sqrt(s / (n - 1));
};
const ok = (x: number) => Number.isFinite(x);

// Retorno logarítmico em % entre o fecho i−n e o fecho i.
export function logRet(b: Bar[], i: number, n: number): number | null {
  if (i - n < 0) return null;
  const r = Math.log(b[i].c / b[i - n].c) * 100;
  return ok(r) ? r : null;
}

// Retornos log (%) das `n` velas que terminam em i: r[k] = ln(c[k]/c[k−1]).
export function rets(b: Bar[], i: number, n: number): number[] | null {
  if (i - n < 0) return null;
  const out = new Array(n);
  for (let k = 0; k < n; k++) { const j = i - n + 1 + k; out[k] = Math.log(b[j].c / b[j - 1].c) * 100; }
  return out;
}

const trueRange = (b: Bar[], j: number) => Math.max(b[j].h - b[j].l, Math.abs(b[j].h - b[j - 1].c), Math.abs(b[j].l - b[j - 1].c));

// ATR simples: média do true range das últimas p velas (sem cadeia de Wilder → janela fixa de p+1 velas).
export function atr(b: Bar[], i: number, p = 14): number | null {
  if (i - p < 0) return null;
  let s = 0; for (let j = i - p + 1; j <= i; j++) s += trueRange(b, j);
  return s / p;
}

// EMA calculada SÓ sobre a janela [i−win+1, i], semeada com a SMA das primeiras p velas da janela.
// Devolve a série da EMA nos últimos `tail` pontos (o último é a EMA em i).
export function emaTail(b: Bar[], i: number, p: number, win: number, tail = 1): number[] | null {
  const s0 = i - win + 1; if (s0 < 0 || win < p + tail) return null;
  const k = 2 / (p + 1);
  let e = 0; for (let j = s0; j < s0 + p; j++) e += b[j].c; e /= p;
  const out: number[] = [];
  for (let j = s0 + p; j <= i; j++) { e = b[j].c * k + e * (1 - k); if (j > i - tail) out.push(e); }
  return out.length === tail ? out : null;
}

// RSI de Wilder sobre janela fixa `win` (semente = médias simples das primeiras p variações).
export function rsi(b: Bar[], i: number, p = 14, win = 100): number | null {
  const s0 = i - win + 1; if (s0 < 1 || win < p + 1) return null;
  let up = 0, dn = 0;
  for (let j = s0; j < s0 + p; j++) { const d = b[j].c - b[j - 1].c; if (d > 0) up += d; else dn -= d; }
  up /= p; dn /= p;
  for (let j = s0 + p; j <= i; j++) {
    const d = b[j].c - b[j - 1].c;
    up = (up * (p - 1) + Math.max(d, 0)) / p; dn = (dn * (p - 1) + Math.max(-d, 0)) / p;
  }
  if (up + dn === 0) return 50;
  return 100 * up / (up + dn);
}

// ADX de Wilder sobre janela fixa `win`.
export function adx(b: Bar[], i: number, p = 14, win = 100): number | null {
  const s0 = i - win + 1; if (s0 < 1 || win < 3 * p) return null;
  let trS = 0, pS = 0, mS = 0, n = 0, dxS = 0, nd = 0, a: number | null = null;
  for (let j = s0; j <= i; j++) {
    const up = b[j].h - b[j - 1].h, down = b[j - 1].l - b[j].l;
    const pdm = up > down && up > 0 ? up : 0, mdm = down > up && down > 0 ? down : 0, tr = trueRange(b, j);
    if (n < p) { trS += tr; pS += pdm; mS += mdm; n++; if (n < p) continue; }
    else { trS = trS - trS / p + tr; pS = pS - pS / p + pdm; mS = mS - mS / p + mdm; }
    const pdi = trS ? 100 * pS / trS : 0, mdi = trS ? 100 * mS / trS : 0;
    const dx = pdi + mdi ? 100 * Math.abs(pdi - mdi) / (pdi + mdi) : 0;
    if (a == null) { dxS += dx; nd++; if (nd === p) a = dxS / p; }
    else a = (a * (p - 1) + dx) / p;
  }
  return a;
}

// Largura das Bollinger (4·σ/média) de cada vela na janela [i−win+1, i], por somas móveis (O(win)).
export function bbWidths(b: Bar[], i: number, p: number, win: number): number[] | null {
  const s0 = i - win + 1; if (s0 - p + 1 < 0) return null;
  let s = 0, q = 0;
  for (let j = s0 - p + 1; j <= s0; j++) { s += b[j].c; q += b[j].c ** 2; }
  const out = new Array(win);
  for (let k = 0; k < win; k++) {
    const j = s0 + k;
    if (k > 0) { s += b[j].c - b[j - p].c; q += b[j].c ** 2 - b[j - p].c ** 2; }
    const m = s / p, v = Math.max(0, (q - p * m * m) / (p - 1));
    out[k] = m ? 4 * Math.sqrt(v) / m : NaN;
  }
  return out;
}

// Posição (0–1) do último valor entre os anteriores da mesma série: fração de valores ≤ ao atual.
export function pctRankLast(a: number[]): number | null {
  const cur = a[a.length - 1]; if (!ok(cur) || a.length < 2) return null;
  let le = 0, n = 0;
  for (let k = 0; k < a.length - 1; k++) { if (!ok(a[k])) continue; n++; if (a[k] <= cur) le++; }
  return n ? le / n : null;
}

// z-score do valor x face à amostra `hist` (sem o próprio x). σ = 0 → null.
export function zOf(x: number, hist: ArrayLike<number>): number | null {
  if (hist.length < 2) return null;
  const sd = std(hist); if (!(sd > 0)) return null;
  return (x - mean(hist)) / sd;
}

export function pearson(x: ArrayLike<number>, y: ArrayLike<number>): number | null {
  const n = x.length; if (n < 3 || y.length !== n) return null;
  const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0, syy = 0;
  for (let k = 0; k < n; k++) { const a = x[k] - mx, c = y[k] - my; sxy += a * c; sxx += a * a; syy += c * c; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

// Ranks médios (empates partilham a média das posições), 1..n.
export function ranks(a: ArrayLike<number>): number[] {
  const idx = Array.from({ length: a.length }, (_, k) => k).sort((p, q) => a[p] - a[q]);
  const r = new Array(a.length);
  for (let k = 0; k < idx.length;) {
    let e = k; while (e + 1 < idx.length && a[idx[e + 1]] === a[idx[k]]) e++;
    for (let m = k; m <= e; m++) r[idx[m]] = (k + e) / 2 + 1;
    k = e + 1;
  }
  return r;
}
export const spearman = (x: ArrayLike<number>, y: ArrayLike<number>) => pearson(ranks(x), ranks(y));
