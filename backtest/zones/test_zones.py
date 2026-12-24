"""Testes do motor v6 (python3 -I test_zones.py)."""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import engine as Z


def bars(rows):
    a = np.array(rows, float); return a[:, 0], a[:, 1], a[:, 2], a[:, 3]


def test_stop_first():
    o, h, l, c = bars([[100, 100.5, 99.5, 100], [100, 104, 98.9, 101]])
    pnl, R, b, ex, _, _ = Z.simulate(o, h, l, c, 0, 1, 100.0, 99.0, 103.0, False, 10, Z.FUND_8H / 8)
    assert ex == 0 and abs(pnl / R + 1) < 0.01


def test_target_trade_through():
    o, h, l, c = bars([[100, 100.5, 99.5, 100], [100, 103.0, 99.6, 102.5], [102.5, 103.2, 102, 103]])
    pnl, R, b, ex, _, _ = Z.simulate(o, h, l, c, 0, 1, 100.0, 99.0, 103.0, False, 10, Z.FUND_8H / 8)
    assert ex == 1 and b == 2


def test_breakeven():
    o, h, l, c = bars([[100, 100.5, 99.5, 100], [100, 101.6, 100.2, 101], [101, 101.2, 99.9, 100]])
    pnl, R, b, ex, _, _ = Z.simulate(o, h, l, c, 0, 1, 100.0, 99.0, 103.0, True, 10, Z.FUND_8H / 8)
    assert ex == 3 and pnl < 0 and pnl > -0.002


def test_short_target():
    o, h, l, c = bars([[100, 100.4, 99.8, 100], [100, 100.5, 96.9, 97.5]])
    pnl, R, b, ex, _, _ = Z.simulate(o, h, l, c, 0, -1, 100.0, 101.0, 97.0, False, 10, Z.FUND_8H / 8)
    assert ex == 1 and abs(pnl - (0.03 - Z.FEE_IN - Z.MAKER - Z.FUND_8H * 2 / 8)) < 1e-12


def test_sweep_trigger():
    # zona [95, 96] conhecida na vela 1; vela 3 passa abaixo de 95 e fecha acima
    o = np.array([100, 99, 97, 96.5, 97.0]); c = np.array([99, 97, 96.5, 96.2, 97.5])
    h = np.array([100.5, 99.2, 97.3, 96.8, 97.8]); l = np.array([98.8, 96.8, 96.1, 94.5, 96.9])
    I, S, T, ZZ, X, *_ = Z._candidates(o, h, l, c, np.array([95.0]), np.array([96.0]), np.array([1]), np.array([2]), np.array([9.0]), 100, 48, 24)
    assert list(I) == [3] and S[0] == 1 and T[0] == 0 and X[0] == 94.5


def test_target_snapshot():
    # sweep na zona [95, 96]; alvo = borda de baixo da zona [104, 105], ativa no momento
    o = np.array([100, 99, 97, 96.5, 97.0]); c = np.array([99, 97, 96.5, 96.2, 97.5])
    h = np.array([100.5, 99.2, 97.3, 96.8, 97.8]); l = np.array([98.8, 96.8, 96.1, 94.5, 96.9])
    I, S, T, ZZ, X, TG, ED, *_ = Z._candidates(o, h, l, c, np.array([95.0, 104.0]), np.array([96.0, 105.0]), np.array([1, 1]),
                                               np.array([2, 2]), np.array([3.0, 3.0]), 100, 48, 24)
    k = [j for j in range(len(I)) if S[j] == 1 and T[j] == 0]
    assert len(k) == 1 and TG[k[0]] == 104.0 and ED[k[0]] == 95.0


def test_break_retest():
    # zona [100, 101]; vela 2 fecha acima (quebra), vela 4 toca 100.8 e fecha acima (reteste)
    c = np.array([99.0, 99.5, 102.0, 102.5, 101.6]); o = np.array([98.5, 99.0, 99.6, 102.0, 102.4])
    h = np.array([99.3, 99.8, 102.2, 103.0, 102.6]); l = np.array([98.2, 98.9, 99.4, 101.8, 100.8])
    I, S, T, ZZ, X, *_ = Z._candidates(o, h, l, c, np.array([100.0]), np.array([101.0]), np.array([0]), np.array([1]), np.array([9.0]), 100, 48, 24)
    k = [j for j in range(len(I)) if T[j] == 1]
    assert len(k) == 1 and I[k[0]] == 4 and S[k[0]] == 1 and X[k[0]] == 100.8


def test_to_bars():
    import pandas as pd
    tt = pd.date_range('2024-01-01', periods=8, freq='1h', tz='UTC')
    d = pd.DataFrame({'t': tt, 'o': range(8), 'h': [x + 1 for x in range(8)], 'l': [x - 1 for x in range(8)], 'c': [x + .5 for x in range(8)],
                      'v': 1.0, 'qv': 2.0, 'tb': .5}).astype({'o': float, 'h': float, 'l': float})
    g = Z.to_bars(d, 4)
    assert len(g) == 2 and g.o[0] == 0 and g.h[0] == 4 and g.l[0] == -1 and g.c[0] == 3.5 and g.qv[1] == 8


if __name__ == '__main__':
    n = 0
    for k, f in list(globals().items()):
        if k.startswith('test_'):
            f(); n += 1
    print(f'{n} testes ok')
