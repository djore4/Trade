"""OI das moedas com metrics diários em cache (23): série de 5 min por moeda em .cache/zones/oi/<sym>.parquet (conhecido 5 min depois)."""
import os, io, glob, zipfile, sys
from multiprocessing import Pool
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import engine as Z
OUT = os.path.join(Z.ROOT, '.cache', 'zones', 'oi'); os.makedirs(OUT, exist_ok=True)
def one(sym):
    fs = sorted(glob.glob(os.path.join(Z.BN, f'daily_metrics_{sym}_{sym}-metrics-*.zip'))); parts = []
    for f in fs:
        try:
            z = zipfile.ZipFile(f); d = pd.read_csv(io.BytesIO(z.read(z.namelist()[0])), usecols=['create_time', 'sum_open_interest_value'])
            parts.append(d)
        except Exception: pass
    if not parts: return sym, 0
    d = pd.concat(parts); d['t'] = pd.to_datetime(d.create_time, utc=True) + pd.Timedelta(minutes=5)
    d = d.drop_duplicates('t').sort_values('t')[['t', 'sum_open_interest_value']].rename(columns={'sum_open_interest_value': 'oi'})
    d.to_parquet(os.path.join(OUT, f'{sym}.parquet')); return sym, len(d)
if __name__ == '__main__':
    syms = sorted({os.path.basename(f).split('_')[2] for f in glob.glob(os.path.join(Z.BN, 'daily_metrics_*.zip'))})
    with Pool(4) as p: print(p.map(one, syms))
