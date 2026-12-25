"""Estatísticas do adendo §8 (entrada em 15 min). Escreve out/divergencia-4h-15m.json."""
import os, sys, json, numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from report import summ, boot_ci, C, ROOT
from sim import trade
KEYS = ['conf', 'sobrev', 'vol', 'percurso', 'stop', 'saida']


def fair(M, n_rnd=20):
    """Acaso justo: mesmo stop e alvo 3R em %, entrada a mercado numa hora ao acaso (±15 d) na mesma moeda."""
    out = []; rng = np.random.default_rng(11)
    for sym, g in M.groupby('sym'):
        d = pd.read_parquet(os.path.join(C, 'm1', f'{sym}.parquet'))
        t = d.t.to_numpy(np.int64); o, h, l, c = (d[k].to_numpy(np.float64) for k in 'ohlc')
        for i, r in g.iterrows():
            acc = []
            for _ in range(n_rnd):
                tr = int(r.t_in) + int(rng.integers(-15 * 1440, 15 * 1440)) * 60000
                kr = int(np.searchsorted(t, tr))
                if kr >= len(t) or abs(int(t[kr]) - tr) > 60000: continue
                er = o[kr]; x = trade(t, o, h, l, c, kr, er, 0.00075, er * (1 - r.stop_pct), 0, 0.0)[0]
                if x == x: acc.append(x)
            out.append((i, np.mean(acc) if acc else np.nan))
    return pd.Series(dict(out))


if __name__ == '__main__':
    T = pd.read_parquet(os.path.join(C, 'div', 'trades15.parquet'))
    G = pd.DataFrame([dict(zip(KEYS, k), **summ(g)) for k, g in T.groupby(KEYS)]).sort_values('R', ascending=False)
    o = {'grelha': G.to_dict('records')}
    sel = lambda pc, st, sx: T[(T.conf == 1) & (T.sobrev == 1) & (T.vol == 2.0) & (T.percurso == pc) & (T.stop == st) & (T.saida == sx)].copy()
    M = sel('1m', '15m', '3R'); o['principal'] = summ(M)
    M['rnd'] = fair(M); d = (M.R - M.rnd).dropna()
    lo, hi = boot_ci(d.to_numpy(), (M.loc[d.index].t_in // (7 * 86400000)).to_numpy())
    o['acaso_justo'] = dict(R_acaso=round(float(M.rnd.mean()), 4), dif=round(float(d.mean()), 4), lo=round(lo, 4), hi=round(hi, 4))
    st = M[M.code == 0]; o['mfe_stops'] = {f'>={x}R': round(float((st.mfe >= x).mean()), 3) for x in (0.5, 1, 2)}
    g = M.groupby(pd.cut(M.stop_pct, [0, .005, .01, .02, .041]), observed=True)
    o['por_stop'] = {str(k): summ(v) for k, v in g}
    o['por_ano'] = {str(y): summ(v) for y, v in M.groupby(pd.to_datetime(M.t_in, unit='ms').dt.year)}
    a, b = sel('1m', '4h', '3R'), sel('15m', '4h', '3R')
    o['percurso_1m_vs_15m'] = {'1m': summ(a), '15m': summ(b), 'ambiguas_15m': int(b.ambig.sum())}
    for lev in (10, 15):
        o[f'alav_{lev}x'] = dict(perda_stop_margem_med=round(float(-(M.stop_pct + 0.0015).median() * lev * 100), 1),
                                 R_medio_em_margem=round(float((M.net * lev).mean() * 100), 2),
                                 stops_alem_liquidacao=int((M.stop_pct > 1 / lev - 0.005).sum()))
    nov = G[G.percurso == '1m']; best = nov.iloc[0]; bm = np.ones(len(T), bool)
    for k in KEYS: bm &= (T[k] == best[k]).to_numpy()
    o['melhor_ic995'] = dict({k: str(best[k]) for k in KEYS}, **summ(T[bm], a=0.005))
    o['variantes_1m'] = int(len(nov)); o['R_pos'] = int((nov.R > 0).sum()); o['lo_pos'] = int((nov.lo > 0).sum())
    json.dump(o, open(os.path.join(ROOT, 'out', 'divergencia-4h-15m.json'), 'w'), indent=1, default=str)
    for k, v in o.items():
        if k != 'grelha': print(k, v)
    print(G.head(10).to_string())
