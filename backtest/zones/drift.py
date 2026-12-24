"""Teste da deriva: cada trade v6.2 contra o mesmo lado, stop e alvo (em %) numa hora ao acaso da mesma moeda, ±15 dias."""
import os, sys, warnings; warnings.filterwarnings('ignore')
from multiprocessing import Pool
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import engine as Z
Z.BAR_H, Z.ZONE_BITS, Z.CONFIRM = 4, Z.TF_D | Z.TF_W, 1
A = pd.read_parquet(os.path.join(Z.ROOT, '.cache', 'zones', 'v6.2', 'all.parquet'))
A = A[(A.buf == 0.5) & A.be & (A.bias == A.side)]
def work(sym):
    T = A[A.sym == sym]
    if not len(T): return None
    d = Z.to_bars(Z.load(sym), 4); o, h, l, c = (d[k].to_numpy() for k in 'ohlc'); n = len(c)
    rng = np.random.default_rng(abs(hash(sym)) % 2**32); res = []
    fb = Z.FUND_8H * 4 / 8
    for x in T.itertuples():
        k0 = x.i + 1; sp = abs(x.entry - (x.entry * 0 + x.ext * (1 - x.side * 0.5 * x.atr))) / x.entry
        tp = abs(x.tgt - x.entry) / x.entry; rs = []
        for _ in range(20):
            k = int(np.clip(k0 + rng.integers(-90, 91), 50, n - 50))
            e = o[k]
            if e != e: continue
            p, R, *_ = Z.simulate(o, h, l, c, k, x.side, e, e * (1 - x.side * sp), e * (1 + x.side * tp), True, Z.nb(Z.HOLD), fb)
            rs.append(p / R)
        res.append((x.side, x.r, np.mean(rs) if rs else np.nan))
    return pd.DataFrame(res, columns=['side', 'r', 'r_time'])
if __name__ == '__main__':
    with Pool(4) as p: R = pd.concat([r for r in p.map(work, sorted(A.sym.unique())) if r is not None])
    print('todos', len(R), R[['r', 'r_time']].mean().round(3).to_dict())
    print(R.groupby('side')[['r', 'r_time']].agg(['mean', 'count']).round(3))
    dlt = R.r - R.r_time; print('diferença estratégia − hora ao acaso:', round(dlt.mean(), 3), '± (2 ep)', round(2 * dlt.std() / np.sqrt(len(dlt)), 3))
