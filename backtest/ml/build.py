"""backtest/ml/build.py — tabela de decisões para o modelo (uma linha por moeda a cada 15 min).

Lê a cache do arquivo público da Binance (velas de 3 min com volume comprador agressor, métricas de OI e rácios
long/short a 5 min, funding) e dados macro (Fear & Greed, VIX). Todas as variáveis usam só informação disponível no
fecho da vela de 15 min. Os alvos são o movimento seguinte a 1 h, 4 h e 24 h, normalizado pela volatilidade.

    python3 -I backtest/ml/build.py            # descoberta: até 31/05/2026
    python3 -I backtest/ml/build.py --final    # inclui o período final (até 30/11/2026)
"""
import glob, io, json, os, sys, zipfile
import numpy as np
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, '.cache')
BN = os.path.join(CACHE, 'bn')
OUT = os.path.join(CACHE, 'ml')
FINAL = '--final' in sys.argv
START = pd.Timestamp('2022-09-01', tz='UTC')
END = pd.Timestamp('2026-11-30 23:59:59', tz='UTC') if FINAL else pd.Timestamp('2026-05-31 23:59:59', tz='UTC')
CORE = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'ZECUSDT', 'XRPUSDT', 'HYPEUSDT', 'NEARUSDT', 'DOGEUSDT', '1000PEPEUSDT', 'ENAUSDT',
        'ADAUSDT', 'SUIUSDT', 'AAVEUSDT', 'LINKUSDT', 'WLDUSDT', 'BNBUSDT', 'XMRUSDT', 'AVAXUSDT', 'APTUSDT', 'TRXUSDT']
HORIZONS = {'1h': 4, '4h': 16, '24h': 96}   # em velas de 15 min
BASE = 'https://data.binance.vision/data/futures/um'


def read_zip(path, **kw):
    with zipfile.ZipFile(path) as z:
        data = z.read(z.namelist()[0])
    head = data[:20].decode(errors='ignore')
    has_header = not head[:1].isdigit()
    return pd.read_csv(io.BytesIO(data), header=0 if has_header else None, **kw)


def fetch(url, path):
    """Descarrega para a cache se faltar (só arquivo público da Binance)."""
    if os.path.exists(path):
        return True
    import urllib.request
    try:
        with urllib.request.urlopen(url, timeout=60) as r:
            buf = r.read()
    except Exception:
        return False
    with open(path, 'wb') as f:
        f.write(buf)
    return True


def months():
    m = pd.period_range(START, END, freq='M')
    return [str(p) for p in m]


def load_3m(sym):
    parts = []
    for m in months():
        p = os.path.join(BN, f'monthly_klines_{sym}_3m_{sym}-3m-{m}.zip')
        if not fetch(f'{BASE}/monthly/klines/{sym}/3m/{sym}-3m-{m}.zip', p):
            continue
        d = read_zip(p)
        d = d.iloc[:, [0, 1, 2, 3, 4, 5, 9]]
        d.columns = ['t', 'o', 'h', 'l', 'c', 'v', 'tb']
        parts.append(d)
    if not parts:
        return None
    d = pd.concat(parts).drop_duplicates('t').sort_values('t')
    d['t'] = pd.to_datetime(d['t'].astype('int64'), unit='ms', utc=True)
    d = d[(d.t >= START) & (d.t <= END)].set_index('t').astype('float64')
    return d


def to_15m(d3):
    g = d3.resample('15min', label='left', closed='left')
    d = pd.DataFrame({'o': g.o.first(), 'h': g.h.max(), 'l': g.l.min(), 'c': g.c.last(), 'v': g.v.sum(), 'tb': g.tb.sum(), 'n': g.c.count()})
    return d[d.n == 5].drop(columns='n')


def load_metrics(sym):
    files = sorted(glob.glob(os.path.join(BN, f'daily_metrics_{sym}_{sym}-metrics-*.zip')))
    parts = []
    for p in files:
        day = p[-14:-4]
        if not (str(START.date()) <= day <= str(END.date())):
            continue
        try:
            parts.append(read_zip(p))
        except Exception:
            pass
    if not parts:
        return None
    m = pd.concat(parts)
    m['t'] = pd.to_datetime(m['create_time'], utc=True)
    m['t'] = m['t'].astype('datetime64[ns, UTC]')
    m = m.sort_values('t').drop_duplicates('t')
    keep = {'sum_open_interest_value': 'oi', 'sum_toptrader_long_short_ratio': 'top_ls', 'count_long_short_ratio': 'acc_ls', 'sum_taker_long_short_vol_ratio': 'taker_ls'}
    return m[['t'] + list(keep)].rename(columns=keep)


