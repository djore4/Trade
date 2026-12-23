"""backtest/react/flow_model.py — estudo v5: rótulos (long e short, 8 políticas), validação progressiva e política.

Stop k x ATR1h (k = 1, 2); saídas: alvo 2R, ½ a 1R + 3R, trailing 1R (24 h) e só tempo (4 h).
Entrada a mercado na abertura do minuto seguinte à decisão. Nunca toca no período trancado.
"""
import os, sys, json
import numpy as np, pandas as pd, lightgbm as lgb
from numba import njit
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import react as R
from model import block_ci, FOLDS, LOCK

POL = [(k, e) for k in (1.0, 2.0) for e in (1, 2, 4, 5)]
LAB = [f'{"L" if s > 0 else "S"}{int(k)}{e}' for s in (1, -1) for k, e in POL]
PAR = dict(objective='huber', alpha=1.0, learning_rate=0.03, num_leaves=15, min_data_in_leaf=300, feature_fraction=0.7,
           bagging_fraction=0.7, bagging_freq=1, lambda_l2=10.0, verbose=-1, num_threads=4)
NTREE = 250
PRICE_ONLY = ('ret', 'ema', 'pos', 'vol', 'hour', 'dow')


@njit(cache=True)
def labels(o, h, l, c, j, atr):
    m = len(j); Y = np.empty((m, 16)); D = np.empty((m, 16))
    for r in range(m):
        k0 = j[r] + 1; ent = o[k0]; col = 0
        for side in (1, -1):
            for kk in (1.0, 2.0):
                dd = max(kk * atr[r], 0.0015)
                st = ent * (1 - side * dd)
                for mode in (1, 2, 4, 5):
                    hold = 240 if mode == 5 else 1440
                    pnl, Rr, du = R.sim(o, h, l, c, k0, side, ent, st, mode, 0.0, 0.0, hold)
                    Y[r, col] = pnl / Rr; D[r, col] = du; col += 1
    return Y, D


def make():
    d = R.load_1m('2023-01-01', '2026-12-01'); o, h, l, c = (d[k].to_numpy() for k in 'ohlc')
    X = pd.read_parquet(f'{R.MICRO}/v5_X.parquet')
    Y, D = labels(o, h, l, c, X.j.to_numpy(np.int64), np.nan_to_num(X.atr.to_numpy(), nan=0.005))
    for i, n in enumerate(LAB):
        X[f'y{n}'] = Y[:, i]; X[f'd{n}'] = D[:, i]
    X.to_parquet(f'{R.MICRO}/v5_XY.parquet')
    return X


def oos(X, F, cols):
    P = np.full((len(X), 16), np.nan)
    for a, b in zip(FOLDS[:-1], FOLDS[1:]):
        tr = (X.t < a - pd.Timedelta(days=2)).to_numpy(); te = ((X.t >= a) & (X.t < b)).to_numpy()
        w = np.where((a - X.t[tr]).dt.days.to_numpy() < 365, 2.0, 1.0)
        for i, n in enumerate(LAB):
            yt = np.clip(X.loc[tr, f'y{n}'].to_numpy(), -1.5, 4.0)
            mdl = lgb.train(PAR, lgb.Dataset(F.loc[tr, cols], yt, weight=w), NTREE)
            P[te, i] = mdl.predict(F.loc[te, cols])
    return P


def policy(X, P, thr):
    ok = ~np.isnan(P[:, 0]); pm = np.where(ok[:, None], P, -9)
    best = pm.argmax(1); pmax = pm.max(1)
    rows = []; free = -1; jj = X.j.to_numpy()
    for r in np.where(pmax >= thr)[0]:
        if jj[r] < free:
            continue
        n = LAB[best[r]]
        rows.append((r, X.t.iat[r], 1 if n[0] == 'L' else -1, n, X[f'y{n}'].iat[r], pmax[r]))
        free = jj[r] + 1 + int(X[f'd{n}'].iat[r])
    return pd.DataFrame(rows, columns=['row', 't', 'side', 'pol', 'r', 'pred'])


def summ(T):
    if len(T) < 5:
        return dict(n=len(T))
    lo, hi = block_ci(T)
    qq = T.groupby(T.t.dt.tz_localize(None).dt.to_period('Q')).r.mean()
    return dict(n=len(T), mean=round(T.r.mean(), 4), ci_lo=round(lo, 4), ci_hi=round(hi, 4), win=round((T.r > 0).mean(), 3),
                q_pos=f'{(qq > 0).sum()}/{len(qq)}', long=int((T.side > 0).sum()), short=int((T.side < 0).sum()),
                per_month=round(len(T) / ((T.t.max() - T.t.min()).days / 30.4), 1),
                pols=T.pol.value_counts().head(6).to_dict(), by_q={str(k): round(v, 3) for k, v in qq.items()})


if __name__ == '__main__':
    p = f'{R.MICRO}/v5_XY.parquet'
    X = pd.read_parquet(p) if os.path.exists(p) else make()
    F = pd.read_parquet(f'{R.MICRO}/v5_F.parquet')
    m = (X.t < LOCK).to_numpy(); X = X[m].reset_index(drop=True); F = F[m].reset_index(drop=True)
    print('incondicional', {n: round(X[f'y{n}'].mean(), 3) for n in LAB})
    allc = list(F.columns); base = [c for c in allc if c.startswith(PRICE_ONLY)]
    res = {}
    for v, cols in (('full', allc), ('price', base)):
        P = oos(X, F, cols); np.save(f'{R.MICRO}/v5_P_{v}.npy', P)
        ok = ~np.isnan(P[:, 0]); pm = P[ok].max(1); yb = X.loc[ok, [f'y{n}' for n in LAB]].to_numpy()[np.arange(ok.sum()), P[ok].argmax(1)]
        res[v] = dict(deciles=pd.Series(yb).groupby(pd.qcut(pm, 10, labels=False)).mean().round(3).tolist())
        for thr in (0.0, 0.05, 0.1, 0.2, 0.3):
            res[v][f'thr{thr}'] = summ(policy(X[ok].reset_index(drop=True), P[ok], thr))
        print(v, json.dumps(res[v], default=str), flush=True)
    json.dump(res, open(f'{R.MICRO}/v5_results.json', 'w'), indent=1, default=str)
