"""python3 -I backtest/levels/test_engine.py — testes do simulador e dos níveis."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, pandas as pd
from engine import simulate, levels, MAKER, TAKER, SLIP_STOP, SLIP_TIME

def sim(o, h, l, c, fill, side, entry, lvp, tp1, tp2, buf, be=0, hold=100):
    a = lambda x: np.array(x, float)
    return simulate(a(o), a(h), a(l), a(c), fill, side, entry, lvp, tp1, tp2, buf, be, hold, MAKER, TAKER, SLIP_STOP, SLIP_TIME, MAKER)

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



def _series(path):
    t = pd.date_range('2024-01-01', periods=len(path), freq='1min', tz='UTC')
    c = np.array(path, float)
    return pd.DataFrame({'t': t, 'o': c, 'h': c + 0.01, 'l': c - 0.01, 'c': c, 'v': 1.0, 'tb': 0.5})

def _lv(prices_known):
    return pd.DataFrame({'price': [p for p, _ in prices_known], 'known': [k for _, k in prices_known], 'src': 1})

def test_varridela_confirmada():
    from sweep import candidates
    # suporte 100, resistência 102 (alvo). preço a 101 (>0,6%), desce a 99.7, fecha acima às :x4
    path = [101.0] * 20 + [100.5, 100.2, 99.7, 99.8, 100.1] + [100.3] * 10 + [101.0, 101.5, 102.2] + [102.5] * 30
    d = _series(path)
    cd = candidates(d, _lv([(100.0, 0), (102.0, 0)]))
    long = cd[cd.side == 1]
    assert len(long) == 1, cd
    r = long.iloc[0]
    assert abs(r.ext - 99.69) < 1e-9 and r.arm == 24 and r.tp1 == 102.0, r   # 24 = última vela de 1 min da 5.ª vela de 5 min
    assert r.fill_0 == 25 and r.out_000 == 4 and r.tp2 == 103.9, r          # a mercado: TP1, TP2 por defeito não chega, sai por tempo
    assert r.fill_1 == -1                                                    # o reteste a 100.02 nunca acontece

def test_rompimento_sem_trade():
    from sweep import candidates
    path = [101.0] * 20 + [100.5, 99.5, 98.8, 98.5] + [99.0] * 5 + [100.5] * 20
    cd = candidates(_series(path), _lv([(100.0, 0), (102.0, 0)]))
    assert (cd.side == 1).sum() == 0, cd

def test_sem_confirmacao_no_prazo():
    from sweep import candidates
    path = [101.0] * 20 + [99.8] * 70 + [100.5] * 20
    cd = candidates(_series(path), _lv([(100.0, 0), (102.0, 0)]))
    assert (cd.side == 1).sum() == 0, cd


if __name__ == '__main__':
    fs = [v for k, v in dict(globals()).items() if k.startswith('test_')]
    for f in fs:
        f(); print('ok', f.__name__)
