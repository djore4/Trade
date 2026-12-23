"""backtest/react/flow.py — estudo v5 «quem está a comprar» (docs/estudo-fluxo-spot-btc.md).

Grelha de decisão a cada 15 min. Variáveis: prémio Coinbase, fluxo agressor spot vs perpétuo, basis (índice de prémio),
funding, OI e contexto de preço. Alvo: retorno a 1 h, 4 h e 12 h a partir da abertura do minuto seguinte.
"""
import os, sys
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import react as R

GRID = 15


def roll_sum(a, w):
    cs = np.concatenate([[0.0], np.cumsum(np.nan_to_num(a))])
    out = np.full(len(a), np.nan); out[w - 1:] = cs[w:] - cs[:-w]
    return out


def zs(x, w, mp=None):
    s = pd.Series(x); mp = mp or w // 2
    return ((s - s.rolling(w, min_periods=mp).mean()) / s.rolling(w, min_periods=mp).std()).to_numpy()


def build(d, S):
    M = pd.read_parquet(os.path.join(R.MICRO, 'flow1m.parquet')).reindex(pd.DatetimeIndex(d.t))
    c = d.c.to_numpy(); o = d.o.to_numpy(); v = d.v.to_numpy(); tb = d.tb.to_numpy()
    sc = M.sc.ffill().to_numpy(); sv = M.sv.to_numpy(); stb = M.stb.to_numpy()
    cc = M.cc.ffill(limit=5).to_numpy(); cv = M.cv.to_numpy()
    F = {}
    cbp = (cc - sc) / sc * 1e4                                     # bps; inclui o basis USDT/USD (lento)
    F['cb_prem'] = cbp
    F['cb_prem_z7d'] = zs(cbp, 10080)
    F['cb_prem_dev1d'] = cbp - pd.Series(cbp).rolling(1440, min_periods=600).mean().to_numpy()
    for w in (60, 240):
        F[f'cb_prem_d{w}'] = cbp - pd.Series(cbp).shift(w).to_numpy()
    for w in (15, 60, 240):
        spf = roll_sum(2 * stb - sv, w) / roll_sum(sv, w)
        pef = roll_sum(2 * tb - v, w) / roll_sum(v, w)
        F[f'spot_flow{w}'] = spf; F[f'perp_flow{w}'] = pef; F[f'spot_lead{w}'] = spf - pef
        F[f'spot_share{w}'] = roll_sum(sv, w) / (roll_sum(sv, w) + roll_sum(v, w))
        F[f'cb_share{w}'] = roll_sum(cv, w) / (roll_sum(sv, w) + roll_sum(cv, w))
    F['spot_share_z'] = zs(F['spot_share240'], 10080)
    pr = M.prem.ffill(limit=5).to_numpy() * 1e4
    F['basis60'] = pd.Series(pr).rolling(60, min_periods=30).mean().to_numpy()
    F['basis_z7d'] = zs(F['basis60'], 10080)
    F['basis_d240'] = F['basis60'] - pd.Series(F['basis60']).shift(240).to_numpy()
    fr = M.fr.to_numpy() * 1e4
    F['funding'] = fr; F['funding_z30d'] = zs(fr, 43200)
    oi = S['oi'].to_numpy()
    for w in (60, 240, 1440):
        F[f'oi_d{w}'] = oi / pd.Series(oi).shift(w).to_numpy() - 1
        F[f'ret{w}'] = S[f'ret{w}'].to_numpy() if f'ret{w}' in S else c / pd.Series(c).shift(w).to_numpy() - 1
    F['oi_z7d'] = S['oi_z7d'].to_numpy()
    F['lev_move240'] = np.sign(F['ret240']) * F['oi_d240']             # subida/descida com OI a crescer = alavancagem
    F['ret15'] = c / pd.Series(c).shift(15).to_numpy() - 1
    F['vol60'] = S['vol60'].to_numpy(); F['volr'] = S['vol60'].to_numpy() / S['vol1440'].to_numpy()
    F['pos1440'] = S['pos1440'].to_numpy(); F['pos10080'] = S['pos10080'].to_numpy()
    for span in (240, 1440, 4320):
        F[f'ema{span}'] = c / S[f'ema{span}'].to_numpy() - 1
    F['ls_top'] = np.log(S['ls_top'].to_numpy()); F['ls_acc'] = np.log(S['ls_acc'].to_numpy())
    F['bk_imb1'] = (S['b-1'] - S['b+1']).to_numpy() / (S['b-1'] + S['b+1']).to_numpy()
    F['hour'] = S['hour'].to_numpy(); F['dow'] = S['dow'].to_numpy()
    F = pd.DataFrame(F)
    j = np.where((S['minute'].to_numpy() + 1) % GRID == 0)[0]
    j = j[(j > 43200) & (j < len(c) - 721)]
    X = pd.DataFrame({'j': j, 't': d.t.to_numpy()[j]})
    for h in (60, 240, 720):
        X[f'f{h}'] = c[j + h] / o[j + 1] - 1
    X['atr'] = S['atr1h'].to_numpy()[j]
    return X, F.iloc[j].reset_index(drop=True).replace([np.inf, -np.inf], np.nan).astype('float32')


if __name__ == '__main__':
    d = R.load_1m('2023-01-01', '2026-12-01'); S = R.minute_series(d)
    X, F = build(d, S)
    X.to_parquet(f'{R.MICRO}/v5_X.parquet'); F.to_parquet(f'{R.MICRO}/v5_F.parquet')
    print(X.shape, F.shape)
