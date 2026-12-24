"""backtest/zones/run.py — gera candidatos em todas as moedas, simula as variantes e aplica a carteira.
Uso: python3 -I run.py <tag>   (guarda em .cache/zones/<tag>/)"""
import os, sys, json, time
from multiprocessing import Pool
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import engine as Z

LOCK = pd.Timestamp('2026-06-01', tz='UTC'); START = pd.Timestamp('2022-01-01', tz='UTC')
BUFS = (0.0, 0.25, 0.5); BES = (False, True)
OUT = os.path.join(Z.ROOT, '.cache', 'zones')


def work(sym):
    try:
        C, d = Z.candidates(sym)
        if C is None or len(C) == 0:
            return None
        C = C[(C.t >= START) & (C.t < LOCK) & (C.liq >= Z.LIQ_MIN)].reset_index(drop=True)
        if len(C) == 0:
            return None
        parts = []
        for b in BUFS:
            for be in BES:
                E = Z.evaluate(C, d, b, be, rnd_seed=hash((sym, b, be)) % 2**32)
                E['buf'] = b; E['be'] = be
                parts.append(E)
        return pd.concat(parts)
    except Exception as e:
        print('erro', sym, e, flush=True); return None


def block_ci(T, q=(0.005, 0.995), n=2000, seed=1):
    wk = T.t.dt.tz_convert(None).dt.to_period('W').astype(str).to_numpy()
    g = pd.Series(T.r.to_numpy()).groupby(wk); s, c = g.sum().to_numpy(), g.count().to_numpy()
    rng = np.random.default_rng(seed); ii = rng.integers(0, len(s), (n, len(s)))
    m = s[ii].sum(1) / c[ii].sum(1); return [float(x) for x in np.quantile(m, q)]


def stats(T, curve):
    if len(T) < 10:
        return dict(n=len(T))
    qq = T.groupby(T.t.dt.tz_convert(None).dt.to_period('Q')).r.mean()
    eq = np.array([e for _, e in curve]) if curve else np.array([1.0])
    dd = float((eq / np.maximum.accumulate(eq) - 1).min())
    lo, hi = block_ci(T)
    return dict(n=int(len(T)), net=round(float(T.r.mean()), 4), gross=round(float(T.gross.mean()), 4),
                rnd=round(float(T.r_rnd.mean()), 4), ci=[round(lo, 4), round(hi, 4)], win=round(float((T.r > 0).mean()), 3),
                q_pos=f'{int((qq > 0).sum())}/{len(qq)}', per_month=round(len(T) / ((T.t.max() - T.t.min()).days / 30.44), 1),
                equity=round(float(eq[-1]), 3), max_dd=round(dd, 3), long=int((T.side > 0).sum()), short=int((T.side < 0).sum()),
                by_q={str(k): round(float(v), 3) for k, v in qq.items()})


def variants(A):
    for bias in (True, False):
        for trig in ('A', 'B', 'AB'):
            for ab in (False, True):
                for b in BUFS:
                    for be in BES:
                        m = (A.buf == b) & (A.be == be)
                        if bias:
                            m &= A.bias == A.side
                        if trig != 'AB':
                            m &= A.trig == (0 if trig == 'A' else 1)
                        if ab:
                            m &= A.absorb
                        vid = f"{'vies' if bias else 'livre'}-{trig}-{'abs' if ab else 'sem'}-f{b}-{'be' if be else 'alvo'}"
                        yield vid, A[m]


if __name__ == '__main__':
    tag = sys.argv[1] if len(sys.argv) > 1 else 'v6.0'
    CFG = {'v6.0': (1, 7, 0), 'v6.1': (4, Z.TF_D | Z.TF_W, 0), 'v6.2': (4, Z.TF_D | Z.TF_W, 1)}
    Z.BAR_H, Z.ZONE_BITS, Z.CONFIRM = CFG.get(tag, (1, 7, 0))
    od = os.path.join(OUT, tag); os.makedirs(od, exist_ok=True)
    t0 = time.time()
    p = os.path.join(od, 'all.parquet')
    if os.path.exists(p):
        A = pd.read_parquet(p)
    else:
        syms = Z.symbols()
        with Pool(4) as pool:
            res = pool.map(work, syms, chunksize=2)
        A = pd.concat([r for r in res if r is not None]).reset_index(drop=True)
        A.to_parquet(p)
    print('candidatos simulados', len(A), 'moedas', A.sym.nunique(), f'{time.time()-t0:.0f}s', flush=True)
    R = {}
    for vid, V in variants(A):
        T, curve = Z.portfolio(V)
        R[vid] = stats(T, curve)
        if vid == 'vies-AB-sem-f0.25-alvo':
            T.to_parquet(os.path.join(od, 'main_trades.parquet'))
            pd.DataFrame(curve, columns=['t', 'eq']).to_parquet(os.path.join(od, 'main_curve.parquet'))
    json.dump(R, open(os.path.join(od, 'variants.json'), 'w'), indent=1)
    S = pd.DataFrame({k: {x: v.get(x) for x in ('n', 'net', 'gross', 'rnd', 'ci', 'win', 'q_pos', 'per_month', 'equity', 'max_dd')} for k, v in R.items()}).T
    print(S.sort_values('net', ascending=False).to_string())
    print('principal', json.dumps(R['vies-AB-sem-f0.25-alvo']))
