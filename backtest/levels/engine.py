"""backtest/levels/engine.py — trades em níveis de suporte/resistência no BTC (regras em docs/estudo-niveis-btc.md).

Níveis só com informação já conhecida; ordem limite junto ao nível; stop apertado atrás do nível; 2 parciais;
stop para a entrada; sem reentrada. Simulação em velas de 1 min com ordem conservadora (stop antes do alvo).
"""
import glob, io, os, zipfile
import numpy as np
import pandas as pd
from numba import njit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BN1M = os.path.join(ROOT, '.cache', 'bn1m')

BAND = 0.003          # armar a ≤ 0,3% do nível
AWAY = 0.006          # e só depois de ter estado a > 0,6%
FRONT = 0.0002        # ordem 0,02% à frente do nível
LIFE = 240            # minutos até cancelar
MERGE = 0.0005        # juntar níveis a < 0,05%
LV_DAYS = 14
TP_MIN, TP1_MAX, TP2_MAX = 0.0025, 0.03, 0.04
HOLD = 1440           # minutos até sair por tempo
BUFS = np.array([0.0005, 0.0010, 0.0020])
BE_MODES = (0, 1)     # 0: stop para a entrada depois do TP1; 1: a meio do caminho até ao TP1
MAKER, TAKER, SLIP_STOP, SLIP_TIME = 0.0002, 0.00055, 0.0002, 0.0001
TF_15, TF_1H, TF_4H, TF_D, TF_W = 1, 2, 4, 8, 16   # bits de origem


def load_1m(start, end):
    parts = []
    for f in sorted(glob.glob(os.path.join(BN1M, 'BTCUSDT-1m-*.zip'))):
        ym = f[-11:-4]
        if not (start[:7] <= ym <= end[:7]):
            continue
        z = zipfile.ZipFile(f)
        raw = z.read(z.namelist()[0])
        d = pd.read_csv(io.BytesIO(raw), header=0 if not raw[:1].isdigit() else None)
        d = d.iloc[:, [0, 1, 2, 3, 4, 5, 9]]
        d.columns = ['t', 'o', 'h', 'l', 'c', 'v', 'tb']
        parts.append(d)
    d = pd.concat(parts).drop_duplicates('t').sort_values('t')
    d['t'] = pd.to_datetime(d.t.astype('int64'), unit='ms', utc=True)
    d = d[(d.t >= pd.Timestamp(start, tz='UTC')) & (d.t < pd.Timestamp(end, tz='UTC'))].reset_index(drop=True)
    return d.astype({k: 'float64' for k in 'ohlcv'} | {'tb': 'float64'})


def weekly_levels_fix(d):
    """Máximo/mínimo da semana UTC anterior (segunda a domingo), conhecido na segunda às 00:00."""
    s = d.set_index('t')
    wk = s.index.tz_convert(None).to_series().dt.to_period('W-SUN')
    g = s.groupby(wk.values).agg(h=('h', 'max'), l=('l', 'min'))
    out = []
    for p, row in g.iterrows():
        known_t = p.end_time.tz_localize('UTC').ceil('D')          # segunda-feira 00:00 UTC
        out.append((row.h, known_t, TF_W)); out.append((row.l, known_t, TF_W))
    return out


def levels(d):
    s = d.set_index('t')
    out = []
    for rule, k, bit in [('15min', 4, TF_15), ('1h', 3, TF_1H), ('4h', 2, TF_4H)]:
        g = s.resample(rule, label='left', closed='left').agg({'h': 'max', 'l': 'min'}).dropna()
        h, l, idx = g.h.to_numpy(), g.l.to_numpy(), g.index
        step = pd.Timedelta(rule)
        for j in range(k, len(g) - k):
            if idx[j + k] - idx[j - k] != step * 2 * k:
                continue                                   # janela com falhas
            known_t = idx[j + k] + step
            if h[j] == h[j - k:j + k + 1].max():
                out.append((h[j], known_t, bit))
            if l[j] == l[j - k:j + k + 1].min():
                out.append((l[j], known_t, bit))
    g = s.resample('1D', label='left', closed='left').agg({'h': 'max', 'l': 'min'}).dropna()
    for t0, row in g.iterrows():
        out.append((row.h, t0 + pd.Timedelta(days=1), TF_D)); out.append((row.l, t0 + pd.Timedelta(days=1), TF_D))
    out += weekly_levels_fix(d)
    lv = pd.DataFrame(out, columns=['price', 'known_t', 'src'])
    lv['known_t'] = pd.to_datetime(lv.known_t, utc=True)
    lv = lv.sort_values('known_t', kind='stable').reset_index(drop=True)
    tt = d.t.astype('datetime64[ns, UTC]').astype('int64').to_numpy()
    lv['known'] = np.searchsorted(tt, lv.known_t.astype('datetime64[ns, UTC]').astype('int64').to_numpy(), side='left')
    return lv[lv.known < len(d)].reset_index(drop=True)


