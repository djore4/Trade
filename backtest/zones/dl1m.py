"""Descarrega velas de 1 min (futuros USDT-M, arquivo público da Binance) para as moedas e meses com gatilhos.
Guarda por moeda um parquet compacto: t, o, h, l, c, v, tb (volume comprador agressor)."""
import os, io, sys, zipfile, csv, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, pandas as pd
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, '.cache', 'm1'); os.makedirs(OUT, exist_ok=True)
URL = 'https://data.binance.vision/data/futures/um/monthly/klines/{s}/1m/{s}-1m-{m}.zip'
def get(sm):
    s, m = sm
    for k in range(4):
        try:
            raw = urllib.request.urlopen(URL.format(s=s, m=m), timeout=60).read()
            z = zipfile.ZipFile(io.BytesIO(raw)); b = z.read(z.namelist()[0])
            d = pd.read_csv(io.BytesIO(b), header=0 if not b[:1].isdigit() else None).iloc[:, [0, 1, 2, 3, 4, 5, 9]]
            d.columns = ['t', 'o', 'h', 'l', 'c', 'v', 'tb']
            t = d.t.astype('int64'); d['t'] = np.where(t > 1e14, t // 1000, t)
            return d.astype({'o': 'float32', 'h': 'float32', 'l': 'float32', 'c': 'float32', 'v': 'float32', 'tb': 'float32'})
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
            time.sleep(2 * (k + 1))
        except Exception:
            time.sleep(2 * (k + 1))
    return None
if __name__ == '__main__':
    M = pd.read_csv(sys.argv[1]); done = 0
    for s, g in M.groupby('sym'):
        p = os.path.join(OUT, f'{s}.parquet')
        if os.path.exists(p): continue
        with ThreadPoolExecutor(8) as ex: parts = [x for x in ex.map(get, [(s, m) for m in sorted(g.m)]) if x is not None]
        if parts: pd.concat(parts).drop_duplicates('t').sort_values('t').to_parquet(p)
        done += 1; print(done, s, len(parts), flush=True)
