"""Retorno seguinte ao gatilho, com sinal do trade, em múltiplos do ATR(1 h), a 1, 4, 24 e 72 h. Sem stops nem alvos."""
import os, sys, warnings; warnings.filterwarnings('ignore')
from multiprocessing import Pool
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import engine as Z
H = (1, 4, 24, 72)
LOCK = pd.Timestamp('2026-06-01', tz='UTC'); START = pd.Timestamp('2022-01-01', tz='UTC')
def work(sym):
    C, d = Z.candidates(sym)
    if C is None: return None
    C = C[(C.t >= START) & (C.t < LOCK) & (C.liq >= Z.LIQ_MIN)].reset_index(drop=True)
    o, c = d.o.to_numpy(), d.c.to_numpy(); n = len(c)
    for h in H:
        k = np.minimum(C.i.to_numpy() + 1 + h, n - 1)
        C[f'f{h}'] = C.side * (o[k] - C.entry) / C.entry / C.atr
    # também: retorno sem sinal (para ver o acaso) e o volume relativo da vela do gatilho
    v = d.qv.to_numpy(); vm = pd.Series(v).rolling(168, min_periods=48).median().shift(1).to_numpy()
    C['vrel'] = v[C.i] / vm[C.i]
    rng = (d.h - d.l).to_numpy() / c
    C['rng_atr'] = rng[C.i] / C.atr
    return C
if __name__ == '__main__':
    with Pool(4) as p: R = p.map(work, Z.symbols(), chunksize=2)
    A = pd.concat([r for r in R if r is not None]); A.to_parquet(os.path.join(Z.ROOT, '.cache', 'zones', 'fwd.parquet'))
    f = [f'f{h}' for h in H]
    def show(by):
        g = A.groupby(by)[f].agg(['mean']); g.columns = f; g['n'] = A.groupby(by).size()
        se = A.groupby(by)['f24'].std() / np.sqrt(g.n); g['t24'] = g.f24 / se
        print(g.round(3).to_string())
    print('todos', len(A)); print(A[f].mean().round(3).to_dict())
    A['trig_'] = A.trig.map({0: 'sweep', 1: 'reteste'}); A['tf'] = np.select([A.ztf & 4 > 0, A.ztf & 2 > 0], ['W', 'D'], '4H')
    A['vies'] = np.where(A.bias == A.side, 'favor', 'contra')
    A['vq'] = pd.qcut(A.vrel, 5, labels=False); A['rq'] = pd.qcut(A.rng_atr, 5, labels=False)
    for by in (['trig_', 'side'], ['trig_', 'tf'], ['trig_', 'vies'], ['trig_', 'absorb'], ['trig_', 'vq'], ['trig_', 'rq']):
        print('\n--', by); show(by)
