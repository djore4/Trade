"""backtest/react/react.py — estudo v4: reação no nível (regras em docs/estudo-reacao-nivel-btc.md).

Níveis do tempo maior (1 h, 4 h, diário, dia/semana anteriores) como SÍTIO; OI, fluxo agressor e livro como o QUÊ.
Pontos de decisão a cada fecho de 3/5 min nos 60 min após o toque; entrada a mercado no minuto seguinte;
stop atrás do extremo da varridela; 8 políticas de saída (2 stops x 4 saídas) avaliadas nas mesmas entradas.
"""
import os, sys
import numpy as np, pandas as pd
from numba import njit

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from levels.engine import load_1m  # noqa: E402

MICRO = os.path.join(os.path.dirname(HERE), '.cache', 'btcmicro')
BAND, AWAY, BREAK, MERGE, LIFE_D, WINDOW = 0.0015, 0.010, 0.010, 0.0010, 14, 60
MIN_STOP = 0.0015
TAKER, MAKER, SLIP_IN, SLIP_STOP, SLIP_TIME, TP_THRU = 0.00055, 0.0002, 0.0001, 0.0002, 0.0001, 0.0001
HOLD = 1440
TF_1H, TF_4H, TF_D, TF_PD, TF_W = 1, 2, 4, 8, 16
POLICIES = [(s, e) for s in (1, 2) for e in (1, 2, 3, 4)]


# ───────────────────────── níveis ─────────────────────────
def htf_levels(d):
    s = d.set_index('t')
    out = []
    for rule, k, bit in [('1h', 3, TF_1H), ('4h', 2, TF_4H), ('1D', 2, TF_D)]:
        g = s.resample(rule, label='left', closed='left').agg({'h': 'max', 'l': 'min'}).dropna()
        h, l, idx = g.h.to_numpy(), g.l.to_numpy(), g.index
        step = pd.Timedelta(rule)
        for j in range(k, len(g) - k):
            if idx[j + k] - idx[j - k] != step * 2 * k:
                continue
            known_t = idx[j + k] + step
            if h[j] == h[j - k:j + k + 1].max():
                out.append((h[j], known_t, bit))
            if l[j] == l[j - k:j + k + 1].min():
                out.append((l[j], known_t, bit))
    g = s.resample('1D', label='left', closed='left').agg({'h': 'max', 'l': 'min'}).dropna()
    for t0, row in g.iterrows():
        out.append((row.h, t0 + pd.Timedelta(days=1), TF_PD)); out.append((row.l, t0 + pd.Timedelta(days=1), TF_PD))
    wk = s.index.tz_convert(None).to_series().dt.to_period('W-SUN')
    gw = s.groupby(wk.values).agg(h=('h', 'max'), l=('l', 'min'))
    for p, row in gw.iterrows():
        kt = p.end_time.tz_localize('UTC').ceil('D')
        out.append((row.h, kt, TF_W)); out.append((row.l, kt, TF_W))
    lv = pd.DataFrame(out, columns=['price', 'known_t', 'src'])
    lv['known_t'] = pd.to_datetime(lv.known_t, utc=True)
    lv = lv.sort_values('known_t', kind='stable').reset_index(drop=True)
    tt = d.t.astype('datetime64[ns, UTC]').astype('int64').to_numpy()
    lv['known'] = np.searchsorted(tt, lv.known_t.astype('datetime64[ns, UTC]').astype('int64').to_numpy(), side='left')
    return lv[lv.known < len(d)].reset_index(drop=True)


def shifted(lv, seed=5):
    rng = np.random.default_rng(seed)
    s = lv.copy()
    s['price'] = s.price * (1 + rng.choice([-1, 1], len(s)) * rng.uniform(0.004, 0.012, len(s)))
    return s


