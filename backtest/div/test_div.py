"""Testes do detetor e do simulador da divergência 4h.  python3 -I -m pytest -q backtest/div/test_div.py"""
import os, sys, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from signals import detect, is_pivot, rsi_wilder
from sim import enter, leg, trade, FEE_MKT, MAKER


def test_pivot_needs_right_side():
    l = np.array([5, 4, 3, 2, 3, 4, 5.0])
    assert is_pivot(l, 3, 3)
    assert not is_pivot(l[:6], 3, 3)            # sem 3 velas à direita não há fractal


def test_detect_divergence_and_no_lookahead():
    # descida, fundo P1 (vela 40), ressalto, fundo mais baixo L2 com descida mais lenta (RSI mais alto)
    c = np.concatenate([np.linspace(100, 80, 41), np.linspace(81, 88, 6), np.linspace(87, 79, 10), [79.5, 80, 81]])
    h = c + 0.3; l = c - 0.3; l[40] = 79.0; l[56] = 78.5
    v = np.ones(len(c)); v[56] = 3.0
    rsi = rsi_wilder(c)
    J, P, VR, SH = detect(h, l, c, v, rsi, 3, 5, 40, 30)
    assert 56 in J
    k = list(J).index(56)
    assert P[k] == 40 and VR[k] >= 2.9 and SH[k] >= 88
    # truncando os dados em j, o candidato continua lá (nada depende do futuro)
    J2, *_ = detect(h[:57], l[:57], c[:57], v[:57], rsi[:57], 3, 5, 40, 30)
    assert 56 in J2


def test_enter_market_and_stop_before_entry():
    t = np.arange(100, dtype=np.int64) * 60000
    o = np.full(100, 10.0); h = o + 0.05; l = o - 0.05; c = o.copy()
    ke, e, fee = enter(t, o, h, l, c, 10, 0, 9.0, 0.0, 0)
    assert ke == 10 and e == 10.0 and fee == FEE_MKT
    l2 = l.copy(); l2[12] = 8.9                  # toca o stop antes da quebra de 5 min
    ke, *_ = enter(t, o, h, l2, c, 10, 1, 9.0, 0.0, 5)
    assert ke == -1


def test_enter_structure_break_5m():
    t = np.arange(200, dtype=np.int64) * 60000
    o = np.full(200, 10.0); h = o + 0.05; l = o - 0.05; c = o.copy()
    c[44] = 10.2; h[44] = 10.25                  # fecho do bloco [40, 45) acima dos máximos dos 3 blocos anteriores
    ke, e, fee = enter(t, o, h, l, c, 30, 1, 9.0, 0.0, 5)
    assert ke == 45 and fee == FEE_MKT


def test_limit_fill_needs_trade_through():
    t = np.arange(50, dtype=np.int64) * 60000
    o = np.full(50, 10.0); h = o + 0.05; l = o - 0.05; c = o.copy()
    l[5] = 9.5                                   # exatamente no limite: não executa
    assert enter(t, o, h, l, c, 0, 2, 9.0, 9.5, 0)[0] == -1
    l[6] = 9.49
    ke, e, fee = enter(t, o, h, l, c, 0, 2, 9.0, 9.5, 0)
    assert ke == 6 and e == 9.5 and fee == MAKER


def test_stop_first_and_target():
    t = np.arange(20, dtype=np.int64) * 60000
    o = np.full(20, 10.0); h = o + 0.01; l = o - 0.01; c = o.copy()
    h[3] = 13.5; l[3] = 8.9                      # mesma vela toca alvo e stop: conta o stop
    x, code, k, *_ = leg(t, o, h, l, c, 0, 10.0, 9.0, 13.0, 0.0, 19)
    assert code == 0 and x == 9.0
    l[3] = 9.5
    x, code, k, *_ = leg(t, o, h, l, c, 0, 10.0, 9.0, 13.0, 0.0, 19)
    assert code == 1 and x == 13.0
    R, G, code, *_ = trade(t, o, h, l, c, 0, 10.0, FEE_MKT, 9.0, 0, 0.0)
    assert code == 1 and 2.9 < R < 3.0          # 3R menos custos


def test_partial_moves_stop_to_entry():
    t = np.arange(30, dtype=np.int64) * 60000
    o = np.full(30, 10.0); h = o + 0.01; l = o - 0.01; c = o.copy()
    h[2] = 12.1                                  # 2R
    l[5] = 9.9                                   # volta à entrada: a segunda metade sai a zero
    R, G, code, *_ = trade(t, o, h, l, c, 0, 10.0, FEE_MKT, 9.0, 2, 0.0)
    assert code == 3 and 0.9 < R < 1.0
