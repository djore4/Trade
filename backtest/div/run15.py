"""Adendo §8: gatilho de 15 min, stop de 4h ou de 15m, percurso em 1 min (e em 15 min para comparação)."""
import os, sys, numpy as np, pandas as pd
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sim import enter, trade
from run import det_variants, C, STOP_MAX, EXITS

COLS = ['sym', 'tj', 't_sig', 't_in', 'conf', 'sobrev', 'vol', 'percurso', 'stop', 'saida', 'e', 'sl', 'stop_pct',
        'R', 'G', 'code', 'mins', 'mfe', 'mae', 'net', 'rsi_p', 'rsi_j', 'vr', 'gap', 'ambig']


def bars15(d):
    s = d.assign(t=pd.to_datetime(d.t, unit='ms')).set_index('t')
    g = s.resample('15min', origin='epoch'); b = pd.DataFrame({'o': g.o.first(), 'h': g.h.max(), 'l': g.l.min(), 'c': g.c.last()}).dropna()
    return (b.index.values.astype('datetime64[ms]').astype(np.int64), *(b[k].to_numpy(np.float64) for k in 'ohlc'))


def run_sym(args):
    sym, X = args
    p = os.path.join(C, 'm1', f'{sym}.parquet')
    if not os.path.exists(p): return None
    d = pd.read_parquet(p)
    t = d.t.to_numpy(np.int64); o, h, l, c = (d[k].to_numpy(np.float64) for k in 'ohlc')
    t15, o15, h15, l15, c15 = bars15(d)
    rows = []
    for r in X.itertuples():
        ts = int(r.t_sig.value // 10**6)
        k0 = int(np.searchsorted(t, ts))
        if k0 >= len(t) or t[k0] - ts > 60000: continue
        s4 = r.low * (1 - 0.001)
        ke, e, fee = enter(t, o, h, l, c, k0, 1, s4, 0.0, 15)
        if ke < 0 or ke < 45: continue
        s15 = l[ke - 45:ke].min() * (1 - 0.001)
        for sn, stop in (('4h', s4), ('15m', s15)):
            if not (stop < e) or (e - stop) / e > STOP_MAX: continue
            for xn, xm in EXITS.items():
                R, G, code, mins, mfe, mae, net = trade(t, o, h, l, c, ke, e, fee, stop, xm, r.swing_hi)
                if code < 0: continue
                rows.append((sym, r.tj, r.t_sig, int(t[ke]), r.conf, r.sobrev, r.vol, '1m', sn, xn, e, stop, (e - stop) / e,
                             R, G, code, mins, mfe, mae, net, r.rsi_p, r.rsi_j, r.vr, r.gap, 0))
        # percurso em velas de 15 min (só stop 4h): mesmo gatilho, tudo resolvido em 15 min
        j0 = int(np.searchsorted(t15, ts))
        if j0 >= len(t15) or t15[j0] != ts: continue
        je, e2, fee2 = enter(t15, o15, h15, l15, c15, j0, 1, s4, 0.0, 1, 96)
        if je < 0 or (e2 - s4) / e2 > STOP_MAX: continue
        for xn, xm in EXITS.items():
            R, G, code, mins, mfe, mae, net = trade(t15, o15, h15, l15, c15, je, e2, fee2, s4, xm, r.swing_hi, 480)
            if code < 0: continue
            d_ = e2 - s4; tg = r.swing_hi if xm == 1 else e2 + (2 if xm == 2 else 3) * d_
            k = min(len(t15) - 1, je + int(mins // 15))
            amb = int(code == 0 and h15[k] >= tg)
            rows.append((sym, r.tj, r.t_sig, int(t15[je]), r.conf, r.sobrev, r.vol, '15m', '4h', xn, e2, s4, (e2 - s4) / e2,
                         R, G, code, mins, mfe, mae, net, r.rsi_p, r.rsi_j, r.vr, r.gap, amb))
    return pd.DataFrame(rows, columns=COLS)


if __name__ == '__main__':
    E = pd.read_parquet(os.path.join(C, 'div', 'events.parquet'))
    V = det_variants(E)
    with Pool(4) as pool: res = pool.map(run_sym, list(V.groupby('sym')))
    T = pd.concat([x for x in res if x is not None], ignore_index=True)
    T.to_parquet(os.path.join(C, 'div', 'trades15.parquet'))
    print(len(T), 'trades')