# ───────────────────────── eventos ─────────────────────────
@njit(cache=True)
def _events(h, l, c, lp, lk, lsrc, life, band, away_d, brk, merge, window):
    n, L = len(c), len(lp)
    price = np.zeros(L); strength = np.zeros(L, np.int64); src = np.zeros(L, np.int64)
    born = np.zeros(L, np.int64); expire = np.zeros(L, np.int64); dead = np.zeros(L, np.bool_)
    away = np.zeros(L, np.bool_); busy = np.zeros(L, np.int64); touches = np.zeros(L, np.int64)
    act = np.empty(L, np.int64); na = 0; nxt = 0
    cap = 300000
    E_lv = np.empty(cap, np.int64); E_side = np.empty(cap, np.int64); E_i = np.empty(cap, np.int64); E_p = np.empty(cap)
    E_str = np.empty(cap, np.int64); E_src = np.empty(cap, np.int64); E_age = np.empty(cap, np.int64)
    E_tch = np.empty(cap, np.int64); E_o1 = np.empty(cap); E_o2 = np.empty(cap); E_nopp = np.empty(cap, np.int64)
    ne = 0
    for i in range(n):
        while nxt < L and lk[nxt] <= i:
            p = lp[nxt]; merged = False
            for a in range(na):
                q = act[a]
                if not dead[q] and expire[q] > i and abs(price[q] - p) / p < merge:
                    strength[q] += 1; src[q] |= lsrc[nxt]; expire[q] = i + life; merged = True
                    break
            if not merged:
                price[nxt] = p; strength[nxt] = 1; src[nxt] = lsrc[nxt]; born[nxt] = i; expire[nxt] = i + life
                away[nxt] = abs(c[i] - p) / p > away_d
                act[na] = nxt; na += 1
            else:
                dead[nxt] = True
            nxt += 1
        if i % 1440 == 0:
            m = 0
            for a in range(na):
                q = act[a]
                if expire[q] > i and not dead[q]:
                    act[m] = q; m += 1
            na = m
        ci = c[i]
        for a in range(na):
            q = act[a]
            if expire[q] <= i or dead[q] or i < busy[q]:
                continue
            p = price[q]
            if not away[q]:
                if abs(ci - p) / p > away_d:
                    away[q] = True
                continue
            # toque: vindo de cima (suporte) o mínimo chega à banda; vindo de baixo (resistência) o máximo
            side = 0
            if c[i - 1] > p and l[i] <= p * (1 + band):
                side = 1
            elif c[i - 1] < p and h[i] >= p * (1 - band):
                side = -1
            if side == 0:
                continue
            touches[q] += 1
            # níveis opostos (alvos estruturais), conhecidos agora
            o1 = 0.0; o2 = 0.0; d1 = 1e9; d2 = 1e9; nopp = 0
            for b in range(na):
                r = act[b]
                if r == q or dead[r] or expire[r] <= i:
                    continue
                dd = side * (price[r] - p) / p
                if dd > 0.002 and dd < 0.08:
                    nopp += 1
                    if dd < d1:
                        d2 = d1; o2 = o1; d1 = dd; o1 = price[r]
                    elif dd < d2:
                        d2 = dd; o2 = price[r]
            if ne < cap:
                E_lv[ne] = q; E_side[ne] = side; E_i[ne] = i; E_p[ne] = p; E_str[ne] = strength[q]; E_src[ne] = src[q]
                E_age[ne] = i - born[q]; E_tch[ne] = touches[q]; E_o1[ne] = o1; E_o2[ne] = o2; E_nopp[ne] = nopp
                ne += 1
            busy[q] = i + window
            away[q] = False
    return (E_lv[:ne], E_side[:ne], E_i[:ne], E_p[:ne], E_str[:ne], E_src[:ne], E_age[:ne], E_tch[:ne],
            E_o1[:ne], E_o2[:ne], E_nopp[:ne])


