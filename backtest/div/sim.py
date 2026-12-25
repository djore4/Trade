"""Simulação em velas de 1 min: entrada (mercado, quebra 5m/3m, limite), stop curto, saídas 3R / estrutura / parcial.
Pré-registo: docs/preregisto-divergencia-4h.md. Custos iguais aos das zonas v6."""
import numpy as np
from numba import njit

TAKER, MAKER, SLIP, TP_THRU, FUND_8H = 0.00055, 0.0002, 0.0002, 0.0001, 0.0001
FEE_MKT = TAKER + SLIP
WIN = 24 * 60            # janela de entrada (min)
HOLD = 5 * 24 * 60       # stop de tempo (min)
GAP = 60 * 60 * 1000     # buraco nos dados que invalida o trade (ms)


@njit(cache=True)
def enter(t, o, h, l, c, k0, mode, stop, lim, tf, win=WIN):
    """Devolve (índice da vela de entrada, preço, taxa de entrada) ou (-1, 0, 0) se não entrou / stop antes / buraco.
    mode 0 mercado, 1 quebra de estrutura em blocos de tf min, 2 limite em lim."""
    n = len(t)
    if k0 < 0 or k0 >= n: return -1, 0.0, 0.0
    if mode == 0:
        if o[k0] <= stop: return -1, 0.0, 0.0
        return k0, o[k0], FEE_MKT
    end = min(n - 1, k0 + win)
    if mode == 2:
        for k in range(k0, end + 1):
            if k > k0 and t[k] - t[k - 1] > GAP: return -1, 0.0, 0.0
            if o[k] <= stop: return -1, 0.0, 0.0
            if o[k] <= lim: return k, o[k], MAKER          # abriu abaixo do limite: executa na abertura
            if l[k] <= lim * (1 - TP_THRU): return k, lim, MAKER
            # (o stop na mesma vela da execução é tratado na saída, que começa nesta vela)
        return -1, 0.0, 0.0
    # mode 1: máximos dos 3 blocos anteriores ao sinal como histórico inicial
    if k0 - 3 * tf < 0: return -1, 0.0, 0.0
    hs = np.empty(3)
    for b in range(3):
        m = -1e18
        for k in range(k0 - (3 - b) * tf, k0 - (2 - b) * tf): m = max(m, h[k])
        hs[b] = m
    k = k0
    while k + tf - 1 <= end:
        bh = -1e18; bad = False
        for q in range(k, k + tf):
            if q > k0 and t[q] - t[q - 1] > GAP: return -1, 0.0, 0.0
            if l[q] <= stop: bad = True; break
            bh = max(bh, h[q])
        if bad: return -1, 0.0, 0.0
        cl = c[k + tf - 1]
        if cl > max(hs[0], max(hs[1], hs[2])):
            ke = k + tf
            if ke >= n or o[ke] <= stop: return -1, 0.0, 0.0
            return ke, o[ke], FEE_MKT
        hs[0] = hs[1]; hs[1] = hs[2]; hs[2] = bh
        k += tf
    return -1, 0.0, 0.0


@njit(cache=True)
def leg(t, o, h, l, c, ke, e, stop, tgt, be_at, k_end):
    """Uma perna long desde a vela ke. be_at > 0: ao tocar be_at o stop passa para a entrada.
    Devolve (preço de saída, código, vela de saída, mfe, mae). Código 0 stop, 1 alvo, 2 tempo, 3 stop na entrada, -1 buraco."""
    s = stop; moved = False; mfe = 0.0; mae = 0.0
    for k in range(ke, k_end + 1):
        if k > ke and t[k] - t[k - 1] > GAP: return 0.0, -1, k, mfe, mae
        if k > ke and o[k] <= s: return o[k], 3 if moved else 0, k, mfe, mae
        mae = min(mae, l[k] - e)
        if l[k] <= s: return s, 3 if moved else 0, k, mfe, mae
        mfe = max(mfe, h[k] - e)
        if h[k] >= tgt * (1 + TP_THRU): return tgt, 1, k, mfe, mae
        if be_at > 0 and not moved and h[k] >= be_at: moved = True; s = e
    return c[k_end], 2, k_end, mfe, mae


@njit(cache=True)
def trade(t, o, h, l, c, ke, e, fee_in, stop, exit_mode, swing_hi, hold=HOLD):
    """Devolve (R líquido, R bruto, código, minutos, mfe_R, mae_R, pnl líquido em fração do nocional).
    exit_mode 0: 3R · 1: estrutura (≥ 2R) · 2: parcial (½ a 2R, stop à entrada, ½ a 5R)."""
    d = e - stop
    risk = d / e + fee_in + FEE_MKT
    k_end = min(len(t) - 1, ke + hold)
    if exit_mode == 1:
        if swing_hi - e < 2 * d: return np.nan, np.nan, -2, 0, 0.0, 0.0, np.nan
        tg = swing_hi
    else:
        tg = e + 3 * d
    if exit_mode == 2:
        x1, c1, k1, f1, a1 = leg(t, o, h, l, c, ke, e, stop, e + 2 * d, 0.0, k_end)
        if c1 == -1: return np.nan, np.nan, -1, 0, 0.0, 0.0, np.nan
        if c1 == 1:
            if k1 + 1 > k_end:
                x2, c2, k2, f2, a2 = c[k1], 2, k1, f1, a1
            else:
                x2, c2, k2, f2, a2 = leg(t, o, h, l, c, k1 + 1, e, e, e + 5 * d, 0.0, k_end)
            if c2 == -1: return np.nan, np.nan, -1, 0, 0.0, 0.0, np.nan
            if c2 == 0: c2 = 3                     # a segunda metade saiu no stop à entrada
        else:
            x2, c2, k2, f2, a2 = x1, c1, k1, f1, a1
        g = 0.5 * (x1 - e) / e + 0.5 * (x2 - e) / e
        fee = fee_in + 0.5 * (MAKER if c1 == 1 else FEE_MKT) + 0.5 * (MAKER if c2 == 1 else FEE_MKT)
        mins = (t[k2] - t[ke]) / 60000.0
        fund = FUND_8H * mins / 480.0
        net = g - fee - fund
        code = c2 if c1 == 1 else c1
        return net / risk, (g) / risk, code, mins, max(f1, f2) / d, min(a1, a2) / d, net
    x, code, k, mfe, mae = leg(t, o, h, l, c, ke, e, stop, tg, 0.0, k_end)
    if code == -1: return np.nan, np.nan, -1, 0, 0.0, 0.0, np.nan
    g = (x - e) / e
    mins = (t[k] - t[ke]) / 60000.0
    net = g - fee_in - (MAKER if code == 1 else FEE_MKT) - FUND_8H * mins / 480.0
    return net / risk, g / risk, code, mins, mfe / d, mae / d, net
