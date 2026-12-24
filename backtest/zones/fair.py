"""backtest/zones/fair.py — teste fidedigno de uma variante:
1) cada trade contra o mesmo lado, stop e alvo (em %) numa hora ao acaso da mesma moeda (±15 dias) → tira a deriva do mercado;
2) resultado por regime de mercado, conhecido no dia anterior → a estratégia tem de valer nos dois sentidos do mercado.
Uso: python3 -I fair.py <tag> "<filtro pandas>"   ex.: fair.py v6.2 "buf==0.5 and be and bias==side and trig==0"
"""
import os, sys, glob, warnings; warnings.filterwarnings('ignore')
from multiprocessing import Pool
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import engine as Z

CFG = {'v6.0': (1, 7, 0), 'v6.1': (4, 6, 0), 'v6.2': (4, 6, 1)}


def regimes():
    """Regime diário (shift de 1 dia): BTC acima/abaixo da média de 200 dias; amplitude das altcoins (% acima da EMA 50)."""
    p = os.path.join(Z.ROOT, '.cache', 'zones', 'regime.parquet')
    if os.path.exists(p):
        return pd.read_parquet(p)
    cl = {}
    for s in Z.symbols():
        d = Z.load(s)
        if d is None: continue
        dd = d.set_index('t')
        c = dd.c.resample('1D').last(); q = dd.qv.resample('1D').sum()
        liq = q.rolling(30, min_periods=20).median()
        cl[s] = c.where(liq >= Z.LIQ_MIN)
    C = pd.DataFrame(cl)
    btc = C['BTCUSDT'] if 'BTCUSDT' in C else None
    above = (C > C.ewm(span=50, adjust=False, ignore_na=True).mean()).where(C.notna())
    breadth = above.drop(columns=['BTCUSDT'], errors='ignore').mean(axis=1)
    R = pd.DataFrame({'btc_up': (btc > btc.rolling(200, min_periods=150).mean()), 'alts_up': breadth > 0.5,
                      'breadth': breadth}).shift(1)
    R.index = R.index.tz_convert('UTC') if R.index.tz else R.index.tz_localize('UTC')
    R.to_parquet(p); return R


def _rnd(args):
    sym, T, bh, bits, conf, n_draw = args
    Z.BAR_H, Z.ZONE_BITS, Z.CONFIRM = bh, bits, conf
    d = Z.to_bars(Z.load(sym), bh); o, h, l, c = (d[k].to_numpy() for k in 'ohlc'); n = len(c)
    rng = np.random.default_rng(abs(hash(sym)) % 2**32); fb = Z.FUND_8H * bh / 8; out = []
    span = Z.nb(24 * 15)
    for x in T.itertuples():
        sp = x.risk - Z.FEE_IN - Z.FEE_STOP; tp = sp * 0 + abs(x.tgt - x.entry) / x.entry; rs = []
        for _ in range(n_draw):
            k = int(np.clip(x.i + 1 + rng.integers(-span, span + 1), 50, n - 50)); e = o[k]
            if e != e: continue
            p, R, *_ = Z.simulate(o, h, l, c, k, x.side, e, e * (1 - x.side * sp), e * (1 + x.side * tp), bool(x.be), Z.nb(Z.HOLD), fb)
            rs.append(p / R)
        out.append(np.mean(rs) if rs else np.nan)
    return T.index.to_numpy(), np.array(out)


def fair(T, bh, bits, conf, n_draw=20):
    jobs = [(s, g, bh, bits, conf, n_draw) for s, g in T.groupby('sym')]
    with Pool(4) as p: res = p.map(_rnd, jobs)
    T = T.copy(); T['r_time'] = np.nan
    for idx, v in res: T.loc[idx, 'r_time'] = v
    R = regimes(); day = T.t.dt.floor('D')
    T['btc_up'] = R.btc_up.reindex(day).to_numpy(); T['alts_up'] = R.alts_up.reindex(day).to_numpy()
    return T


def report(T, title=''):
    def row(g):
        dl = g.r - g.r_time
        return pd.Series({'n': len(g), 'estrategia': g.r.mean(), 'hora_acaso': g.r_time.mean(), 'diferenca': dl.mean(), '±2ep': 2 * dl.std() / np.sqrt(max(len(g), 1))})
    print(f'\n=== {title} ===')
    print(row(T).round(3).to_dict())
    for by in (['side'], ['alts_up'], ['alts_up', 'side'], ['btc_up', 'side']):
        print(T.groupby(by).apply(row).round(3).to_string())


if __name__ == '__main__':
    tag, q = sys.argv[1], sys.argv[2]
    bh, bits, conf = CFG[tag]
    A = pd.read_parquet(os.path.join(Z.ROOT, '.cache', 'zones', tag, 'all.parquet')).query(q)
    T = fair(A, bh, bits, conf)
    T.to_parquet(os.path.join(Z.ROOT, '.cache', 'zones', tag, 'fair.parquet'))
    report(T, f'{tag} · {q}')
