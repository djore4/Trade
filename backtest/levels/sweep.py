"""backtest/levels/sweep.py — v3: entrada com confirmação depois da varridela (docs/estudo-confirmacao-btc.md).

Long num suporte: o preço esteve > 0,6% acima; varre abaixo do nível; uma vela de 5 min fecha de novo acima (≤ 60 min).
Stop atrás do pavio da varridela. Entrada a mercado na vela seguinte ou com ordem limite no reteste. Short = espelho.
"""
import numpy as np
import pandas as pd
from numba import njit
import engine as E

AWAY = 0.006
BREAK = 0.010          # varridela > 1% além do nível = rompimento
CONF_MAX = 60          # minutos para confirmar
RETEST_LIFE = 30       # minutos da ordem limite no reteste
FRONT = 0.0002
TP_MIN, TP1_MAX, TP2_MAX = 0.0025, 0.04, 0.06
BUFS = np.array([0.0005, 0.0010])
ENTRIES = (0, 1)       # 0: a mercado; 1: ordem limite no reteste
BE_MODES = (0, 1)
SLIP_IN = 0.0001
VARIANTS = [f'{e}{b}{m}' for e in ENTRIES for b in range(len(BUFS)) for m in BE_MODES]


@njit(cache=True)
def _sweep(o, h, l, c, mins, lp, lk, lsrc, n_days_bars, away_d, brk, conf_max, merge, tp_min, tp1_max, tp2_max, buf_max):
    n, L = len(c), len(lp)
    price = np.empty(L); strength = np.zeros(L, np.int64); src = np.zeros(L, np.int64)
    born = np.zeros(L, np.int64); expire = np.zeros(L, np.int64)
    state = np.zeros(L, np.int64)    # 0 vigiado, 1 em varridela, 2 gasto, 3 juntado
    away = np.zeros(L, np.bool_); sd = np.zeros(L, np.int64)
    s0 = np.zeros(L, np.int64); ext = np.zeros(L)
    act = np.empty(L, np.int64); na = 0; nxt = 0
    cap = 200000
    K = np.empty((cap, 9), np.int64); Fv = np.empty((cap, 5))
    nc = 0
    for i in range(n):
        while nxt < L and lk[nxt] <= i:
            p = lp[nxt]; merged = False
            for a in range(na):
                q = act[a]
                if state[q] < 2 and expire[q] > i and abs(price[q] - p) / p < merge:
                    strength[q] += 1; src[q] |= lsrc[nxt]; expire[q] = i + n_days_bars; merged = True
                    break
            if merged:
                state[nxt] = 3
            else:
                price[nxt] = p; strength[nxt] = 1; src[nxt] = lsrc[nxt]; born[nxt] = i; expire[nxt] = i + n_days_bars
                d0 = (c[i] - p) / p
                away[nxt] = abs(d0) > away_d; sd[nxt] = 1 if d0 > 0 else -1
                act[na] = nxt; na += 1
            nxt += 1
        if i % 1440 == 0:
            m = 0
            for a in range(na):
                q = act[a]
                if expire[q] > i and state[q] < 2:
                    act[m] = q; m += 1
            na = m
        close5 = (mins[i] + 1) % 5 == 0
        for a in range(na):
            q = act[a]
            if expire[q] <= i or state[q] >= 2:
                continue
            p = price[q]
            if state[q] == 0:
                dist = (c[i] - p) / p
                if abs(dist) > away_d:
                    away[q] = True; sd[q] = 1 if dist > 0 else -1
                    continue
                if not away[q]:
                    continue
                s = sd[q]
                pen = (p - l[i]) / p if s == 1 else (h[i] - p) / p
                if pen <= 0:
                    continue
                state[q] = 1; s0[q] = i; ext[q] = l[i] if s == 1 else h[i]
            # em varridela (pode confirmar na própria vela que varreu)
            s = sd[q]
            if s == 1:
                if l[i] < ext[q]:
                    ext[q] = l[i]
            else:
                if h[i] > ext[q]:
                    ext[q] = h[i]
            if s * (p - ext[q]) / p > brk:
                state[q] = 2
                continue
            if i - s0[q] >= conf_max:
                state[q] = 2
                continue
            if not close5 or s * (c[i] - p) <= 0 or i + 1 >= n:
                continue
            # confirmado
            state[q] = 2
            ref = c[i]
            risk = s * (ref - ext[q] * (1 - s * buf_max)) / ref
            need = max(tp_min, risk)
            t1 = 0.0; d1 = 1e9; nlev = 0
            for b in range(na):
                r = act[b]
                if r == q or expire[r] <= i or state[r] == 3:
                    continue
                dd = s * (price[r] - ref) / ref
                if dd >= need and dd <= tp1_max:
                    nlev += 1
                    if dd < d1:
                        d1 = dd; t1 = price[r]
            if t1 == 0.0:
                continue
            t2 = 0.0; d2 = 1e9
            for b in range(na):
                r = act[b]
                if r == q or expire[r] <= i or state[r] == 3:
                    continue
                dd = s * (price[r] - t1) / ref
                if dd >= tp_min and s * (price[r] - ref) / ref <= tp2_max and dd < d2:
                    d2 = dd; t2 = price[r]
            if t2 == 0.0:
                t2 = t1 + (t1 - ref)
                if s * (t2 - ref) / ref > tp2_max:
                    t2 = ref * (1 + s * tp2_max)
            if nc < cap:
                K[nc, 0] = q; K[nc, 1] = s; K[nc, 2] = i; K[nc, 3] = s0[q]; K[nc, 4] = strength[q]
                K[nc, 5] = src[q]; K[nc, 6] = i - born[q]; K[nc, 7] = nlev; K[nc, 8] = 0
                Fv[nc, 0] = p; Fv[nc, 1] = ext[q]; Fv[nc, 2] = t1; Fv[nc, 3] = t2; Fv[nc, 4] = ref
                nc += 1
    return K[:nc], Fv[:nc]


