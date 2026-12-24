"""backtest/zones/engine.py — estratégia v6 «zonas e liquidez» (regras em docs/estrategia-zonas-v6.md).

Por moeda, em velas de 1 h:
- zonas: pivots (fractal de 2) em 4H, diário e semanal; retângulo entre o extremo do pavio e o corpo;
- gatilho A (sweep e recuperação) e B (quebra e reteste), sempre com fecho de vela;
- stop atrás do extremo + folga x ATR(1 h); alvo na zona oposta mais próxima, só se pagar >= MIN_RR já com custos;
- simulação conservadora em 1 h (stop antes do alvo na mesma vela).
A carteira (1% por trade, 2 entradas/dia, 3 posições, zona morre com 2 perdas) aplica-se depois, em portfolio().
"""
import glob, io, os, zipfile, heapq
import numpy as np, pandas as pd
from numba import njit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BN = os.path.join(ROOT, '.cache', 'bn')

TAKER, MAKER, SLIP, TP_THRU, FUND_8H = 0.00055, 0.0002, 0.0002, 0.0001, 0.0001
FEE_IN = TAKER + SLIP
FEE_STOP = TAKER + SLIP
LIFE = 60 * 24            # 60 dias em velas de 1 h
RETEST = 48               # horas para o reteste depois da quebra
HOLD = 7 * 24             # saída por tempo
MIN_RR = 3.0
COOL = 24                 # horas de pausa de uma zona depois de um gatilho
BAR_H = 1                 # horas por vela do gatilho (1 = v6.0; 4 = v6.1)
ZONE_BITS = 7             # que TFs de zona contam (bits TF_4H|TF_D|TF_W)
CONFIRM = 0               # 1 = espera que a vela seguinte feche a favor (v6.2)


def nb(hours):
    return max(1, int(round(hours / BAR_H)))


def to_bars(d, bh):
    """Agrega a grelha de 1 h em velas de bh horas (alinhadas a 00:00 UTC)."""
    if bh == 1:
        return d
    g = d.set_index('t').resample(f'{bh}h', label='left', closed='left').agg(
        {'o': 'first', 'h': 'max', 'l': 'min', 'c': 'last', 'v': 'sum', 'qv': 'sum', 'tb': 'sum'})
    bad = d.set_index('t').c.resample(f'{bh}h').count() < bh
    g.loc[bad.reindex(g.index).fillna(True).to_numpy(), ['o', 'h', 'l', 'c']] = np.nan
    return g.rename_axis('t').reset_index()
LIQ_MIN = 20e6            # mediana do volume diário dos 30 dias anteriores (USD)
TF_4H, TF_D, TF_W = 1, 2, 4


# ───────────────────────── dados ─────────────────────────
def symbols(min_months=12):
    fs = glob.glob(os.path.join(BN, 'monthly_klines_*_1h_*.zip'))
    cnt = {}
    for f in fs:
        s = os.path.basename(f).split('_')[2]
        cnt[s] = cnt.get(s, 0) + 1
    return sorted(s for s, n in cnt.items() if n >= min_months and s.endswith('USDT'))