@njit(cache=True)
def _engine(o, h, l, c, lp, lk, lsrc, n_days_bars, band, away_d, front, life, merge, tp_min, tp1_max, tp2_max):
    """Percorre as velas; gere níveis ativos; arma, executa ou cancela ordens. Devolve candidatos."""
    n, L = len(c), len(lp)
    # estado dos níveis (após junção)
    price = np.empty(L); strength = np.zeros(L, np.int64); src = np.zeros(L, np.int64)
    born = np.zeros(L, np.int64); expire = np.zeros(L, np.int64)
    state = np.zeros(L, np.int64)     # 0 livre, 1 ocupado até busy, 2 gasto, 3 juntado/inativo
    busy = np.zeros(L, np.int64); away = np.zeros(L, np.bool_); touches = np.zeros(L, np.int64)
    act = np.empty(L, np.int64); na = 0
    nxt = 0
    cap = 400000
    C_lv = np.empty(cap, np.int64); C_side = np.empty(cap, np.int64); C_arm = np.empty(cap, np.int64)
    C_fill = np.empty(cap, np.int64); C_entry = np.empty(cap); C_tp1 = np.empty(cap); C_tp2 = np.empty(cap)
    C_lvp = np.empty(cap); C_str = np.empty(cap, np.int64); C_src = np.empty(cap, np.int64); C_age = np.empty(cap, np.int64)
    C_touch = np.empty(cap, np.int64); C_nlev = np.empty(cap, np.int64)
    nc = 0
    for i in range(n):
        # novos níveis conhecidos nesta vela
        while nxt < L and lk[nxt] <= i:
            p = lp[nxt]
            merged = False
            for a in range(na):
                q = act[a]
                if state[q] != 3 and state[q] != 2 and expire[q] > i and abs(price[q] - p) / p < merge:
                    strength[q] += 1; src[q] |= lsrc[nxt]; expire[q] = i + n_days_bars
                    merged = True
                    break
            if not merged:
                price[nxt] = p; strength[nxt] = 1; src[nxt] = lsrc[nxt]; born[nxt] = i; expire[nxt] = i + n_days_bars
                away[nxt] = abs(c[i] - p) / p > away_d
                act[na] = nxt; na += 1
            else:
                state[nxt] = 3
            nxt += 1
        # compactar ativos de vez em quando
        if i % 1440 == 0:
            m = 0
            for a in range(na):
                q = act[a]
                if expire[q] > i and state[q] != 2 and state[q] != 3:
                    act[m] = q; m += 1
            na = m
        ci = c[i]
        for a in range(na):
            q = act[a]
            if expire[q] <= i or state[q] >= 2:
                continue
            if state[q] == 1:
                if i < busy[q]:
                    continue
                state[q] = 0
            p = price[q]
            dist = (ci - p) / p
            if not away[q]:
                if abs(dist) > away_d:
                    away[q] = True
                continue
            if abs(dist) > band or dist == 0.0:
                continue
            side = 1 if dist > 0 else -1
            entry = p * (1 + side * front)
            # alvos: níveis ativos do lado oposto
            t1 = 0.0; t2 = 0.0; d1 = 1e9; nlev = 0
            for b in range(na):
                r = act[b]
                if r == q or expire[r] <= i or state[r] == 3:
                    continue
                dd = side * (price[r] - entry) / entry
                if dd >= tp_min and dd <= tp1_max:
                    nlev += 1
                    if dd < d1:
                        d1 = dd; t1 = price[r]
            touches[q] += 1
            if t1 == 0.0:
                away[q] = False
                continue
            d2 = 1e9
            for b in range(na):
                r = act[b]
                if r == q or expire[r] <= i or state[r] == 3:
                    continue
                dd = side * (price[r] - t1) / entry
                if dd >= tp_min and side * (price[r] - entry) / entry <= tp2_max and dd < d2:
                    d2 = dd; t2 = price[r]
            if t2 == 0.0:
                t2 = t1 + (t1 - entry)
                if side * (t2 - entry) / entry > tp2_max:
                    t2 = entry * (1 + side * tp2_max)
            # procurar execução ou cancelamento
            fill = -1; end = min(n, i + 1 + life)
            for j in range(i + 1, end):
                if side == 1:
                    if l[j] < entry:
                        fill = j; break
                    if h[j] >= t1:
                        end = j + 1; break
                else:
                    if h[j] > entry:
                        fill = j; break
                    if l[j] <= t1:
                        end = j + 1; break
            if nc < cap:
                C_lv[nc] = q; C_side[nc] = side; C_arm[nc] = i; C_fill[nc] = fill; C_entry[nc] = entry
                C_tp1[nc] = t1; C_tp2[nc] = t2; C_lvp[nc] = p; C_str[nc] = strength[q]; C_src[nc] = src[q]
                C_age[nc] = i - born[q]; C_touch[nc] = touches[q]; C_nlev[nc] = nlev
                nc += 1
            if fill >= 0:
                state[q] = 2                      # nível gasto: sem reentrada
            else:
                state[q] = 1; busy[q] = end; away[q] = False
    return (C_lv[:nc], C_side[:nc], C_arm[:nc], C_fill[:nc], C_entry[:nc], C_tp1[:nc], C_tp2[:nc], C_lvp[:nc],
            C_str[:nc], C_src[:nc], C_age[:nc], C_touch[:nc], C_nlev[:nc])


