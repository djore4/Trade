"""Corre a grelha pré-registada (192 variantes + stops de diagnóstico) e o acaso justo da principal.
Saída: .cache/div/trades.parquet (um trade por linha e variante) e .cache/div/fair.parquet."""
import os, sys, numpy as np, pandas as pd
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sim import enter, trade

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
C = os.path.join(ROOT, '.cache')
STOP_MAX = 0.04
ENTRIES = {'mercado': (0, 0), '5m': (1, 5), '3m': (1, 3), 'limite': (2, 0)}
STOPS = {'0.1%': None, '0.25atr': 0.25, 'diag0.5atr': 0.5, 'diag1atr': 1.0}
EXITS = {'3R': 0, 'estrutura': 1, 'parcial': 2}
MAIN = dict(conf=1, sobrev=1, vol=2.0, entrada='5m', stop='0.1%', saida='3R')
N_RND = 20


def det_variants(E):
    """Filtros de deteção + período sem nova entrada de 24 h por moeda."""
    out = []
    for conf in (1, 0):
        for sob in (1, 0):
            for vol in (2.0, 1.5):
                m = (E.vr >= vol) & (E.rsi_p <= 35 if sob else True) & ((E.conf_ok & E.next_ok) if conf else E.next_ok)
                X = E[m].copy(); X['t_sig'] = X.t_sig1 if conf else X.t_sig0; X['cref'] = X.c1 if conf else X.c0
                X = X.sort_values(['sym', 't_sig'])
                keep = []; last = {}
                for i, s, t in zip(X.index, X.sym, X.t_sig):
                    if s in last and t < last[s] + pd.Timedelta(hours=24): continue
                    keep.append(i); last[s] = t
                X = X.loc[keep]; X['conf'] = conf; X['sobrev'] = sob; X['vol'] = vol
                out.append(X)
    return pd.concat(out, ignore_index=True)


def run_sym(args):
    sym, X = args
    p = os.path.join(C, 'm1', f'{sym}.parquet')
    if not os.path.exists(p): return None, None
    d = pd.read_parquet(p)
    t = d.t.to_numpy(np.int64); o, h, l, c = (d[k].to_numpy(np.float64) for k in 'ohlc')
    rows = []; fair = []
    rng = np.random.default_rng(abs(hash(sym)) % 2**32)
    for r in X.itertuples():
        ts = int(r.t_sig.value // 10**6)
        k0 = int(np.searchsorted(t, ts))
        if k0 >= len(t) or t[k0] - ts > 60000: continue                  # sem dados de 1 min no sinal
        for sn, w in STOPS.items():
            if sn.startswith('diag') and not (r.conf == 1 and r.sobrev == 1 and r.vol == 2.0): continue
            stop = r.low * (1 - 0.001) if w is None else r.low - w * r.atr
            if not (stop > 0) or stop != stop: continue
            lim = r.low + 0.382 * (r.cref - r.low)
            for en, (mode, tf) in ENTRIES.items():
                if sn.startswith('diag') and en != '5m': continue
                ke, e, fee = enter(t, o, h, l, c, k0, mode, stop, lim, tf)
                if ke < 0: continue
                if (e - stop) / e > STOP_MAX: continue
                for xn, xm in EXITS.items():
                    if sn.startswith('diag') and xn != '3R': continue
                    R, G, code, mins, mfe, mae, net = trade(t, o, h, l, c, ke, e, fee, stop, xm, r.swing_hi)
                    if code < 0: continue
                    rows.append((sym, r.tj, r.t_sig, int(t[ke]), r.conf, r.sobrev, r.vol, en, sn, xn, e, stop, (e - stop) / e,
                                 R, G, code, mins, mfe, mae, net, r.rsi_p, r.rsi_j, r.vr, r.gap))
                    # acaso justo: só na principal; mesmo stop e alvo em %, entrada a mercado numa hora ao acaso (±15 d)
                    if (r.conf, r.sobrev, r.vol, en, sn, xn) == (1, 1, 2.0, '5m', '0.1%', '3R'):
                        sp = (e - stop) / e; acc = []
                        for _ in range(N_RND):
                            tr = int(t[ke]) + int(rng.integers(-15 * 1440, 15 * 1440)) * 60000
                            kr = int(np.searchsorted(t, tr))
                            if kr >= len(t) or abs(int(t[kr]) - tr) > 60000: continue
                            er = o[kr]; Rr = trade(t, o, h, l, c, kr, er, 0.00075, er * (1 - sp), 0, 0.0)[0]
                            if Rr == Rr: acc.append(Rr)
                        fair.append((sym, r.t_sig, np.mean(acc) if acc else np.nan, len(acc)))
    cols = ['sym', 'tj', 't_sig', 't_in', 'conf', 'sobrev', 'vol', 'entrada', 'stop', 'saida', 'e', 'sl', 'stop_pct',
            'R', 'G', 'code', 'mins', 'mfe', 'mae', 'net', 'rsi_p', 'rsi_j', 'vr', 'gap']
    return pd.DataFrame(rows, columns=cols), pd.DataFrame(fair, columns=['sym', 't_sig', 'r_rnd', 'n_rnd'])


if __name__ == '__main__':
    E = pd.read_parquet(os.path.join(C, 'div', 'events.parquet'))
    V = det_variants(E)
    print('sinais por variante de deteção:', V.groupby(['conf', 'sobrev', 'vol']).size().to_dict(), flush=True)
    with Pool(4) as pool: res = pool.map(run_sym, list(V.groupby('sym')))
    T = pd.concat([a for a, b in res if a is not None], ignore_index=True)
    F = pd.concat([b for a, b in res if b is not None], ignore_index=True)
    T.to_parquet(os.path.join(C, 'div', 'trades.parquet')); F.to_parquet(os.path.join(C, 'div', 'fair.parquet'))
    print(len(T), 'trades em', T.groupby(['conf', 'sobrev', 'vol', 'entrada', 'stop', 'saida']).ngroups, 'variantes')
