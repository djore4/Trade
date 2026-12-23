"""backtest/react/prep.py — converte os ficheiros diários da Binance (metrics, bookDepth) do BTCUSDT em séries por minuto.

metrics (5 min): OI, rácios long/short; conta como conhecido 5 min depois do carimbo.
bookDepth (~30 s): notional acumulado a ±1/2/5%; conta como conhecido no minuto seguinte (último valor do minuto).
"""
import glob, io, os, zipfile
import numpy as np, pandas as pd
ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), '.cache', 'btcmicro')

def read_zip(f):
    z = zipfile.ZipFile(f); return pd.read_csv(io.BytesIO(z.read(z.namelist()[0])))

def metrics():
    d = pd.concat([read_zip(f) for f in sorted(glob.glob(f'{ROOT}/metrics/*.zip'))])
    d['t'] = pd.to_datetime(d.create_time, utc=True) + pd.Timedelta(minutes=5)
    d = d.drop_duplicates('t').set_index('t').sort_index()
    out = pd.DataFrame({'oi': d.sum_open_interest.astype(float), 'oi_usd': d.sum_open_interest_value.astype(float),
                        'ls_top': d.sum_toptrader_long_short_ratio.astype(float), 'ls_acc': d.count_long_short_ratio.astype(float),
                        'taker_ls': d.sum_taker_long_short_vol_ratio.astype(float)})
    return out

def book():
    parts = []
    for f in sorted(glob.glob(f'{ROOT}/bookDepth/*.zip')):
        try: d = read_zip(f)
        except Exception: continue
        d = d[d.percentage.isin([-5, -2, -1, 1, 2, 5])]
        p = d.pivot_table(index='timestamp', columns='percentage', values='notional', aggfunc='last')
        p.index = pd.to_datetime(p.index, utc=True)
        parts.append(p)
    b = pd.concat(parts).sort_index()
    b = b[~b.index.duplicated()]
    m = b.resample('1min').last()
    m.index = m.index + pd.Timedelta(minutes=1)          # conhecido no minuto seguinte
    m.columns = [f'b{int(c):+d}' for c in m.columns]
    return m

if __name__ == '__main__':
    mt = metrics(); mt.to_parquet(f'{ROOT}/metrics.parquet'); print('metrics', mt.shape, mt.index[0], mt.index[-1])
    bk = book(); bk.to_parquet(f'{ROOT}/book1m.parquet'); print('book', bk.shape, bk.index[0], bk.index[-1], bk.notna().mean().round(3).to_dict())
