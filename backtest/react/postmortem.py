"""backtest/react/postmortem.py — autópsia das entradas escolhidas pelo modelo v4 (3 min):
porque falharam, se o stop era curto, e o que muda com stop mais largo (mesma entrada, risco em R constante)."""
import os, sys, json
import numpy as np, pandas as pd
from numba import njit
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import react as R
from model import load, policy, summary

@njit(cache=True)
def mfe_mae(h, l, k0, side, ent, n):
    best = 0.0; worst = 0.0
    for k in range(k0, min(len(h), k0 + n)):
        up = side * ((h[k] if side == 1 else l[k]) - ent) / ent
        dn = side * ((l[k] if side == 1 else h[k]) - ent) / ent
        best = max(best, up); worst = min(worst, dn)
    return best, worst

def main(tf=3):
    X, F = load('real', tf); P = np.load(f'{R.MICRO}/v4/P_real_{tf}_full.npy')
    m = ~np.isnan(P[:, 0]); X = X[m].reset_index(drop=True); P = P[m]; F = F[m].reset_index(drop=True)
    T = policy(X, P, 0.0)
    d = R.load_1m('2023-01-01', '2026-06-01'); o, h, l, c = (d[k].to_numpy() for k in 'ohlc')
    rows = []
    for _, t in T.iterrows():
        x = X.iloc[int(t.row)]; si, ei = int(t.pol[1]), int(t.pol[2]); st = x.s1 if si == 1 else x.s2
        dist = abs(x.ent - st) / x.ent; k0 = int(x.j) + 1; sd = int(x.side)
        b, w = mfe_mae(h, l, k0, sd, x.ent, 1440)
        r = dict(r=t.r, dist=dist, mfe_R=b / dist, mae_R=w / dist, stopped=t.r < -0.5, side=sd, t=t.t)
        for mult in (1.0, 1.5, 2.0, 3.0):
            st2 = x.ent * (1 - sd * dist * mult)
            for mode in (1, 2, 4):
                pnl, Rr, _ = R.sim(o, h, l, c, k0, sd, x.ent, st2, mode, x.o1, x.o2, R.HOLD)
                r[f'x{mult}_e{mode}'] = pnl / Rr
            pnl, Rr, _ = R.sim(o, h, l, c, k0, sd, x.ent, st2, 1, 0.0, 0.0, R.HOLD, 0.0, 0.0, 0.0, 0.0)
            r[f'x{mult}_gross'] = pnl / Rr
        rows.append(r)
    A = pd.DataFrame(rows)
    out = {'n': len(A), 'stop_med_%': round(100 * A.dist.median(), 3), 'stopped_%': round(100 * A.stopped.mean(), 1),
           'stopped_then_mfe2R_%': round(100 * ((A.stopped) & (A.mfe_R >= 2)).sum() / A.stopped.sum(), 1),
           'mae_med_R_winners': round(A.loc[A.r > 0, 'mae_R'].median(), 2),
           'mfe_med_R': round(A.mfe_R.median(), 2)}
    out['sweep'] = {k: round(A[k].mean(), 4) for k in A.columns if k.startswith('x')}
    A.to_parquet(f'{R.MICRO}/v4/postmortem_{tf}.parquet')
    print(json.dumps(out, indent=1))

if __name__ == '__main__':
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 3)
