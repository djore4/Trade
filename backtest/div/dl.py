"""Acrescenta meses de velas de 1 min (futuros USDT-M, arquivo público da Binance) aos parquets de .cache/m1.
Uso: python3 -I div/dl.py <csv com sym,m>"""
import os, sys
import pandas as pd
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'zones'))
from dl1m import get, OUT

if __name__ == '__main__':
    M = pd.read_csv(sys.argv[1]); done = 0
    for s, g in M.groupby('sym'):
        p = os.path.join(OUT, f'{s}.parquet')
        with ThreadPoolExecutor(8) as ex: parts = [x for x in ex.map(get, [(s, m) for m in sorted(g.m)]) if x is not None]
        if os.path.exists(p): parts.append(pd.read_parquet(p))
        if parts: pd.concat(parts).drop_duplicates('t').sort_values('t').reset_index(drop=True).to_parquet(p)
        done += 1; print(done, s, len(g), flush=True)
