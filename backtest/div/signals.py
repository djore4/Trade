"""Divergência bullish RSI(14) com volume em velas de 4h (pré-registo: docs/preregisto-divergencia-4h.md).
Gera todos os candidatos (sem filtros de variante) para todas as moedas: .cache/div/events.parquet"""
import os, sys, numpy as np, pandas as pd
from multiprocessing import Pool
from numba import njit
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'zones'))
import engine as Z

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, '.cache', 'div'); os.makedirs(OUT, exist_ok=True)
FROM, TO = pd.Timestamp('2022-01-01', tz='UTC'), pd.Timestamp('2026-05-31 23:59', tz='UTC')
K = 3; GAP_MIN, GAP_MAX = 5, 40; VOL_WIN = 30; LIQ_MIN = 20e6


def bars4h(d):
    s = d.set_index('t')
    g = s.resample('4h', origin='epoch', label='left', closed='left')
    b = pd.DataFrame({'o': g.o.first(), 'h': g.h.max(), 'l': g.l.min(), 'c': g.c.last(), 'v': g.v.sum(min_count=4), 'n': g.c.count()})
    b = b[b.n == 4].drop(columns='n')               # só velas de 4h completas
    return b.reset_index()


@njit(cache=True)
def rsi_wilder(c, p=14):
    n = len(c); out = np.full(n, np.nan)
    if n <= p: return out
    up = 0.0; dn = 0.0
    for k in range(1, p + 1):
        d = c[k] - c[k - 1]
        if d > 0: up += d
        else: dn -= d
    up /= p; dn /= p
    out[p] = 100.0 if dn == 0 else 100 - 100 / (1 + up / dn)
    for k in range(p + 1, n):
        d = c[k] - c[k - 1]
        up = (up * (p - 1) + max(d, 0.0)) / p; dn = (dn * (p - 1) + max(-d, 0.0)) / p
        out[k] = 100.0 if dn == 0 else 100 - 100 / (1 + up / dn)
    return out


@njit(cache=True)
def is_pivot(l, p, k):
    if p - k < 0 or p + k >= len(l): return False
    for q in range(p - k, p):
        if not (l[p] < l[q]): return False
    for q in range(p + 1, p + k + 1):
        if not (l[p] <= l[q]): return False
    return True


@njit(cache=True)
def detect(h, l, c, v, rsi, k, gmin, gmax, vwin):
    """Para cada vela j: P1 = fractal mais recente confirmado até j (p + k ≤ j) com j − p ∈ [gmin, gmax].
    Candidato se mínimo(j) < mínimo(P1), mínimo(j) é o mais baixo desde P1 e RSI(j) > RSI(P1)."""
    n = len(l); J = []; P = []; VR = []; SH = []
    for j in range(vwin + 2, n):
        if rsi[j] != rsi[j]: continue
        p = -1
        for q in range(j - max(gmin, k), j - gmax - 1, -1):
            if q < k: break
            if is_pivot(l, q, k): p = q; break
        if p < 0 or rsi[p] != rsi[p]: continue
        if not (l[j] < l[p]): continue
        ok = True; sh = h[p]
        for q in range(p + 1, j):
            if l[q] <= l[j]: ok = False; break
            if h[q] > sh: sh = h[q]
        if not ok or not (rsi[j] > rsi[p]): continue
        med = np.median(v[j - vwin - 1:j - 1])
        vr = max(v[j], v[j - 1]) / med if med > 0 else np.nan
        J.append(j); P.append(p); VR.append(vr); SH.append(sh)
    return np.array(J), np.array(P), np.array(VR), np.array(SH)


def run(sym):
    d = Z.load(sym)
    if d is None: return None
    d = d[(d.t >= FROM - pd.Timedelta(days=60)) & (d.t <= TO)]
    if len(d) < 24 * 90: return None
    day = d.set_index('t').qv.resample('1D').sum(min_count=1)
    liq = day.rolling(30, min_periods=20).median().shift(1)          # conhecida no dia anterior
    b = bars4h(d)
    if len(b) < 200: return None
    h, l, c, v = (b[x].to_numpy() for x in 'hlcv')
    rsi = rsi_wilder(c)
    tr = np.maximum(h[1:] - l[1:], np.maximum(abs(h[1:] - c[:-1]), abs(l[1:] - c[:-1])))
    atr = np.concatenate([[np.nan], pd.Series(tr).rolling(14).mean().to_numpy()])
    J, P, VR, SH = detect(h, l, c, v, rsi, K, GAP_MIN, GAP_MAX, VOL_WIN)
    if not len(J): return None
    J1 = np.minimum(J + 1, len(b) - 1)
    E = pd.DataFrame({
        'sym': sym, 'tj': b.t.to_numpy()[J], 'low': l[J], 'rsi_j': rsi[J], 'rsi_p': rsi[P], 'gap': J - P, 'vr': VR,
        'swing_hi': SH, 'atr': atr[J], 'c0': c[J], 'c1': c[J1], 'conf_ok': (J + 1 < len(b)) & (l[J1] >= l[J]),
        'next_ok': (J + 1 < len(b)) & (b.t.to_numpy()[J1] - b.t.to_numpy()[J] == np.timedelta64(4, 'h')),
    })
    E['t_sig0'] = E.tj + pd.Timedelta(hours=4); E['t_sig1'] = E.tj + pd.Timedelta(hours=8)
    E['liq'] = liq.reindex(E.tj.dt.floor('1D')).to_numpy()
    E = E[(E.tj >= FROM) & (E.liq >= LIQ_MIN)]
    return E


if __name__ == '__main__':
    syms = Z.symbols()
    with Pool(4) as pool: parts = [x for x in pool.map(run, syms) if x is not None]
    E = pd.concat(parts, ignore_index=True)
    E.to_parquet(os.path.join(OUT, 'events.parquet'))
    print(len(syms), 'moedas ·', len(E), 'candidatos ·', E.sym.nunique(), 'moedas com candidatos')
    m = (E.vr >= 2) & (E.rsi_p <= 35) & E.conf_ok
    print('principal (conf, RSI≤35, vol≥2×):', int(m.sum()))
    print(E[['vr', 'rsi_p', 'rsi_j', 'gap']].describe().round(2))
