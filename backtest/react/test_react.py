"""Testes da simulação do estudo v4 (python3 -I test_react.py)."""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import react as R

FEE_IN = R.TAKER + R.SLIP_IN


def bars(rows):
    a = np.array(rows, float); return a[:, 0], a[:, 1], a[:, 2], a[:, 3]


def test_stop_long():
    o, h, l, c = bars([[100, 100.1, 99.9, 100], [100, 100.2, 98.9, 99]])
    pnl, Rr, du = R.sim(o, h, l, c, 0, 1, 100.0, 99.0, 1, 0, 0, 10)
    assert abs(pnl - (-0.01 - FEE_IN - R.TAKER - R.SLIP_STOP)) < 1e-12 and abs(pnl / Rr + 1) < 1e-9 and du == 1


def test_target_2r_short():
    o, h, l, c = bars([[100, 100.2, 99.8, 100], [100, 100.5, 97.9, 98]])
    pnl, Rr, _ = R.sim(o, h, l, c, 0, -1, 100.0, 101.0, 1, 0, 0, 10)
    assert abs(pnl - (0.02 - FEE_IN - R.MAKER)) < 1e-12


def test_target_needs_trade_through():
    o, h, l, c = bars([[100, 102.0, 99.5, 101], [101, 101.5, 100.5, 101]])     # toca 102 sem passar
    pnl, _, du = R.sim(o, h, l, c, 0, 1, 100.0, 99.0, 1, 0, 0, 1)
    assert du == 1 and abs(pnl - (0.01 - FEE_IN - R.TAKER - R.SLIP_TIME)) < 1e-12


def test_stop_before_target_same_bar():
    o, h, l, c = bars([[100, 103, 98.5, 100]])
    pnl, Rr, _ = R.sim(o, h, l, c, 0, 1, 100.0, 99.0, 1, 0, 0, 5)
    assert pnl < 0


def test_partial_then_breakeven():
    o, h, l, c = bars([[100, 100.2, 99.5, 100], [100, 101.2, 100.1, 101], [101, 101.1, 99.8, 100]])
    pnl, _, _ = R.sim(o, h, l, c, 0, 1, 100.0, 99.0, 2, 0, 0, 10)
    want = -FEE_IN + 0.5 * (0.01 - R.MAKER) + 0.5 * (0.0 - R.TAKER - R.SLIP_STOP)
    assert abs(pnl - want) < 1e-12


def test_trailing():
    o, h, l, c = bars([[100, 100.2, 99.5, 100], [100, 102.5, 100.5, 102], [102, 102.1, 101.2, 101.4]])
    pnl, _, _ = R.sim(o, h, l, c, 0, 1, 100.0, 99.0, 4, 0, 0, 10)       # stop sobe para 101.5 e é tocado
    assert abs(pnl - (0.015 - FEE_IN - R.TAKER - R.SLIP_STOP)) < 1e-12


def test_gap_through_stop():
    o, h, l, c = bars([[100, 100.2, 99.5, 100], [98, 98.5, 97.5, 98]])
    pnl, _, _ = R.sim(o, h, l, c, 0, 1, 100.0, 99.0, 1, 0, 0, 10)
    assert abs(pnl - (-0.02 - FEE_IN - R.TAKER - R.SLIP_STOP)) < 1e-12


def test_time_only():
    o, h, l, c = bars([[100, 100.2, 99.5, 100], [100, 103, 99.6, 102], [102, 102.5, 101, 101.5]])
    pnl, _, du = R.sim(o, h, l, c, 0, 1, 100.0, 99.0, 5, 0, 0, 2)
    assert du == 2 and abs(pnl - (0.015 - FEE_IN - R.TAKER - R.SLIP_TIME)) < 1e-12


if __name__ == '__main__':
    n = 0
    for k, f in list(globals().items()):
        if k.startswith('test_'):
            f(); n += 1
    print(f'{n} testes ok')
