"""python3 -I backtest/levels/test_engine.py — testes do simulador e dos níveis."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, pandas as pd
from engine import simulate, levels, MAKER, TAKER, SLIP_STOP, SLIP_TIME

def sim(o, h, l, c, fill, side, entry, lvp, tp1, tp2, buf, be=0, hold=100):
    a = lambda x: np.array(x, float)
    return simulate(a(o), a(h), a(l), a(c), fill, side, entry, lvp, tp1, tp2, buf, be, hold, MAKER, TAKER, SLIP_STOP, SLIP_TIME)

# long: execução na vela 0 em 100, stop 99.9, TP1 101, TP2 102
def test_stop_total():
    pnl, R, out, dur = sim([100, 100, 100], [100.1, 100.2, 100], [99.98, 99.95, 99.8], [100, 100, 99.9], 0, 1, 100, 100, 101, 102, 0.001)
    assert out == 0 and abs(pnl / R + 1) < 1e-9, (pnl, R, out)

def test_stop_na_vela_da_execucao():
    pnl, R, out, dur = sim([100, 100], [100.1, 100], [99.85, 100], [100, 100], 0, 1, 100, 100, 101, 102, 0.001)
    assert out == 0 and dur == 0

def test_tp1_e_tp2():
    pnl, R, out, dur = sim([100, 100.5, 101.5], [100.1, 101.2, 102.1], [99.95, 100.4, 101.4], [100, 101, 102], 0, 1, 100, 100, 101, 102, 0.001)
    exp = -MAKER + 0.5 * (0.01 - MAKER) + 0.5 * (0.02 - MAKER)
    assert out == 2 and abs(pnl - exp) < 1e-9, (pnl, exp)

def test_tp1_depois_stop_na_entrada():
    pnl, R, out, dur = sim([100, 100.5, 100.8], [100.1, 101.1, 100.9], [99.95, 100.4, 99.99], [100, 101, 100], 0, 1, 100, 100, 101, 102, 0.001)
    exp = -MAKER + 0.5 * (0.01 - MAKER) + 0.5 * (0 - TAKER - SLIP_STOP)
    assert out == 1 and abs(pnl - exp) < 1e-9, (pnl, exp)

def test_stop_antes_do_alvo_na_mesma_vela():
    pnl, R, out, dur = sim([100, 100.5], [100.1, 101.5], [99.95, 99.8], [100, 101], 0, 1, 100, 100, 101, 102, 0.001)
    assert out == 0

def test_short_simetrico():
    pnl, R, out, dur = sim([100, 99.5, 98.5], [100.05, 99.6, 98.6], [99.9, 98.8, 97.9], [100, 99, 98], 0, -1, 100, 100, 99, 98, 0.001)
    assert out == 2 and pnl > 0

def test_be_a_meio():
    # sobe até 100.6 (meio do caminho para 101), volta à entrada: sai a zero menos custos
    pnl, R, out, dur = sim([100, 100.3, 100.4], [100.1, 100.6, 100.5], [99.95, 100.2, 99.99], [100, 100.5, 100], 0, 1, 100, 100, 101, 102, 0.001, be=1)
    assert out == 0 and abs(pnl - (-MAKER - TAKER - SLIP_STOP)) < 1e-9, pnl

def test_pivot_so_conhecido_depois():
    t = pd.date_range('2024-01-01', periods=15 * 20, freq='1min', tz='UTC')
    c = np.full(len(t), 100.0); c[15 * 10 + 3] = 105.0      # pico na vela de 15 min nº 10
    d = pd.DataFrame({'t': t, 'o': c, 'h': c, 'l': c, 'c': c, 'v': 1.0, 'tb': 0.5})
    lv = levels(d)
    pk = lv[(lv.price == 105.0) & (lv.src == 1)]
    assert len(pk) == 1 and pk.known.iloc[0] == 15 * 15, pk   # conhecido no fecho da vela 14 (10 + 4)

if __name__ == '__main__':
    fs = [v for k, v in dict(globals()).items() if k.startswith('test_')]
    for f in fs:
        f(); print('ok', f.__name__)
