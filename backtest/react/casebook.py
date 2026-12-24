"""backtest/react/casebook.py — gráficos de casos reais do estudo v4: velas de 5 min, nível, entrada, stop, alvos, OI e fluxo.

Uso: python3 -I casebook.py <ficheiro_trades.parquet> <saida.png> [n]
O parquet traz as colunas row (linha de X_real_5), r, pol.
"""
import os, sys
import numpy as np, pandas as pd
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import react as R
from model import load

POL_TXT = {1: 'alvo 2R', 2: '½ a 1R + 3R', 3: '½ no nível oposto', 4: 'trailing 1R'}


def main(tpath, out, n=12, tf=3):
    T = pd.read_parquet(tpath).head(n)
    X, F = load('real', tf)
    d = R.load_1m('2023-01-01', '2026-06-01')
    mt = pd.read_parquet(os.path.join(R.MICRO, 'metrics.parquet'))
    d = d.set_index('t')
    cols = 3; rows = int(np.ceil(len(T) / cols))
    fig = plt.figure(figsize=(6.2 * cols, 5.6 * rows))
    gs = fig.add_gridspec(rows * 3, cols, height_ratios=[3, 1, 1.25] * rows, hspace=0.32)
    for k, (_, tr) in enumerate(T.iterrows()):
        x = X[(X.j == tr.j) & (X.ev == tr.ev)].iloc[0]
        t_ent = x.t + pd.Timedelta(minutes=1)
        a, b = t_ent - pd.Timedelta(hours=8), t_ent + pd.Timedelta(hours=10)
        s = d.loc[a:b]
        c5 = s.resample('5min').agg({'o': 'first', 'h': 'max', 'l': 'min', 'c': 'last', 'v': 'sum', 'tb': 'sum'}).dropna()
        r0, c0 = divmod(k, cols)
        ax = fig.add_subplot(gs[r0 * 3, c0]); ax2 = fig.add_subplot(gs[r0 * 3 + 1, c0], sharex=ax)
        ax3 = fig.add_subplot(gs[r0 * 3 + 2, c0], sharex=ax)
        xs = np.arange(len(c5)); tt = c5.index
        up = c5.c >= c5.o
        ax.vlines(xs, c5.l, c5.h, color=np.where(up, '#2a9d8f', '#e76f51'), lw=0.6)
        ax.bar(xs, (c5.c - c5.o).abs().clip(lower=c5.c.iloc[0] * 1e-5), bottom=np.minimum(c5.o, c5.c), color=np.where(up, '#2a9d8f', '#e76f51'), width=0.7)
        ie = int(np.searchsorted(tt, t_ent))
        ax.axhline(x.p, color='#264653', lw=1.2, ls='-', alpha=0.8)
        pol = tr.pol; si, ei = int(pol[1]), int(pol[2])
        st = x.s1 if si == 1 else x.s2
        dd = abs(x.ent - st)
        ax.axhline(st, color='#e63946', lw=1, ls='--')
        if ei == 1:
            ax.axhline(x.ent + x.side * 2 * dd, color='#2a9d8f', lw=1, ls='--')
        elif ei == 2:
            for m_ in (1, 3):
                ax.axhline(x.ent + x.side * m_ * dd, color='#2a9d8f', lw=1, ls='--')
        elif ei == 3 and x.o1 > 0:
            ax.axhline(x.o1, color='#2a9d8f', lw=1, ls='--')
        ax.scatter([ie], [x.ent], marker='^' if x.side > 0 else 'v', color='k', s=70, zorder=5)
        lvl = []
        for bit, nm in [(R.TF_1H, '1h'), (R.TF_4H, '4h'), (R.TF_D, 'D'), (R.TF_PD, 'dia ant.'), (R.TF_W, 'semana')]:
            if int(x.src) & bit:
                lvl.append(nm)
        ax.set_title(f"{x.t:%Y-%m-%d %H:%M} · {'LONG no suporte' if x.side > 0 else 'SHORT na resistência'} ({'/'.join(lvl)})\n"
                     f"stop {100 * dd / x.ent:.2f}% · {POL_TXT[ei]} · resultado {tr.r:+.2f} R", fontsize=9)
        ax.tick_params(labelsize=7); ax.grid(alpha=0.2)
        oi = mt.oi.reindex(tt, method='ffill')
        ax2.plot(xs, 100 * (oi / oi.iloc[max(ie - 1, 0)] - 1), color='#6a4c93', lw=1.2)
        ax2.axvline(ie, color='k', lw=0.6, alpha=0.5); ax2.axhline(0, color='grey', lw=0.5)
        ax2.set_ylabel('OI %', fontsize=7); ax2.tick_params(labelsize=7); ax2.grid(alpha=0.2)
        delta = (2 * c5.tb - c5.v).cumsum()
        ax3.plot(xs, delta - delta.iloc[max(ie - 1, 0)], color='#1d3557', lw=1.1)
        ax3.axvline(ie, color='k', lw=0.6, alpha=0.5); ax3.axhline(0, color='grey', lw=0.5)
        ax3.set_ylabel('fluxo BTC', fontsize=7); ax3.tick_params(labelsize=7); ax3.grid(alpha=0.2)
        lab = np.arange(0, len(xs), 36)
        ax3.set_xticks(lab); ax3.set_xticklabels([tt[i].strftime('%H:%M') for i in lab], fontsize=7)
        plt.setp(ax.get_xticklabels(), visible=False); plt.setp(ax2.get_xticklabels(), visible=False)
    fig.savefig(out, dpi=110, bbox_inches='tight')
    print('ok', out)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 12)