@njit(cache=True)
def _decisions(o, h, l, c, minute, ev_i, ev_side, ev_p, atr1h, tf, window, brk, min_stop):
    """Pontos de decisão (fecho de vela de tf min) nos `window` min após o toque. Para no rompimento."""
    cap = len(ev_i) * (window // tf + 2)
    D_e = np.empty(cap, np.int64); D_j = np.empty(cap, np.int64); D_ext = np.empty(cap)
    D_s1 = np.empty(cap); D_s2 = np.empty(cap); D_ent = np.empty(cap)
    nd = 0; n = len(c)
    for e in range(len(ev_i)):
        i0 = ev_i[e]; side = ev_side[e]; p = ev_p[e]
        ext = l[i0] if side == 1 else h[i0]
        for j in range(i0, min(n - 2, i0 + window + 1)):
            if side == 1:
                ext = min(ext, l[j])
                if ext < p * (1 - brk):
                    break
            else:
                ext = max(ext, h[j])
                if ext > p * (1 + brk):
                    break
            if (minute[j] + 1) % tf != 0:
                continue
            ent = o[j + 1]
            a = atr1h[j]
            s1 = ext * (1 - side * 0.0010)
            s2 = ext * (1 - side * 0.5 * a)
            ok = True
            for s in (s1, s2):
                if side * (ent - s) <= 0:
                    ok = False
            if not ok:
                continue
            if side * (ent - s1) / ent < min_stop:
                s1 = ent * (1 - side * min_stop)
            if side * (ent - s2) / ent < min_stop:
                s2 = ent * (1 - side * min_stop)
            D_e[nd] = e; D_j[nd] = j; D_ext[nd] = ext; D_s1[nd] = s1; D_s2[nd] = s2; D_ent[nd] = ent
            nd += 1
    return D_e[:nd], D_j[:nd], D_ext[:nd], D_s1[:nd], D_s2[:nd], D_ent[:nd]


# ───────────────────────── simulação ─────────────────────────
@njit(cache=True)
def sim(o, h, l, c, k0, side, entry, stop, mode, o1, o2, hold, fee_in=TAKER + SLIP_IN, fee_tp=MAKER,
        fee_stop=TAKER + SLIP_STOP, fee_time=TAKER + SLIP_TIME):
    """Entrada a mercado em o[k0]. Devolve (pnl em fração da posição, R, duração em min).
    mode 1: alvo 2R; 2: 50% a 1R, stop na entrada, resto 3R; 3: 50% no 1.º nível oposto >=1R, resto no seguinte ou 3R;
    4: trailing a 1R depois de +1R; 5: sem alvo (só stop e tempo)."""
    n = len(c)
    d = side * (entry - stop)
    R = d / entry + fee_in + fee_stop
    pnl = -fee_in
    rem = 1.0
    if mode == 1:
        t1 = entry + side * 2 * d; t2 = 0.0
    elif mode == 2:
        t1 = entry + side * d; t2 = entry + side * 3 * d
    elif mode == 3:
        t1 = 0.0; t2 = 0.0
        if o1 > 0 and side * (o1 - entry) >= d:
            t1 = o1
            if o2 > 0 and side * (o2 - entry) > side * (t1 - entry):
                t2 = o2
        elif o2 > 0 and side * (o2 - entry) >= d:
            t1 = o2
        if t1 == 0.0:
            t1 = entry + side * 1.5 * d
        if t2 == 0.0:
            t2 = entry + side * max(3 * d, side * (t1 - entry) * 1.5)
    else:
        t1 = 0.0; t2 = 0.0
    hit1 = False
    best = entry
    end = min(n - 1, k0 + hold)
    for k in range(k0, end + 1):
        # stop (conta antes do alvo); gap na abertura além do stop
        if k > k0 and ((side == 1 and o[k] <= stop) or (side == -1 and o[k] >= stop)):
            pnl += rem * (side * (o[k] - entry) / entry - fee_stop)
            return pnl, R, k - k0
        if (side == 1 and l[k] <= stop) or (side == -1 and h[k] >= stop):
            pnl += rem * (side * (stop - entry) / entry - fee_stop)
            return pnl, R, k - k0
        hk = h[k] if side == 1 else l[k]
        if mode == 5:
            continue
        if mode == 4:
            if side * (hk - best) > 0:
                best = hk
            if side * (best - entry) >= d:
                ns = best - side * d
                if side * (ns - stop) > 0:
                    stop = ns
            continue
        if not hit1 and side * (hk - t1 * (1 + side * TP_THRU)) >= 0:
            if mode == 1:
                pnl += side * (t1 - entry) / entry - fee_tp
                return pnl, R, k - k0
            pnl += 0.5 * (side * (t1 - entry) / entry - fee_tp)
            rem = 0.5; hit1 = True
            if side * (entry - stop) > 0:
                stop = entry
            continue
        if hit1 and side * (hk - t2 * (1 + side * TP_THRU)) >= 0:
            pnl += 0.5 * (side * (t2 - entry) / entry - fee_tp)
            return pnl, R, k - k0
    pnl += rem * (side * (c[end] - entry) / entry - fee_time)
    return pnl, R, end - k0


@njit(cache=True)
def label_all(o, h, l, c, j, side, ent, s1, s2, o1, o2, hold):
    m = len(j)
    out = np.empty((m, 8)); dur = np.empty((m, 8))
    for r in range(m):
        col = 0
        for si in range(2):
            st = s1[r] if si == 0 else s2[r]
            for mode in range(1, 5):
                pnl, R, du = sim(o, h, l, c, j[r] + 1, side[r], ent[r], st, mode, o1[r], o2[r], hold)
                out[r, col] = pnl / R; dur[r, col] = du
                col += 1
    return out, dur


# ───────────────────────── séries por minuto ─────────────────────────
def minute_series(d):
    t = d.t
    c = d.c.to_numpy(); v = d.v.to_numpy(); tb = d.tb.to_numpy()
    s = pd.DataFrame(index=pd.DatetimeIndex(t))
    s['c'] = c
    hr = d.set_index('t').resample('1h', label='left', closed='left').agg({'h': 'max', 'l': 'min', 'c': 'last'})
    tr = pd.concat([hr.h - hr.l, (hr.h - hr.c.shift()).abs(), (hr.l - hr.c.shift()).abs()], axis=1).max(axis=1)
    atr = (tr.rolling(14).mean() / hr.c).shift(1)          # conhecido no início da hora seguinte
    atr.index = atr.index + pd.Timedelta(hours=1)
    s['atr1h'] = atr.reindex(s.index, method='ffill').to_numpy()
    for span in (60, 240, 1440, 4320):
        s[f'ema{span}'] = pd.Series(c).ewm(span=span, adjust=False).mean().to_numpy()
    for w in (60, 240, 1440, 4320):
        s[f'ret{w}'] = pd.Series(c).pct_change(w).to_numpy()
    cs = pd.Series(c)
    for w in (1440, 10080):
        lo = cs.rolling(w, min_periods=w // 2).min(); hi = cs.rolling(w, min_periods=w // 2).max()
        s[f'pos{w}'] = ((cs - lo) / (hi - lo)).to_numpy()
    r1 = pd.Series(np.log(c)).diff()
    s['vol60'] = r1.rolling(60).std().to_numpy(); s['vol1440'] = r1.rolling(1440).std().to_numpy()
    s['vavg1440'] = pd.Series(v).rolling(1440, min_periods=600).mean().to_numpy()
    s['delta'] = 2 * tb - v
    s['cum_delta'] = np.cumsum(np.nan_to_num(s['delta'].to_numpy()))
    s['cum_v'] = np.cumsum(np.nan_to_num(v))
    # OI e rácios (5 min, já com atraso de conhecimento)
    mt = pd.read_parquet(os.path.join(MICRO, 'metrics.parquet'))
    mt = mt[~mt.index.duplicated()].sort_index()
    m1 = mt.reindex(s.index, method='ffill', tolerance=pd.Timedelta(minutes=15))
    for k in ('oi', 'ls_top', 'ls_acc', 'taker_ls'):
        s[k] = m1[k].to_numpy()
    oi = pd.Series(s['oi'].to_numpy())
    s['oi_z7d'] = ((oi - oi.rolling(10080, min_periods=3000).mean()) / oi.rolling(10080, min_periods=3000).std()).to_numpy()
    s['oi_d5'] = oi.pct_change(5).to_numpy()
    s['oi_min5_60'] = pd.Series(s['oi_d5']).rolling(60, min_periods=10).min().to_numpy()
    s['oi_max5_60'] = pd.Series(s['oi_d5']).rolling(60, min_periods=10).max().to_numpy()
    # livro
    bk = pd.read_parquet(os.path.join(MICRO, 'book1m.parquet'))
    b1 = bk.reindex(s.index, method='ffill', tolerance=pd.Timedelta(minutes=5))
    for k in bk.columns:
        s[k] = b1[k].to_numpy()
    dep = pd.Series((s['b-1'] + s['b+1']).to_numpy())
    s['dep1_rel'] = (dep / dep.rolling(10080, min_periods=3000).mean()).to_numpy()
    s['minute'] = (t.dt.hour * 60 + t.dt.minute).to_numpy()
    s['hour'] = t.dt.hour.to_numpy(); s['dow'] = t.dt.dayofweek.to_numpy()
    return s


def win_delta(S, a, b):
    """fluxo normalizado entre os índices a..b (inclusive)."""
    cd, cv = S['cum_delta'].to_numpy(), S['cum_v'].to_numpy()
    a = np.clip(a, 1, len(cd) - 1)
    dv = cv[b] - cv[a - 1]
    return np.where(dv > 0, (cd[b] - cd[a - 1]) / np.where(dv > 0, dv, 1), np.nan)


FLOW_PREFIX = ('fl_', 'oi_', 'ls_', 'tk_', 'bk_')


def build(d, lv, S, tf):
    o, h, l, c = (d[k].to_numpy() for k in 'ohlc')
    ev = _events(h, l, c, lv.price.to_numpy(np.float64), lv.known.to_numpy(np.int64), lv.src.to_numpy(np.int64),
                 LIFE_D * 1440, BAND, AWAY, BREAK, MERGE, WINDOW)
    E = pd.DataFrame(dict(zip(['lv', 'side', 'i0', 'p', 'str', 'src', 'age', 'tch', 'o1', 'o2', 'nopp'], ev)))
    E = E[E.i0 > 10080].reset_index(drop=True)
    De, Dj, Dx, D1, D2, Dn = _decisions(o, h, l, c, S['minute'].to_numpy(np.int64), E.i0.to_numpy(np.int64),
                                        E.side.to_numpy(np.int64), E.p.to_numpy(np.float64),
                                        np.nan_to_num(S['atr1h'].to_numpy(), nan=0.01), tf, WINDOW, BREAK, MIN_STOP)
    X = pd.DataFrame({'ev': De, 'j': Dj, 'ext': Dx, 's1': D1, 's2': D2, 'ent': Dn})
    X = X.join(E, on='ev')
    j = X.j.to_numpy(); i0 = X.i0.to_numpy(); sd = X.side.to_numpy().astype(float); p = X.p.to_numpy()
    cj = c[j]; atr = S['atr1h'].to_numpy()[j]
    F = pd.DataFrame(index=X.index)
    # sítio
    for bit, nm in [(TF_1H, '1h'), (TF_4H, '4h'), (TF_D, 'd'), (TF_PD, 'pd'), (TF_W, 'w')]:
        F[f'lv_{nm}'] = ((X.src.to_numpy() & bit) > 0).astype(float)
    F['lv_str'] = X['str']; F['lv_age_h'] = X.age / 60; F['lv_touch'] = X.tch; F['lv_nopp'] = X.nopp
    F['loc_dist'] = sd * (cj - p) / p / atr
    F['loc_sweep'] = sd * (p - X.ext.to_numpy()) / p / atr
    F['loc_min'] = j - i0
    F['loc_stop1'] = sd * (X.ent - X.s1) / X.ent / atr
    F['loc_stop2'] = sd * (X.ent - X.s2) / X.ent / atr
    room = np.where(X.o1 > 0, sd * (X.o1 - X.ent) / X.ent, np.nan)
    F['loc_room_atr'] = room / atr
    F['loc_room_r1'] = room / (sd * (X.ent - X.s1) / X.ent)
    F['loc_atr'] = atr
    # contexto multi-timeframe
    for span in (60, 240, 1440, 4320):
        F[f'ctx_ema{span}'] = sd * (cj / S[f'ema{span}'].to_numpy()[j] - 1) / atr
    for w in (60, 240, 1440, 4320):
        F[f'ctx_ret{w}'] = sd * S[f'ret{w}'].to_numpy()[j] / atr
    for w in (1440, 10080):
        pos = S[f'pos{w}'].to_numpy()[j]
        F[f'ctx_pos{w}'] = np.where(sd > 0, pos, 1 - pos)
    F['ctx_volr'] = S['vol60'].to_numpy()[j] / S['vol1440'].to_numpy()[j]
    # fluxo
    F['fl_appr60'] = sd * win_delta(S, i0 - 60, i0 - 1)
    F['fl_since'] = sd * win_delta(S, i0, j)
    for w in (3, 5, 15):
        F[f'fl_last{w}'] = sd * win_delta(S, j - w + 1, j)
    cv = S['cum_v'].to_numpy()
    F['fl_vsurge15'] = (cv[j] - cv[j - 15]) / 15 / S['vavg1440'].to_numpy()[j]
    F['fl_vsince'] = (cv[j] - cv[np.maximum(i0 - 1, 0)]) / np.maximum(j - i0 + 1, 1) / S['vavg1440'].to_numpy()[j]
    F['fl_absorb'] = (sd * (cj - c[i0 - 1]) / c[i0 - 1] / atr) - F['fl_since'] * 2   # preço desde o toque face ao fluxo
    # OI
    oi = S['oi'].to_numpy()
    F['oi_appr60'] = oi[i0] / oi[i0 - 60] - 1
    F['oi_appr240'] = oi[i0] / oi[i0 - 240] - 1
    F['oi_since'] = oi[j] / oi[i0] - 1
    F['oi_15'] = oi[j] / oi[j - 15] - 1
    F['oi_60'] = oi[j] / oi[j - 60] - 1
    F['oi_z7d'] = S['oi_z7d'].to_numpy()[j]
    F['oi_flush'] = S['oi_min5_60'].to_numpy()[j]
    F['oi_spike'] = S['oi_max5_60'].to_numpy()[j]
    appr_ret = sd * (c[i0] / c[i0 - 60] - 1)
    F['oi_quad'] = (appr_ret > 0) * 2 + (F['oi_appr60'].to_numpy() > 0)   # 0: preço contra + OI a cair (flush)…
    for k in ('ls_top', 'ls_acc'):
        a = S[k].to_numpy()
        F[f'ls_{k[3:]}'] = sd * np.log(a[j])
        F[f'ls_{k[3:]}_d60'] = sd * (np.log(a[j]) - np.log(a[j - 60]))
    F['tk_ls'] = sd * np.log(S['taker_ls'].to_numpy()[j])
    # livro (lado do nível = bid para long)
    bid1, ask1 = S['b-1'].to_numpy(), S['b+1'].to_numpy()
    for k in (1, 2, 5):
        bb, aa = S[f'b-{k}'].to_numpy()[j], S[f'b+{k}'].to_numpy()[j]
        F[f'bk_imb{k}'] = sd * (bb - aa) / (bb + aa)
    lvl_side_j = np.where(sd > 0, bid1[j], ask1[j]); lvl_side_0 = np.where(sd > 0, bid1[i0], ask1[i0])
    F['bk_deplete'] = lvl_side_j / lvl_side_0 - 1
    F['bk_dep_rel'] = S['dep1_rel'].to_numpy()[j]
    # tempo
    hr = S['hour'].to_numpy()[j]
    F['tm_hs'] = np.sin(2 * np.pi * hr / 24); F['tm_hc'] = np.cos(2 * np.pi * hr / 24); F['tm_dow'] = S['dow'].to_numpy()[j]
    F = F.replace([np.inf, -np.inf], np.nan).astype('float32')
    Y, DUR = label_all(o, h, l, c, j, X.side.to_numpy(np.int64), X.ent.to_numpy(), X.s1.to_numpy(), X.s2.to_numpy(),
                       X.o1.to_numpy(), X.o2.to_numpy(), HOLD)
    X['t'] = d.t.to_numpy()[j]
    for k, (si, ei) in enumerate(POLICIES):
        X[f'y{si}{ei}'] = Y[:, k]; X[f'dur{si}{ei}'] = DUR[:, k]
    X['fwd60'] = sd * (c[np.minimum(j + 61, len(c) - 1)] / X.ent - 1)
    X['fwd240'] = sd * (c[np.minimum(j + 241, len(c) - 1)] / X.ent - 1)
    return X, F
