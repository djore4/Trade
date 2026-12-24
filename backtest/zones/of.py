"""backtest/zones/of.py — v6.3: order flow real (velas de 1 min, volume agressor) dentro da vela do sweep.
Pré-registo em docs/estrategia-zonas-v6.md §5.3. Uso: python3 -I of.py"""
import os, sys, json, warnings; warnings.filterwarnings('ignore')
from multiprocessing import Pool
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import engine as Z, fair as F
M1 = os.path.join(Z.ROOT, '.cache', 'm1'); OUT = os.path.join(Z.ROOT, '.cache', 'zones', 'v6.3')
START, LOCK = pd.Timestamp('2022-01-01', tz='UTC'), pd.Timestamp('2026-06-01', tz='UTC')


def feats(C, d, m):
    """Medidas de order flow por gatilho (long; espelhado para shorts)."""
    mt = m.t.to_numpy(); ml, mh, mv, mtb = (m[k].to_numpy().astype('float64') for k in ('l', 'h', 'v', 'tb'))
    tt = d.t.astype('datetime64[ns, UTC]').astype('int64').to_numpy() // 10**6
    vol_h = pd.Series(d.v.to_numpy()).rolling(720, min_periods=300).median().shift(1).to_numpy()
    o, h, l, c = (d[k].to_numpy() for k in 'ohlc')
    out = np.full((len(C), 6), np.nan)
    for r, x in enumerate(C.itertuples()):
        t0 = tt[x.i]; a, b = np.searchsorted(mt, [t0, t0 + 3600_000])
        if b - a < 50 or not vol_h[x.i] > 0:
            continue
        lo_, hi_, v, tb = ml[a:b], mh[a:b], mv[a:b], mtb[a:b]
        delta = 2 * tb - v
        rng = h[x.i] - l[x.i]; pos = (c[x.i] - l[x.i]) / rng if rng > 0 else 0.5
        atrp = x.atr * x.edge
        if x.side == 1:
            bey = lo_ < x.edge; agg = (v - tb)[bey].sum() / vol_h[x.i]; desl = (x.edge - lo_.min()) / atrp
            k = int(np.argmin(lo_)); div = (delta.sum() < 0) and pos >= 0.5; ret = delta[k:].sum() / max(v.sum(), 1e-9)
        else:
            bey = hi_ > x.edge; agg = tb[bey].sum() / vol_h[x.i]; desl = (hi_.max() - x.edge) / atrp
            k = int(np.argmax(hi_)); div = (delta.sum() > 0) and pos <= 0.5; ret = -delta[k:].sum() / max(v.sum(), 1e-9)
        out[r] = (agg, desl, agg / max(desl, 0.05), float(div), ret, bey.sum())
    C = C.copy(); C[['agg', 'desl', 'absorcao', 'div', 'retoma', 'min_fora']] = out
    return C


def rnd_time(T, d, n_draw=20, seed=11):
    o, h, l, c = (d[k].to_numpy() for k in 'ohlc'); n = len(c)
    rng = np.random.default_rng(seed); fb = Z.FUND_8H * Z.BAR_H / 8; span = Z.nb(24 * 15); out = []
    for x in T.itertuples():
        sp = x.risk - Z.FEE_IN - Z.FEE_STOP; tp = abs(x.tgt - x.entry) / x.entry; rs = []
        for _ in range(n_draw):
            k = int(np.clip(x.i + 1 + rng.integers(-span, span + 1), 50, n - 50)); e = o[k]
            if e != e: continue
            p, R, *_ = Z.simulate(o, h, l, c, k, x.side, e, e * (1 - x.side * sp), e * (1 + x.side * tp), False, Z.nb(Z.HOLD), fb)
            rs.append(p / R)
        out.append(np.mean(rs) if rs else np.nan)
    return np.array(out)


