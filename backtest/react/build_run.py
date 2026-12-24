"""Constrói eventos, decisões, variáveis e rótulos (3 e 5 min, níveis reais e falsos) e guarda em parquet."""
import os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import react as R
import pandas as pd
OUT = os.path.join(R.MICRO, 'v4'); os.makedirs(OUT, exist_ok=True)
t0 = time.time()
d = R.load_1m('2023-01-01', '2026-12-01'); print('1m', len(d), d.t.iloc[0], d.t.iloc[-1], f'{time.time()-t0:.0f}s')
S = R.minute_series(d); print('series', f'{time.time()-t0:.0f}s')
lv = R.htf_levels(d); print('levels', len(lv))
for name, L in (('real', lv), ('fake', R.shifted(lv))):
    for tf in (3, 5):
        X, F = R.build(d, L, S, tf)
        X.to_parquet(f'{OUT}/X_{name}_{tf}.parquet'); F.to_parquet(f'{OUT}/F_{name}_{tf}.parquet')
        print(name, tf, 'events', X.ev.nunique(), 'decisions', len(X), f'{time.time()-t0:.0f}s')
