"""backtest/react/season.py — teste independente da hora 22–23 UTC (docs/estudo-fluxo-spot-btc.md, secção 6)."""
import os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from levels.engine import load_1m

def window(d, h0, h1):
    o = d.o.resample('1h').first()
    a = o[o.index.hour == h0]; b = o[o.index.hour == h1]
    a.index = a.index.floor('D'); b.index = b.index.floor('D')
    j = pd.concat([a, b], axis=1, keys=['a', 'b']).dropna()
    return (j.b / j.a - 1) * 1e4

def stats(r):
    return dict(n=len(r), mean_bps=round(r.mean(), 2), t=round(r.mean() / (r.std() / np.sqrt(len(r))), 2),
                win=round((r > 0).mean(), 3), by_year={int(k): round(v, 1) for k, v in r.groupby(r.index.year).mean().items()})

if __name__ == '__main__':
    for lab, a, b in (('teste 2020-01..2022-11', '2020-01-01', '2022-12-01'), ('descoberta 2023-01..2026-05', '2023-01-01', '2026-06-01')):
        d = load_1m(a, b).set_index('t')
        print(lab)
        for h0, h1, nm in ((22, 23, 'principal 22-23'), (21, 23, 'secundário 21-23'), (20, 0, 'secundário 20-24')):
            r = window(d, h0, h1) if h1 > h0 else None
            if r is None:
                o = d.o.resample('1h').first(); s = o[o.index.hour == 20]; e = o[o.index.hour == 0]
                s.index = s.index.floor('D') + pd.Timedelta(days=1); e.index = e.index.floor('D')
                r = (pd.concat([s, e], axis=1, keys=['a', 'b']).dropna().pipe(lambda j: (j.b / j.a - 1) * 1e4))
            print('  ', nm, stats(r))
