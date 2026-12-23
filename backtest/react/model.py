"""backtest/react/model.py — validação progressiva trimestral (LightGBM) e política de entrada do estudo v4.

Para cada variante (tf 3/5; níveis reais/falsos; conjunto de variáveis completo ou sem OI/fluxo/livro) prevê o R líquido
de cada uma das 8 políticas de saída; entra no 1.º ponto de decisão de cada evento cujo melhor R previsto >= THR;
uma posição de cada vez. Nunca toca no período trancado (>= 2026-06-01).
"""
import os, sys, json
import numpy as np, pandas as pd, lightgbm as lgb
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import react as R

OUT = os.path.join(R.MICRO, 'v4')
LOCK = pd.Timestamp('2026-06-01', tz='UTC')
FOLDS = [pd.Timestamp(s, tz='UTC') for s in ('2024-01-01', '2024-04-01', '2024-07-01', '2024-10-01', '2025-01-01', '2025-04-01',
                                             '2025-07-01', '2025-10-01', '2026-01-01', '2026-04-01', '2026-06-01')]
YS = [f'y{s}{e}' for s, e in R.POLICIES]
PAR = dict(objective='huber', alpha=1.0, learning_rate=0.03, num_leaves=31, min_data_in_leaf=400, feature_fraction=0.7,
           bagging_fraction=0.7, bagging_freq=1, lambda_l2=5.0, verbose=-1, num_threads=8)
NTREE = 300


def load(name, tf):
    X = pd.read_parquet(f'{OUT}/X_{name}_{tf}.parquet'); F = pd.read_parquet(f'{OUT}/F_{name}_{tf}.parquet')
    m = X.t < LOCK
    return X[m].reset_index(drop=True), F[m].reset_index(drop=True)


def oos_predict(X, F, cols):
    P = np.full((len(X), len(YS)), np.nan)
    for a, b in zip(FOLDS[:-1], FOLDS[1:]):
        tr = (X.t < a - pd.Timedelta(days=2)).to_numpy(); te = ((X.t >= a) & (X.t < b)).to_numpy()
        age = (a - X.t[tr]).dt.days.to_numpy()
        w = np.where(age < 365, 2.0, 1.0)
        for k, y in enumerate(YS):
            yt = np.clip(X.loc[tr, y].to_numpy(), -1.5, 4.0)
            mdl = lgb.train(PAR, lgb.Dataset(F.loc[tr, cols], yt, weight=w), NTREE)
            P[te, k] = mdl.predict(F.loc[te, cols])
    return P


def policy(X, P, thr):
    """1.º ponto de decisão de cada evento com max(P) >= thr; uma posição de cada vez."""
    best = np.nanargmax(np.where(np.isnan(P), -9, P), axis=1); pmax = np.nanmax(np.where(np.isnan(P), -9, P), axis=1)
    ok = (pmax >= thr) & ~np.isnan(P).all(axis=1)
    idx = np.where(ok)[0]
    rows = []; used = set(); free_at = -1
    jj = X.j.to_numpy(); ev = X.ev.to_numpy()
    for r in idx:
        if ev[r] in used or jj[r] < free_at:
            continue
        k = best[r]; y = YS[k]
        rows.append((r, X.t.iat[r], X.side.iat[r], y, X[y].iat[r], pmax[r]))
        used.add(ev[r]); free_at = jj[r] + 1 + int(X['dur' + y[1:]].iat[r])
    return pd.DataFrame(rows, columns=['row', 't', 'side', 'pol', 'r', 'pred'])


def block_ci(T, q=(0.0025, 0.9975), n=2000, seed=1):
    if len(T) < 5:
        return (np.nan, np.nan)
    wk = T.t.dt.to_period('W').astype(str).to_numpy()
    g = pd.Series(T.r.to_numpy()).groupby(wk)
    s, c = g.sum().to_numpy(), g.count().to_numpy()
    rng = np.random.default_rng(seed); B = len(s)
    ii = rng.integers(0, B, (n, B))
    m = s[ii].sum(1) / c[ii].sum(1)
    return tuple(np.quantile(m, q))


def summary(T):
    if len(T) == 0:
        return dict(n=0)
    lo, hi = block_ci(T)
    qq = T.groupby(T.t.dt.to_period('Q')).r.agg(['mean', 'count'])
    return dict(n=len(T), mean=round(T.r.mean(), 4), ci_lo=round(lo, 4), ci_hi=round(hi, 4),
                win=round((T.r > 0).mean(), 3), q_pos=f'{(qq["mean"] > 0).sum()}/{len(qq)}',
                long=int((T.side > 0).sum()), short=int((T.side < 0).sum()),
                pols=T.pol.value_counts().to_dict(), by_q={str(k): round(v, 3) for k, v in qq['mean'].items()})


if __name__ == '__main__':
    res = {}
    for tf in (3, 5):
        for name in ('real', 'fake'):
            X, F = load(name, tf)
            allc = list(F.columns)
            base = [c for c in allc if not c.startswith(R.FLOW_PREFIX)]
            for vname, cols in (('full', allc), ('base', base)):
                if name == 'fake' and vname == 'base':
                    continue
                P = oos_predict(X, F, cols)
                np.save(f'{OUT}/P_{name}_{tf}_{vname}.npy', P)
                m = ~np.isnan(P[:, 0])
                # qualidade de ordenação: R real por decil do melhor previsto
                pm = np.nanmax(P[m], 1); yb = X.loc[m, YS].to_numpy()[np.arange(m.sum()), np.nanargmax(P[m], 1)]
                dec = pd.Series(yb).groupby(pd.qcut(pm, 10, labels=False, duplicates='drop')).mean().round(3).to_list()
                key = f'tf{tf}_{name}_{vname}'
                res[key] = dict(deciles=dec)
                for thr in (0.0, 0.1, 0.2, 0.3):
                    res[key][f'thr{thr}'] = summary(policy(X[m].reset_index(drop=True), P[m], thr))
                print(key, json.dumps(res[key], default=str)[:900], flush=True)
    json.dump(res, open(f'{OUT}/results.json', 'w'), default=str, indent=1)