@njit(cache=True)
def simulate(o, h, l, c, fill, side, entry, lvp, tp1, tp2, buf, be_mode, hold, maker, taker, slip_stop, slip_time, fee_in):
    """Um trade executado em `fill`. Devolve (pnl líquido em fração do valor da posição, R, desfecho, duração).
    fee_in: comissão de entrada (maker na ordem limite, taker a mercado).
    desfecho: 0 stop total, 1 TP1 e depois stop na entrada, 2 TP1+TP2, 3 tempo, 4 TP1 e tempo."""
    n = len(c)
    stop = lvp * (1 - side * buf)
    R = side * (entry - stop) / entry + fee_in + taker + slip_stop
    pnl = -fee_in
    rem = 1.0
    hit1 = False
    be = False
    # vela da execução: só o stop
    if (side == 1 and l[fill] <= stop) or (side == -1 and h[fill] >= stop):
        pnl += side * (stop - entry) / entry - taker - slip_stop
        return pnl, R, 0, 0
    end = min(n - 1, fill + hold)
    half = entry + 0.5 * (tp1 - entry)
    for k in range(fill + 1, end + 1):
        # gap além do stop
        if (side == 1 and o[k] <= stop) or (side == -1 and o[k] >= stop):
            pnl += rem * (side * (o[k] - entry) / entry - taker - slip_stop)
            return pnl, R, 1 if hit1 else 0, k - fill
        if (side == 1 and l[k] <= stop) or (side == -1 and h[k] >= stop):
            pnl += rem * (side * (stop - entry) / entry - taker - slip_stop)
            return pnl, R, 1 if hit1 else 0, k - fill
        if not hit1 and ((side == 1 and h[k] >= tp1) or (side == -1 and l[k] <= tp1)):
            pnl += 0.5 * (side * (tp1 - entry) / entry - maker)
            rem = 0.5; hit1 = True
            if side * (stop - entry) < 0:
                stop = entry
        if hit1 and ((side == 1 and h[k] >= tp2) or (side == -1 and l[k] <= tp2)):
            pnl += 0.5 * (side * (tp2 - entry) / entry - maker)
            return pnl, R, 2, k - fill
        if be_mode == 1 and not be and not hit1 and ((side == 1 and h[k] >= half) or (side == -1 and l[k] <= half)):
            be = True
            stop = entry
    pnl += rem * (side * (c[end] - entry) / entry - taker - slip_time)
    return pnl, R, 4 if hit1 else 3, end - fill


def candidates(d, lv):
    o, h, l, c = (d[k].to_numpy() for k in 'ohlc')
    r = _engine(o, h, l, c, lv.price.to_numpy(np.float64), lv.known.to_numpy(np.int64), lv.src.to_numpy(np.int64),
                LV_DAYS * 1440, BAND, AWAY, FRONT, LIFE, MERGE, TP_MIN, TP1_MAX, TP2_MAX)
    cols = ['lv', 'side', 'arm', 'fill', 'entry', 'tp1', 'tp2', 'lvp', 'strength', 'src', 'age', 'touch', 'nlev']
    cd = pd.DataFrame(dict(zip(cols, r)))
    for bi, b in enumerate(BUFS):
        for m in BE_MODES:
            res = np.full((len(cd), 4), np.nan)
            for k in np.where(cd.fill.to_numpy() >= 0)[0]:
                rr = cd.iloc[k]
                res[k] = simulate(o, h, l, c, int(rr.fill), int(rr.side), rr.entry, rr.lvp, rr.tp1, rr.tp2, b, m,
                                  HOLD, MAKER, TAKER, SLIP_STOP, SLIP_TIME, MAKER)
            cd[f'pnl_{bi}{m}'] = res[:, 0]; cd[f'R_{bi}{m}'] = res[:, 1]
            cd[f'out_{bi}{m}'] = res[:, 2]; cd[f'dur_{bi}{m}'] = res[:, 3]
            cd[f'r_{bi}{m}'] = res[:, 0] / res[:, 1]
    cd['t_arm'] = d.t.to_numpy()[cd.arm.to_numpy()]
    return cd


def shifted(lv, seed=5):
    rng = np.random.default_rng(seed)
    s = lv.copy()
    s['price'] = s.price * (1 + rng.choice([-1, 1], len(s)) * rng.uniform(0.004, 0.012, len(s)))
    return s