def load_funding(sym):
    parts = []
    for m in months():
        p = os.path.join(BN, f'monthly_fundingRate_{sym}_{sym}-fundingRate-{m}.zip')
        if not fetch(f'{BASE}/monthly/fundingRate/{sym}/{sym}-fundingRate-{m}.zip', p):
            continue
        parts.append(read_zip(p))
    if not parts:
        return None
    f = pd.concat(parts)
    f = f.iloc[:, [0, 2]]
    f.columns = ['t', 'fr']
    f['t'] = pd.to_datetime(f['t'].astype('int64'), unit='ms', utc=True).dt.round('min').astype('datetime64[ns, UTC]')
    return f.sort_values('t').drop_duplicates('t')


def rsi(x, p=14):
    d = x.diff()
    up, dn = d.clip(lower=0), (-d).clip(lower=0)
    au, ad = up.ewm(alpha=1 / p, adjust=False).mean(), dn.ewm(alpha=1 / p, adjust=False).mean()
    return 100 - 100 / (1 + au / ad.replace(0, np.nan))


def zs(x, w, minp=None):
    r = x.rolling(w, min_periods=minp or w // 4)
    return (x - r.mean()) / r.std()


def features(sym, d):
    """d: velas de 15 min (índice = início da vela). Decisão no fecho; entrada na abertura da vela seguinte."""
    f = pd.DataFrame(index=d.index)
    lc = np.log(d.c)
    r1 = lc.diff()
    vol = r1.rolling(96, min_periods=48).std()                 # volatilidade por vela de 15 min, últimas 24 h
    f['vol24'] = vol
    for k, name in [(1, '15m'), (4, '1h'), (16, '4h'), (96, '24h'), (288, '3d'), (672, '7d')]:
        f[f'r_{name}'] = (lc - lc.shift(k)) / (vol * np.sqrt(k))
    f['vol_4h_24h'] = r1.rolling(16).std() / vol
    f['vol_24h_7d'] = vol / r1.rolling(672, min_periods=300).std()
    f['vol_pct30d'] = vol.rolling(2880, min_periods=500).rank(pct=True)
    for w, name in [(96, '24h'), (672, '7d')]:
        hi, lo = d.h.rolling(w).max(), d.l.rolling(w).min()
        f[f'pos_{name}'] = (d.c - lo) / (hi - lo)
        f[f'dhi_{name}'] = (np.log(hi) - lc) / vol
        f[f'dlo_{name}'] = (lc - np.log(lo)) / vol
    f['rsi_15m'] = rsi(d.c)
    h1 = d.c.resample('1h', label='left', closed='left').last()
    f['rsi_1h'] = rsi(h1).shift(1).reindex(d.index, method='ffill')   # última hora fechada
    ma, sd = d.c.rolling(20).mean(), d.c.rolling(20).std()
    f['bb_z'] = (d.c - ma) / sd
    tp = (d.h + d.l + d.c) / 3
    vwap = (tp * d.v).rolling(96).sum() / d.v.rolling(96).sum()
    f['vwap_z'] = (d.c - vwap) / d.c.rolling(96).std()
    imb = (2 * d.tb - d.v) / d.v.replace(0, np.nan)
    f['imb_15m'] = imb
    for k, name in [(4, '1h'), (16, '4h')]:
        f[f'imb_{name}'] = (2 * d.tb.rolling(k).sum() - d.v.rolling(k).sum()) / d.v.rolling(k).sum()
    f['imb_z'] = zs(imb, 2880)
    lv = np.log(d.v.replace(0, np.nan))
    f['vol_z'] = zs(lv, 2880)
    f['vol_z_1h'] = zs(np.log(d.v.rolling(4).sum().replace(0, np.nan)), 2880)
    f['body'] = (d.c - d.o) / (d.h - d.l).replace(0, np.nan)
    f['upwick'] = (d.h - d[['o', 'c']].max(axis=1)) / (d.h - d.l).replace(0, np.nan)
    f['lowick'] = (d[['o', 'c']].min(axis=1) - d.l) / (d.h - d.l).replace(0, np.nan)
    # métricas (OI, rácios long/short): valor mais recente com hora ≤ fecho da vela
    m = load_metrics(sym)
    dec = pd.DataFrame({'td': (d.index + pd.Timedelta(minutes=15)).astype('datetime64[ns, UTC]')}, index=d.index)
    if m is not None and len(m):
        mm = pd.merge_asof(dec.sort_values('td'), m, left_on='td', right_on='t', direction='backward', tolerance=pd.Timedelta(minutes=30))
        mm.index = d.index
        oi = np.log(mm.oi.astype(float))
        for k, name in [(4, '1h'), (16, '4h'), (96, '24h')]:
            f[f'oi_{name}'] = oi - oi.shift(k)
        f['top_ls'] = np.log(mm.top_ls.astype(float))
        f['top_ls_z'] = zs(f['top_ls'], 2880)
        f['acc_ls'] = np.log(mm.acc_ls.astype(float))
        f['taker_ls'] = np.log(mm.taker_ls.astype(float))
    fu = load_funding(sym)
    if fu is not None and len(fu):
        fu['fr_z'] = (fu.fr - fu.fr.rolling(90, min_periods=30).mean()) / fu.fr.rolling(90, min_periods=30).std()
        ff = pd.merge_asof(dec.sort_values('td'), fu, left_on='td', right_on='t', direction='backward')
        ff.index = d.index
        f['funding'] = ff.fr.astype(float)
        f['funding_z'] = ff.fr_z.astype(float)
    td = dec.td
    f['hour_sin'] = np.sin(2 * np.pi * td.dt.hour / 24)
    f['hour_cos'] = np.cos(2 * np.pi * td.dt.hour / 24)
    f['dow'] = td.dt.dayofweek
    f['h_to_fund'] = (8 - (td.dt.hour % 8) - td.dt.minute / 60) % 8
    # alvos: entrada na abertura da vela seguinte, saída no fecho da vela t+H
    entry = d.o.shift(-1)
    for name, H in HORIZONS.items():
        ex = d.c.shift(-H)
        # só se as velas de 15 min forem contíguas até à saída
        ok = (d.index.to_series().shift(-H) - d.index.to_series()) == pd.Timedelta(minutes=15 * H)
        ret = (ex / entry - 1).where(ok)
        f[f'ret_{name}'] = ret
        f[f'y_{name}'] = np.log1p(ret) / (vol * np.sqrt(H))
    f['close'] = d.c
    f['symbol'] = sym
    return f


def macro():
    fng = json.load(open(os.path.join(CACHE, 'macro', 'FNG.json')))['data']
    g = pd.DataFrame({'t': pd.to_datetime([int(x['timestamp']) for x in fng], unit='s', utc=True), 'fng': [float(x['value']) for x in fng]}).sort_values('t')
    g['t'] = (g.t + pd.Timedelta(days=1)).astype('datetime64[ns, UTC]')                       # disponível no dia seguinte
    g['fng_7d'] = g.fng - g.fng.shift(7)
    v = pd.read_csv(os.path.join(CACHE, 'macro', 'VIX.csv'))
    v = pd.DataFrame({'t': (pd.to_datetime(v.DATE, format='%m/%d/%Y', utc=True) + pd.Timedelta(days=1)).astype('datetime64[ns, UTC]'), 'vix': v.CLOSE.astype(float)}).sort_values('t')
    v['vix_5d'] = np.log(v.vix) - np.log(v.vix.shift(5))
    return g, v


def main():
    os.makedirs(OUT, exist_ok=True)
    frames = {}
    for sym in CORE:
        d3 = load_3m(sym)
        if d3 is None or len(d3) < 10000:
            print(f'{sym}: sem dados', file=sys.stderr)
            continue
        frames[sym] = features(sym, to_15m(d3))
        print(f'{sym}: {len(frames[sym])} linhas', file=sys.stderr)
    # contexto comum: BTC e ranking entre moedas
    btc = frames['BTCUSDT'][['r_1h', 'r_4h', 'r_24h', 'vol_pct30d']].add_prefix('btc_')
    r24 = pd.DataFrame({s: f['r_24h'] for s, f in frames.items()})
    rank24 = r24.rank(axis=1, pct=True)
    r4 = pd.DataFrame({s: f['r_4h'] for s, f in frames.items()})
    rank4 = r4.rank(axis=1, pct=True)
    breadth = (r24 > 0).mean(axis=1)
    g, v = macro()
    allf = []
    for s, f in frames.items():
        f = f.join(btc, how='left')
        f['xs_rank_24h'] = rank24[s]
        f['xs_rank_4h'] = rank4[s]
        f['breadth_24h'] = breadth
        td = pd.DataFrame({'td': (f.index + pd.Timedelta(minutes=15)).astype('datetime64[ns, UTC]')}, index=f.index)
        a = pd.merge_asof(td.sort_values('td'), g, left_on='td', right_on='t', direction='backward')
        b = pd.merge_asof(td.sort_values('td'), v, left_on='td', right_on='t', direction='backward', tolerance=pd.Timedelta(days=5))
        f['fng'], f['fng_7d'] = a.fng.values, a.fng_7d.values
        f['vix'], f['vix_5d'] = b.vix.values, b.vix_5d.values
        allf.append(f.reset_index().rename(columns={'index': 't'}))
    out = pd.concat(allf, ignore_index=True)
    out = out[out.t >= pd.Timestamp('2022-12-01', tz='UTC')]
    num = out.select_dtypes('float64').columns
    out[num] = out[num].astype('float32')
    path = os.path.join(OUT, f'table{"-final" if FINAL else ""}.parquet')
    out.to_parquet(path)
    print(f'{len(out)} linhas, {out.shape[1]} colunas → {path}', file=sys.stderr)


if __name__ == '__main__':
    main()
