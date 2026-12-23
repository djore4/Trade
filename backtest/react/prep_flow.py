"""backtest/react/prep_flow.py — séries por minuto para o estudo v5 (quem está a comprar):
spot Binance (preço e fluxo agressor), Coinbase BTC-USD (prémio EUA), índice de prémio do perpétuo (basis) e funding."""
import glob, io, json, os, zipfile
import numpy as np, pandas as pd
ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), '.cache', 'btcmicro')

def zcsv(f, cols):
    z = zipfile.ZipFile(f); raw = z.read(z.namelist()[0])
    d = pd.read_csv(io.BytesIO(raw), header=0 if not raw[:1].isdigit() else None)
    return d.iloc[:, cols]

def kl(dirn, cols, names):
    d = pd.concat([zcsv(f, cols) for f in sorted(glob.glob(f'{ROOT}/{dirn}/*.zip'))]); d.columns = names
    t = d.t.astype('int64'); t = np.where(t > 1e14, t // 1000, t)          # spot 2025+ em microssegundos
    d['t'] = pd.to_datetime(t, unit='ms', utc=True)
    return d.drop_duplicates('t').set_index('t').sort_index()

if __name__ == '__main__':
    sp = kl('spot', [0, 4, 5, 9], ['t', 'sc', 'sv', 'stb']).astype(float)
    pr = kl('prem', [0, 4], ['t', 'prem']).astype(float)
    fu = pd.concat([zcsv(f, [0, 2]) for f in sorted(glob.glob(f'{ROOT}/fund/*.zip'))]); fu.columns = ['t', 'fr']
    fu['t'] = pd.to_datetime(fu.t.astype('int64'), unit='ms', utc=True).dt.floor('min') + pd.Timedelta(minutes=1)
    fu = fu.drop_duplicates('t').set_index('t').sort_index()
    rows = []
    for f in sorted(glob.glob(f'{ROOT}/cb/*.json')):
        rows += json.load(open(f))
    cb = pd.DataFrame(rows, columns=['t', 'cl', 'ch', 'co', 'cc', 'cv'])
    cb['t'] = pd.to_datetime(cb.t, unit='s', utc=True); cb = cb.drop_duplicates('t').set_index('t').sort_index()[['cc', 'cv']]
    idx = pd.date_range('2023-01-01', '2026-12-01', freq='1min', tz='UTC', inclusive='left')
    M = pd.DataFrame(index=idx)
    M = M.join(sp).join(pr).join(cb)
    M['fr'] = fu.fr.astype(float).reindex(idx, method='ffill')
    # conhecido no fim do minuto: o motor usa o índice j (fecho do minuto j) e entra em j+1
    M.to_parquet(f'{ROOT}/flow1m.parquet')
    print(M.shape, M.notna().mean().round(3).to_dict())