def work(sym):
    try:
        p = os.path.join(M1, f'{sym}.parquet')
        if not os.path.exists(p): return None
        C, d = Z.candidates(sym)
        if C is None: return None
        C = C[(C.trig == 0) & (C.t >= START) & (C.t < LOCK) & (C.liq >= Z.LIQ_MIN)].reset_index(drop=True)
        if not len(C): return None
        C = feats(C, d, pd.read_parquet(p))
        E = Z.evaluate(C, d, 0.25, False)
        if not len(E): return None
        po = os.path.join(Z.ROOT, '.cache', 'zones', 'oi', f'{sym}.parquet')
        E['oi_chg'] = np.nan
        if os.path.exists(po):   # variação do OI durante a vela do sweep (diagnóstico; < 0 = posições fechadas/liquidadas)
            oi = pd.read_parquet(po).set_index('t').oi
            t0 = d.t.to_numpy()[E.i.to_numpy()]
            a = oi.reindex(pd.DatetimeIndex(t0), method='ffill', tolerance=pd.Timedelta('15min')).to_numpy()
            b = oi.reindex(pd.DatetimeIndex(t0) + pd.Timedelta('1h'), method='ffill', tolerance=pd.Timedelta('15min')).to_numpy()
            E['oi_chg'] = b / a - 1
        E['r_time'] = rnd_time(E, d)
        o = d.o.to_numpy(); k = np.minimum(E.i.to_numpy() + 25, len(o) - 1)
        E['f24'] = E.side * (o[k] - E.entry) / E.entry / E.atr
        return E
    except Exception as e:
        print('erro', sym, e, flush=True); return None


def row(g):
    dl = g.r - g.r_time
    return pd.Series({'n': len(g), 'r': g.r.mean(), 'r_hora_acaso': g.r_time.mean(), 'dif': dl.mean(), '±2ep': 2 * dl.std() / np.sqrt(max(len(g), 1)),
                      'f24_atr': g.f24.mean(), 'acerto': (g.r > 0).mean()})


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); p = os.path.join(OUT, 'events.parquet')
    if os.path.exists(p):
        E = pd.read_parquet(p)
    else:
        R = F.regimes()
        with Pool(4) as pool: res = pool.map(work, Z.symbols(), chunksize=1)
        E = pd.concat([r for r in res if r is not None]).sort_values('t').reset_index(drop=True)
        day = E.t.dt.floor('D'); E['alts_up'] = R.alts_up.reindex(day).to_numpy(); E['btc_up'] = R.btc_up.reindex(day).to_numpy()
        # quantil 2/3 da absorção só com os eventos dos 90 dias anteriores (todas as moedas)
        s = pd.Series(E.absorcao.to_numpy(), index=E.t.dt.tz_convert(None))
        E['abs_q'] = s.rolling('90D', closed='left').quantile(2 / 3).to_numpy()
        E.to_parquet(p)
    E = E[np.isfinite(E.absorcao)]
    print('sweeps com order flow e >= 3R:', len(E), 'moedas', E.sym.nunique())
    print('\n== diagnóstico: decis de absorção (todos os sweeps, com e sem viés) =='); E['dq'] = pd.qcut(E.absorcao.rank(method='first'), 10, labels=False)
    print(E.groupby('dq').apply(row).round(3).to_string())
    print('\n== decis de retoma =='); E['rq'] = pd.qcut(E.retoma.rank(method='first'), 10, labels=False)
    print(E.groupby('rq').apply(row).round(3).to_string())
    print('\n== div =='); print(E.groupby('div').apply(row).round(3).to_string())
    O = E[np.isfinite(E.oi_chg)].copy()
    if len(O) > 500:
        O['oq'] = pd.qcut(O.oi_chg.rank(method='first'), 5, labels=False)
        print('\n== OI durante o sweep, quintis (23 moedas; 0 = maior queda) =='); print(O.groupby('oq').apply(row).round(3).to_string())
        print(O.groupby('oq').oi_chg.median().round(4).to_dict())
    print('\n== viés =='); print(E.groupby(E.bias == E.side).apply(row).round(3).to_string())
    rule = (E.bias == E.side) & (E.absorcao >= E.abs_q) & (E['div'] == 1) & (E.retoma > 0)
    T = E[rule]
    print('\n== REGRA v6.3 (pré-registada) ==')
    print(row(T).round(3).to_dict())
    for by in (['side'], ['alts_up'], ['alts_up', 'side'], ['btc_up', 'side']):
        print(T.groupby(by).apply(row).round(3).to_string())
    Tp, curve = Z.portfolio(T); st = F_stats = __import__('run').stats(Tp, curve)
    print('\ncarteira (1%/trade, 2/dia, 3 posições):', json.dumps({k: v for k, v in st.items() if k != 'by_q'}))
    json.dump(dict(rule=row(T).round(4).to_dict(), portfolio={k: v for k, v in st.items()},
                   by_regime={str(k): v for k, v in T.groupby(['alts_up', 'side']).apply(row).round(4).to_dict('index').items()},
                   deciles_abs=E.groupby('dq').apply(row).round(4).to_dict('index')),
              open(os.path.join(OUT, 'result.json'), 'w'), indent=1, default=str)