def load(sym):
    parts = []
    for f in sorted(glob.glob(os.path.join(BN, f'monthly_klines_{sym}_1h_*.zip'))):
        try:
            z = zipfile.ZipFile(f); raw = z.read(z.namelist()[0])
        except Exception:
            continue
        d = pd.read_csv(io.BytesIO(raw), header=0 if not raw[:1].isdigit() else None)
        d = d.iloc[:, [0, 1, 2, 3, 4, 5, 7, 9]]
        d.columns = ['t', 'o', 'h', 'l', 'c', 'v', 'qv', 'tb']
        parts.append(d)
    if not parts:
        return None
    d = pd.concat(parts)
    t = d.t.astype('int64'); t = np.where(t > 1e14, t // 1000, t)
    d['t'] = pd.to_datetime(t, unit='ms', utc=True)
    d = d.drop_duplicates('t').sort_values('t').reset_index(drop=True)
    d = d.astype({k: 'float64' for k in ['o', 'h', 'l', 'c', 'v', 'qv', 'tb']})
    # grelha horária completa (falhas ficam NaN e não geram sinais)
    idx = pd.date_range(d.t.iloc[0], d.t.iloc[-1], freq='1h')
    return d.set_index('t').reindex(idx).rename_axis('t').reset_index()


def zones_of(d):
    """Lista (lo, hi, conhecida_em_indice_1h, tf_bit)."""
    s = d.set_index('t')
    out = []
    for rule, bit in (('4h', TF_4H), ('1D', TF_D), ('W-MON', TF_W)):
        if rule == 'W-MON':
            g = s.resample('W-MON', label='left', closed='left').agg({'o': 'first', 'h': 'max', 'l': 'min', 'c': 'last'}).dropna()
            step = pd.Timedelta(days=7)
        else:
            g = s.resample(rule, label='left', closed='left').agg({'o': 'first', 'h': 'max', 'l': 'min', 'c': 'last'}).dropna()
            step = pd.Timedelta(rule)
        h, l, o, c, idx = g.h.to_numpy(), g.l.to_numpy(), g.o.to_numpy(), g.c.to_numpy(), g.index
        for j in range(2, len(g) - 2):
            known = idx[j + 2] + step
            if h[j] == h[j - 2:j + 3].max():
                out.append((max(o[j], c[j]), h[j], known, bit, False))
            if l[j] == l[j - 2:j + 3].min():
                out.append((l[j], min(o[j], c[j]), known, bit, True))
    z = pd.DataFrame(out, columns=['lo', 'hi', 'known_t', 'tf', 'wick_low'])
    z = z[z.hi > z.lo].sort_values('known_t', kind='stable').reset_index(drop=True)
    # largura máxima = 1 ATR diário (conhecido na altura); zonas largas são afinadas do lado do pavio
    g = s.resample('1D').agg({'h': 'max', 'l': 'min', 'c': 'last'}).dropna()
    tr = pd.concat([g.h - g.l, (g.h - g.c.shift()).abs(), (g.l - g.c.shift()).abs()], axis=1).max(axis=1)
    datr = (tr.rolling(14, min_periods=7).mean()).shift(1)
    cap = datr.reindex(z.known_t.dt.floor('D')).to_numpy()
    cap = np.where(np.isfinite(cap), cap, (z.hi - z.lo).to_numpy())
    z['cap'] = cap
    w = (z.hi - z.lo).to_numpy()
    wide = w > cap
    is_low = z.pop('wick_low').to_numpy() if 'wick_low' in z else None
    if is_low is not None:
        z.loc[wide & is_low, 'hi'] = z.lo[wide & is_low] + cap[wide & is_low]
        z.loc[wide & ~is_low, 'lo'] = z.hi[wide & ~is_low] - cap[wide & ~is_low]
    tt = d.t.astype('datetime64[ns, UTC]').astype('int64').to_numpy()
    z['known'] = np.searchsorted(tt, z.known_t.astype('datetime64[ns, UTC]').astype('int64').to_numpy(), side='left')
    return z[z.known < len(d)].reset_index(drop=True)


def features(d):
    h, l, c, v, tb = (d[k].to_numpy() for k in ('h', 'l', 'c', 'v', 'tb'))
    pc = np.concatenate([[np.nan], c[:-1]])
    tr = np.nanmax(np.vstack([h - l, np.abs(h - pc), np.abs(l - pc)]), axis=0)
    atr = pd.Series(tr / c).rolling(14, min_periods=10).mean().to_numpy()
    W = nb(720)
    dn = (2 * tb - v) / np.where(v > 0, v, np.nan)
    s = pd.Series(dn)
    q20 = s.rolling(W, min_periods=W * 2 // 5).quantile(0.2).shift(1).to_numpy()
    q80 = s.rolling(W, min_periods=W * 2 // 5).quantile(0.8).shift(1).to_numpy()
    # viés diário: fecho do dia anterior vs média de 50 dias
    dd = d.set_index('t').c.resample('1D').last()
    bias = np.sign(dd - dd.ewm(span=50, adjust=False).mean()).shift(1)
    b1 = bias.reindex(d.t.dt.floor('D')).to_numpy()
    # liquidez: mediana do volume diário dos 30 dias anteriores
    qd = d.set_index('t').qv.resample('1D').sum(min_count=max(1, 12 // BAR_H))
    liq = qd.rolling(30, min_periods=20).median().shift(1).reindex(d.t.dt.floor('D')).to_numpy()
    return atr, dn, q20, q80, b1, liq


# ───────────────────────── gatilhos ─────────────────────────
@njit(cache=True)
def _candidates(o, h, l, c, zlo, zhi, zk, ztf, zcap, life, retest, cool):
    """Percorre as velas com as zonas ativas; devolve gatilhos (i, lado, tipo, zona, extremo)."""
    n, Z = len(c), len(zlo)
    lo = np.empty(Z); hi = np.empty(Z); tf = np.zeros(Z, np.int64); exp = np.zeros(Z, np.int64); dead = np.zeros(Z, np.bool_)
    quiet = np.zeros(Z, np.int64)
    brk_up = np.full(Z, -1, np.int64); brk_dn = np.full(Z, -1, np.int64)
    act = np.empty(Z, np.int64); na = 0; nxt = 0
    cap = 200000
    I = np.empty(cap, np.int64); S = np.empty(cap, np.int64); T = np.empty(cap, np.int64); ZZ = np.empty(cap, np.int64)
    X = np.empty(cap); nc = 0
    TG = np.zeros(cap); ED = np.zeros(cap); TFS = np.zeros(cap, np.int64); ZL = np.zeros(cap); ZH = np.zeros(cap)
    for i in range(1, n):
        while nxt < Z and zk[nxt] <= i:
            a, b = zlo[nxt], zhi[nxt]
            merged = False
            for k in range(na):
                q = act[k]
                if not dead[q] and exp[q] > i and a <= hi[q] and b >= lo[q] and max(hi[q], b) - min(lo[q], a) <= zcap[nxt]:
                    lo[q] = min(lo[q], a); hi[q] = max(hi[q], b); tf[q] |= ztf[nxt]; exp[q] = i + life
                    merged = True
                    break
            if not merged:
                lo[nxt] = a; hi[nxt] = b; tf[nxt] = ztf[nxt]; exp[nxt] = i + life
                act[na] = nxt; na += 1
            else:
                dead[nxt] = True
            nxt += 1
        if i % 500 == 0:
            m = 0
            for k in range(na):
                q = act[k]
                if exp[q] > i and not dead[q]:
                    act[m] = q; m += 1
            na = m
        if c[i] != c[i] or c[i - 1] != c[i - 1]:
            continue
        nb0 = nc
        for k in range(na):
            q = act[k]
            if exp[q] <= i or dead[q]:
                continue
            a, b = lo[q], hi[q]
            ok = i >= quiet[q]
            n0 = nc
            # A: sweep e recuperação
            if ok and c[i - 1] >= a and l[i] < a and c[i] > a and nc < cap:
                I[nc] = i; S[nc] = 1; T[nc] = 0; ZZ[nc] = q; X[nc] = l[i]; nc += 1
            if ok and c[i - 1] <= b and h[i] > b and c[i] < b and nc < cap:
                I[nc] = i; S[nc] = -1; T[nc] = 0; ZZ[nc] = q; X[nc] = h[i]; nc += 1
            # B: quebra e reteste (as quebras registam-se sempre; o reteste só gera sinal fora da pausa)
            if c[i - 1] <= b and c[i] > b:
                brk_up[q] = i
            elif brk_up[q] >= 0 and i - brk_up[q] <= retest and i > brk_up[q] and l[i] <= b and c[i] > b:
                if ok and nc < cap:
                    I[nc] = i; S[nc] = 1; T[nc] = 1; ZZ[nc] = q; X[nc] = l[i]; nc += 1
                brk_up[q] = -1
            if c[i - 1] >= a and c[i] < a:
                brk_dn[q] = i
            elif brk_dn[q] >= 0 and i - brk_dn[q] <= retest and i > brk_dn[q] and h[i] >= a and c[i] < a:
                if ok and nc < cap:
                    I[nc] = i; S[nc] = -1; T[nc] = 1; ZZ[nc] = q; X[nc] = h[i]; nc += 1
                brk_dn[q] = -1
            if brk_up[q] >= 0 and i - brk_up[q] > retest:
                brk_up[q] = -1
            if brk_dn[q] >= 0 and i - brk_dn[q] > retest:
                brk_dn[q] = -1
            if nc > n0:
                quiet[q] = i + cool
        # fotografia no momento do gatilho: borda, TF e limites da zona; alvo = borda mais próxima de outra zona ativa
        for j in range(nb0, nc):
            q = ZZ[j]; sd = S[j]
            ZL[j] = lo[q]; ZH[j] = hi[q]; TFS[j] = tf[q]
            if T[j] == 0:
                ED[j] = lo[q] if sd == 1 else hi[q]
            else:
                ED[j] = hi[q] if sd == 1 else lo[q]
            best = 0.0; bd = 1e18
            for k in range(na):
                r = act[k]
                if r == q or dead[r] or exp[r] <= i:
                    continue
                e = lo[r] if sd == 1 else hi[r]
                dd = sd * (e - c[i])
                if dd > 0 and dd < bd:
                    bd = dd; best = e
            TG[j] = best
    return I[:nc], S[:nc], T[:nc], ZZ[:nc], X[:nc], TG[:nc], ED[:nc], TFS[:nc], ZL[:nc], ZH[:nc]


@njit(cache=True)
def simulate(o, h, l, c, k0, side, entry, stop, tgt, be, hold, fbar):
    """Entrada a mercado em o[k0]. Devolve (pnl em fração da posição, R em fração, barras, desfecho, mfe_R, mae_R).
    desfecho: 0 stop, 1 alvo, 2 tempo, 3 stop na entrada."""
    n = len(c)
    d = side * (entry - stop)
    R = d / entry + FEE_IN + FEE_STOP
    half = entry + 0.5 * (tgt - entry)
    moved = False
    best = 0.0; worst = 0.0
    end = min(n - 1, k0 + hold)
    for k in range(k0, end + 1):
        if c[k] != c[k]:
            continue
        fund = fbar * (k - k0 + 1)
        if k > k0 and ((side == 1 and o[k] <= stop) or (side == -1 and o[k] >= stop)):
            pnl = side * (o[k] - entry) / entry - FEE_IN - FEE_STOP - fund
            return pnl, R, k - k0, 3 if moved else 0, best / d * entry, worst / d * entry
        lo_ = l[k] if side == 1 else h[k]
        hi_ = h[k] if side == 1 else l[k]
        worst = min(worst, side * (lo_ - entry) / entry);
        if (side == 1 and l[k] <= stop) or (side == -1 and h[k] >= stop):
            pnl = side * (stop - entry) / entry - FEE_IN - FEE_STOP - fund
            return pnl, R, k - k0, 3 if moved else 0, best / d * entry, worst / d * entry
        best = max(best, side * (hi_ - entry) / entry)
        if side * (hi_ - tgt * (1 + side * TP_THRU)) >= 0:
            pnl = side * (tgt - entry) / entry - FEE_IN - MAKER - fund
            return pnl, R, k - k0, 1, best / d * entry, worst / d * entry
        if be and not moved and side * (hi_ - half) >= 0:
            moved = True; stop = entry
    k = end
    while k > k0 and c[k] != c[k]:
        k -= 1
    pnl = side * (c[k] - entry) / entry - FEE_IN - FEE_STOP - fbar * (end - k0 + 1)
    return pnl, R, end - k0, 2, best / d * entry, worst / d * entry


def candidates(sym, d=None):
    """Todos os gatilhos de uma moeda, com variáveis de contexto. Sem simulação."""
    d = load(sym) if d is None else d
    if d is not None:
        d = to_bars(d, BAR_H)
    if d is None or len(d) < nb(24 * 120):
        return None, None
    z = zones_of(d)
    z = z[(z.tf & ZONE_BITS) > 0].reset_index(drop=True)
    if len(z) == 0:
        return None, None
    o, h, l, c = (d[k].to_numpy() for k in 'ohlc')
    I, S, T, ZZ, X, TG, ED, TFS, ZLs, ZHs = _candidates(o, h, l, c, z.lo.to_numpy(), z.hi.to_numpy(), z.known.to_numpy(np.int64),
                                                   z.tf.to_numpy(np.int64), z.cap.to_numpy(), nb(LIFE), nb(RETEST), nb(COOL))
    atr, dn, q20, q80, bias, liq = features(d)
    C = pd.DataFrame({'i': I, 'side': S, 'trig': T, 'zone': ZZ, 'ext': X, 'tgt': TG, 'edge': ED, 'ztf': TFS, 'zlo': ZLs, 'zhi': ZHs})
    C = C[C.i < len(d) - 3].reset_index(drop=True)
    if CONFIRM:
        # v6.2: a vela seguinte tem de fechar a favor; o extremo passa a ser o das duas velas
        j = C.i.to_numpy() + 1
        ok = C.side.to_numpy() * (c[j] - c[j - 1]) > 0
        C['ext'] = np.where(C.side > 0, np.minimum(C.ext, l[j]), np.maximum(C.ext, h[j]))
        C['i'] = j
        C = C[ok].reset_index(drop=True)
    C['sym'] = sym
    C['t'] = d.t.to_numpy()[C.i + 1]                     # hora da entrada
    C['entry'] = o[C.i + 1]
    C['atr'] = atr[C.i]; C['bias'] = bias[C.i]; C['liq'] = liq[C.i]
    rng = h[C.i] - l[C.i]
    pos = np.where(rng > 0, (c[C.i] - l[C.i]) / np.where(rng > 0, rng, 1), 0.5)
    C['absorb'] = np.where(C.side > 0, (dn[C.i] <= q20[C.i]) & (pos >= 0.5), (dn[C.i] >= q80[C.i]) & (pos <= 0.5))
    C = C[np.isfinite(C.entry) & np.isfinite(C.atr) & (C.tgt > 0)].reset_index(drop=True)
    return C, d


def evaluate(C, d, buf, be, rnd_seed=None):
    """Simula cada candidato com folga `buf` (x ATR) e saída `be`; aplica o filtro de 3R já com custos.
    Com rnd_seed, acrescenta r_rnd: a mesma entrada com o lado sorteado, stop à mesma distância e alvo ao mesmo múltiplo."""
    o, h, l, c = (d[k].to_numpy() for k in 'ohlc')
    out = np.full((len(C), 9), np.nan)
    rng = np.random.default_rng(rnd_seed) if rnd_seed is not None else None
    for r, x in enumerate(C.itertuples()):
        stop = x.ext * (1 - x.side * buf * x.atr)
        if x.side * (x.entry - stop) <= 0:
            continue
        risk = x.side * (x.entry - stop) / x.entry + FEE_IN + FEE_STOP
        rew = x.side * (x.tgt - x.entry) / x.entry - FEE_IN - MAKER
        if rew / risk < MIN_RR:
            continue
        fb = FUND_8H * BAR_H / 8.0
        pnl, R, bars, ex, mfe, mae = simulate(o, h, l, c, x.i + 1, x.side, x.entry, stop, x.tgt, be, nb(HOLD), fb)
        cost = FEE_IN + (MAKER if ex == 1 else FEE_STOP) + fb * (bars + 1)
        rr_ = np.nan
        if rng is not None:
            s2 = 1 if rng.random() < 0.5 else -1
            dist = abs(x.entry - stop); st2 = x.entry - s2 * dist; tg2 = x.entry + s2 * abs(x.tgt - x.entry)
            p2, R2, *_ = simulate(o, h, l, c, x.i + 1, s2, x.entry, st2, tg2, be, nb(HOLD), fb)
            rr_ = p2 / R2
        out[r] = (pnl / R, (pnl + cost) / R, bars, ex, mfe, mae, risk, rew / risk, rr_)
    E = C.copy()
    E[['r', 'gross', 'bars', 'exit', 'mfe', 'mae', 'risk', 'rr', 'r_rnd']] = out
    return E[np.isfinite(E.r)].reset_index(drop=True)


def portfolio(E, max_open=3, max_day=2, zone_losses=2, risk=0.01):
    """Aplica as regras de carteira por ordem cronológica. Devolve os trades aceites e a curva de capital."""
    E = E.sort_values(['t', 'sym']).reset_index(drop=True)
    tn = E.t.dt.tz_convert(None).astype('datetime64[ns]').astype('int64').to_numpy()
    en = tn + E.bars.to_numpy().astype('int64') * BAR_H * 3600 * 10**9
    sy = E.sym.to_numpy(); zo = E.zone.to_numpy(); rr = E.r.to_numpy()
    heap = []; open_sym = set(); zl = {}; day = None; nday = 0; keep = []
    eq = 1.0; curve = []
    for k in range(len(E)):
        now = tn[k]
        while heap and heap[0][0] <= now:
            _, kk = heapq.heappop(heap)
            open_sym.discard(sy[kk])
            if rr[kk] < 0:
                key = (sy[kk], zo[kk]); zl[key] = zl.get(key, 0) + 1
            eq *= 1 + risk * rr[kk]; curve.append((en[kk], eq))
        dd = now // (86400 * 10**9)
        if dd != day:
            day, nday = dd, 0
        if len(open_sym) >= max_open or nday >= max_day or sy[k] in open_sym or zl.get((sy[k], zo[k]), 0) >= zone_losses:
            continue
        keep.append(k); open_sym.add(sy[k]); nday += 1
        heapq.heappush(heap, (en[k], k))
    while heap:
        _, kk = heapq.heappop(heap); eq *= 1 + risk * rr[kk]; curve.append((en[kk], eq))
    return E.iloc[keep].reset_index(drop=True), curve
