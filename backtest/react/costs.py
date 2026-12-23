"""backtest/react/costs.py — decomposição bruto/custos e execução com ordem limite (maker) nas entradas escolhidas pelo modelo.

Limite: ao preço de fecho da vela de decisão, válido 5 min; só executa se o preço passar o limite em 0,01% (fila);
sem execução, não há trade (seleção adversa incluída). Alvos maker; stop e tempo taker.
"""
import os, sys
import numpy as np, pandas as pd
from numba import njit
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import react as R
from model import load, policy, summary, YS

@njit(cache=True)
def limit_fill(l, h, j, side, px, life, thru):
    for k in range(j + 1, min(len(l), j + 1 + life)):
        if (side == 1 and l[k] < px * (1 - thru)) or (side == -1 and h[k] > px * (1 + thru)):
            return k
    return -1

def run(tf, name='real', var='full', thr=0.0):
    X, F = load(name, tf)
    P = np.load(f'{R.MICRO}/v4/P_{name}_{tf}_{var}.npy')
    m = ~np.isnan(P[:, 0]); X = X[m].reset_index(drop=True); P = P[m]
    d = R.load_1m('2023-01-01', '2026-06-01'); o, h, l, c = (d[k].to_numpy() for k in 'ohlc')
    T = policy(X, P, thr)
    out = {}
    for lab, fees in (('base', None), ('bruto', (0.0, 0.0, 0.0, 0.0)), ('maker_alvos_so', (R.TAKER + R.SLIP_IN, 0.0002, R.TAKER + R.SLIP_STOP, R.TAKER + R.SLIP_TIME))):
        rr = []
        for _, t in T.iterrows():
            x = X.iloc[int(t.row)]; si, ei = int(t.pol[1]), int(t.pol[2]); st = x.s1 if si == 1 else x.s2
            args = (o, h, l, c, int(x.j) + 1, int(x.side), x.ent, st, ei, x.o1, x.o2, R.HOLD)
            pnl, Rr, _ = R.sim(*args) if fees is None else R.sim(*args, *fees)
            rr.append((pnl, Rr, pnl / Rr))
        rr = np.array(rr)
        out[lab] = dict(n=len(rr), R_med=round(np.mean(rr[:, 2]), 4), pnl_pct=round(100 * np.mean(rr[:, 0]), 4),
                        stop_pct_med=round(100 * np.median(rr[:, 1]), 3))
    # entrada com ordem limite
    rr = []; nf = 0
    for _, t in T.iterrows():
        x = X.iloc[int(t.row)]; si, ei = int(t.pol[1]), int(t.pol[2]); st = x.s1 if si == 1 else x.s2
        px = c[int(x.j)]
        k = limit_fill(l, h, int(x.j), int(x.side), px, 5, 0.0001)
        if k < 0 or x.side * (px - st) <= 0:
            nf += 1; continue
        pnl, Rr, _ = R.sim(o, h, l, c, k, int(x.side), px, st, ei, x.o1, x.o2, R.HOLD, R.MAKER, R.MAKER, R.TAKER + R.SLIP_STOP, R.TAKER + R.SLIP_TIME)
        rr.append((pnl, Rr, pnl / Rr, x.t))
    L = pd.DataFrame(rr, columns=['pnl', 'R', 'r', 't'])
    out['limite'] = dict(n=len(L), sem_exec=nf, R_med=round(L.r.mean(), 4), pnl_pct=round(100 * L.pnl.mean(), 4))
    out['limite'].update({k: v for k, v in summary(L.assign(side=1, pol='x')).items() if k in ('ci_lo', 'ci_hi', 'q_pos', 'by_q')})
    return out

if __name__ == '__main__':
    import json
    for tf in (3, 5):
        for var in ('full', 'base'):
            p = f'{R.MICRO}/v4/P_real_{tf}_{var}.npy'
            if os.path.exists(p):
                print(tf, var, json.dumps(run(tf, var=var), default=str), flush=True)