@njit(cache=True)
def _retest_fill(h, l, i, side, entry, tp1, life):
    n = len(h)
    for j in range(i + 1, min(n, i + 1 + life)):
        if (side == 1 and l[j] < entry) or (side == -1 and h[j] > entry):
            return j
        if (side == 1 and h[j] >= tp1) or (side == -1 and l[j] <= tp1):
            return -1
    return -1


def candidates(d, lv):
    o, h, l, c = (d[k].to_numpy() for k in 'ohlc')
    mins = (d.t.dt.hour * 60 + d.t.dt.minute).to_numpy(np.int64)
    K, Fv = _sweep(o, h, l, c, mins, lv.price.to_numpy(np.float64), lv.known.to_numpy(np.int64), lv.src.to_numpy(np.int64),
                   E.LV_DAYS * 1440, AWAY, BREAK, CONF_MAX, E.MERGE, TP_MIN, TP1_MAX, TP2_MAX, BUFS.max())
    cd = pd.DataFrame({'lv': K[:, 0], 'side': K[:, 1], 'arm': K[:, 2], 'sweep0': K[:, 3], 'strength': K[:, 4],
                       'src': K[:, 5], 'age': K[:, 6], 'nlev': K[:, 7], 'lvp': Fv[:, 0], 'ext': Fv[:, 1],
                       'tp1': Fv[:, 2], 'tp2': Fv[:, 3], 'ref': Fv[:, 4]})
    cd['touch'] = 1
    side = cd.side.to_numpy()
    # entradas
    f0 = cd.arm.to_numpy() + 1
    e0 = o[f0] * (1 + side * SLIP_IN)
    ok0 = side * (cd.tp1.to_numpy() - e0) > 0
    e1 = cd.lvp.to_numpy() * (1 + side * FRONT)
    f1 = np.array([_retest_fill(h, l, int(i), int(s), float(e), float(t), RETEST_LIFE)
                   for i, s, e, t in zip(cd.arm, side, e1, cd.tp1)], dtype=np.int64)
    cd['fill_0'] = np.where(ok0, f0, -1); cd['entry_0'] = e0
    cd['fill_1'] = f1; cd['entry_1'] = e1
    cd['fill'] = cd.fill_0; cd['entry'] = cd.entry_0          # referência para as variáveis
    for v in VARIANTS:
        e, bi, m = int(v[0]), int(v[1]), int(v[2])
        fee = E.TAKER if e == 0 else E.MAKER
        res = np.full((len(cd), 4), np.nan)
        fills, entries = cd[f'fill_{e}'].to_numpy(), cd[f'entry_{e}'].to_numpy()
        for k in np.where(fills >= 0)[0]:
            res[k] = E.simulate(o, h, l, c, int(fills[k]), int(side[k]), float(entries[k]), float(cd.ext.iat[k]),
                                float(cd.tp1.iat[k]), float(cd.tp2.iat[k]), float(BUFS[bi]), m, E.HOLD,
                                E.MAKER, E.TAKER, E.SLIP_STOP, E.SLIP_TIME, fee)
        cd[f'pnl_{v}'] = res[:, 0]; cd[f'R_{v}'] = res[:, 1]; cd[f'out_{v}'] = res[:, 2]; cd[f'dur_{v}'] = res[:, 3]
        cd[f'r_{v}'] = res[:, 0] / res[:, 1]
        cd[f'fill_{v}'] = fills
    cd['t_arm'] = d.t.to_numpy()[cd.arm.to_numpy()]
    return cd
