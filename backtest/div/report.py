"""Estatísticas da divergência 4h (pré-registo docs/preregisto-divergencia-4h.md). Escreve out/divergencia-4h.json."""
import os, json, numpy as np, pandas as pd
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
C = os.path.join(ROOT, '.cache')
KEYS = ['conf', 'sobrev', 'vol', 'entrada', 'stop', 'saida']
MAIN = (1, 1, 2.0, '5m', '0.1%', '3R')
rng = np.random.default_rng(7)


def boot_ci(x, wk, B=2000, a=0.05):
    """IC por bootstrap de blocos semanais da média."""
    df = pd.DataFrame({'x': x, 'w': wk}); g = df.groupby('w').x.agg(['sum', 'count'])
    s, c = g['sum'].to_numpy(), g['count'].to_numpy(); n = len(s)
    if n < 5: return np.nan, np.nan
    idx = rng.integers(0, n, (B, n)); m = s[idx].sum(1) / c[idx].sum(1)
    return float(np.quantile(m, a / 2)), float(np.quantile(m, 1 - a / 2))


def summ(T, a=0.05):
    if not len(T): return dict(n=0)
    wk = T.t_in // (7 * 86400000)
    lo, hi = boot_ci(T.R.to_numpy(), wk.to_numpy(), a=a)
    q = pd.to_datetime(T.t_in, unit='ms').dt.to_period('Q')
    qm = T.groupby(q).R.mean()
    return dict(n=int(len(T)), R=round(float(T.R.mean()), 4), lo=round(lo, 4), hi=round(hi, 4), G=round(float(T.G.mean()), 4),
                win=round(float((T.code == 1).mean()), 3), stops=round(float((T.code == 0).mean()), 3),
                stop_pct_med=round(float(T.stop_pct.median() * 100), 3), q_pos=round(float((qm > 0).mean()), 2), n_q=int(len(qm)),
                horas_med=round(float(T.mins.median() / 60), 1))


if __name__ == '__main__':
    T = pd.read_parquet(os.path.join(C, 'div', 'trades.parquet'))
    F = pd.read_parquet(os.path.join(C, 'div', 'fair.parquet'))
    R = pd.read_parquet(os.path.join(C, 'zones', 'regime.parquet'))
    out = {}
    grid = T[~T.stop.str.startswith('diag')]
    rows = []
    for k, g in grid.groupby(KEYS):
        rows.append(dict(zip(KEYS, k), **summ(g)))
    G = pd.DataFrame(rows).sort_values('R', ascending=False)
    out['grelha'] = G.to_dict('records')
    M = T[(T[KEYS].apply(tuple, axis=1)) == MAIN].copy() if False else T
    m = (T.conf == 1) & (T.sobrev == 1) & (T.vol == 2.0) & (T.entrada == '5m') & (T.stop == '0.1%') & (T.saida == '3R')
    M = T[m].copy()
    out['principal'] = summ(M)
    # acaso justo
    J = M.merge(F, on=['sym', 't_sig'], how='left')
    d = (J.R - J.r_rnd).dropna(); wk = (J.loc[d.index].t_in // (7 * 86400000)).to_numpy()
    lo, hi = boot_ci(d.to_numpy(), wk)
    out['acaso_justo'] = dict(R_sinal=round(float(J.loc[d.index].R.mean()), 4), R_acaso=round(float(J.loc[d.index].r_rnd.mean()), 4),
                              dif=round(float(d.mean()), 4), lo=round(lo, 4), hi=round(hi, 4), n=int(len(d)))
    # regime
    day = pd.to_datetime(M.t_in, unit='ms', utc=True).dt.floor('D')
    M['alts_up'] = R.alts_up.reindex(day).to_numpy(); M['btc_up'] = R.btc_up.reindex(day).to_numpy()
    out['regime'] = {f'{c}={v}': summ(g) for c in ('alts_up', 'btc_up') for v, g in M.groupby(c)}
    out['por_ano'] = {str(y): summ(g) for y, g in M.groupby(pd.to_datetime(M.t_in, unit='ms').dt.year)}
    # MFE / MAE e stops mais largos
    st = M[M.code == 0]
    out['mfe_stops'] = {f'>={x}R': round(float((st.mfe >= x).mean()), 3) for x in (0.5, 1, 2, 3)}
    out['mfe_todos_quantis'] = {str(q): round(float(M.mfe.quantile(q)), 2) for q in (0.25, 0.5, 0.75, 0.9)}
    dg = T[(T.conf == 1) & (T.sobrev == 1) & (T.vol == 2.0) & (T.entrada == '5m') & (T.saida == '3R')]
    out['largura_stop'] = {s: summ(g) for s, g in dg.groupby('stop')}
    # alavancagem: % da margem por trade (perda num stop e ganho num alvo), e se o stop passa a liquidação
    for lev in (10, 15):
        liq = 1 / lev - 0.005                               # margem de manutenção ~0,5%
        out[f'alav_{lev}x'] = dict(perda_stop_margem_med=round(float(-(M.stop_pct + 0.0015).median() * lev * 100), 1),
                                   ganho_alvo_margem_med=round(float((3 * M.stop_pct - 0.00095).median() * lev * 100), 1),
                                   R_medio_em_margem=round(float((M.net * lev).mean() * 100), 2),
                                   stops_alem_liquidacao=int((M.stop_pct > liq).sum()))
    # correção para comparações múltiplas: a melhor com IC 99,5%
    best = G.iloc[0]; bm = np.ones(len(T), bool)
    for k in KEYS: bm &= (T[k] == best[k]).to_numpy()
    out['melhor_ic995'] = dict({k: (best[k] if not isinstance(best[k], np.generic) else best[k].item()) for k in KEYS}, **summ(T[bm], a=0.005))
    out['n_variantes'] = int(len(G)); out['variantes_R_pos'] = int((G.R > 0).sum()); out['variantes_lo_pos'] = int((G.lo > 0).sum())
    os.makedirs(os.path.join(ROOT, 'out'), exist_ok=True)
    json.dump(out, open(os.path.join(ROOT, 'out', 'divergencia-4h.json'), 'w'), indent=1, default=str)
    print(json.dumps({k: v for k, v in out.items() if k != 'grelha'}, indent=1, default=str))
    print(G.head(12).to_string()); print(G.tail(5).to_string())
