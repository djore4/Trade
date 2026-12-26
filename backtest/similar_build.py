"""
similar_build.py — base de "situações parecidas" do simulador do Lab (data/similar.bin.gz).

Para 30 moedas (as do simulador), em cada fecho de 4h às 00, 08 e 16 UTC, desde que há histórico até 31/05/2026:
  - as 8 características do gráfico no momento da decisão (iguais a AMX.features em lib/sim.js — se mudar lá, muda aqui);
  - o que veio nas H horas seguintes (H = 4 desde 26/12/2026; antes 12): zH = (fecho às H h − fecho na decisão) / ATR14(1h) e,
    para k ∈ {0,5; 1; 1,5; 2; 3; 4}, o passo de 5 min em que o preço tocou pela 1.ª vez decisão ± k·ATR (255 = não tocou).
Dados: velas de 1 min da Binance (data.binance.vision), cache em backtest/.cache/m1. Junho de 2026 em diante fica de fora.

Formato (little-endian): uint32 tamanho do cabeçalho JSON, cabeçalho JSON, depois linhas de 35 bytes:
  uint32 hora (t/3600) · uint8 moeda · int16 zH×100 · int16[8] características padronizadas ×1000 · uint8[6] up · uint8[6] dn
Uso: python3 backtest/similar_build.py
"""
import gzip, json, math, os, struct, sys, time
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '.cache', 'm1')
OUT = os.path.join(HERE, '..', 'data', 'similar.bin.gz')
COINS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'AVAXUSDT', 'LINKUSDT', 'LTCUSDT', 'BNBUSDT', 'DOTUSDT',
         'NEARUSDT', 'APTUSDT', 'ARBUSDT', 'OPUSDT', 'SUIUSDT', 'INJUSDT', '1000PEPEUSDT', 'WIFUSDT', 'TIAUSDT', 'SEIUSDT', 'FILUSDT', 'ATOMUSDT',
         'TRXUSDT', 'AAVEUSDT', 'UNIUSDT', 'ENAUSDT', 'ONDOUSDT', 'TONUSDT', 'ETCUSDT']
FEAT = ['rsi1h', 'rsi4h', 'ret24', 'ret7d', 'pos20', 'vol4', 'atrx', 'div4h']
K = [0.5, 1, 1.5, 2, 3, 4]
END = pd.Timestamp('2026-06-01', tz='UTC').value // 10**6   # ms; nada de junho em diante (fica limpo para testes)
H_HOURS = 4
HMIN = H_HOURS * 60


def rsi(c, p=14):
    out = np.full(len(c), np.nan)
    if len(c) <= p: return out
    d = np.diff(c)
    up = d[:p].clip(min=0).sum() / p; dn = (-d[:p]).clip(min=0).sum() / p
    out[p] = 100 if dn == 0 else 100 - 100 / (1 + up / dn)
    for k in range(p + 1, len(c)):
        x = d[k - 1]
        up = (up * (p - 1) + max(x, 0)) / p; dn = (dn * (p - 1) + max(-x, 0)) / p
        out[k] = 100 if dn == 0 else 100 - 100 / (1 + up / dn)
    return out


def atr_series(h, l, c, p=14):
    n = len(c); out = np.full(n, np.nan)
    if n <= p: return out
    pc = np.r_[c[0], c[:-1]]
    tr = np.maximum(h - l, np.maximum(abs(h - pc), abs(l - pc))); tr[0] = h[0] - l[0]
    a = tr[:p].mean(); out[p - 1] = a
    for i in range(p, n):
        a = (a * (p - 1) + tr[i]) / p; out[i] = a
    return out


def resample(m, minutes):
    g = m.t // (minutes * 60000)
    b = m.groupby(g).agg(t=('t', 'first'), o=('o', 'first'), h=('h', 'max'), l=('l', 'min'), c=('c', 'last'), v=('v', 'sum'), n=('t', 'size'))
    b['t'] = (b.index * minutes * 60000).astype('int64')   # início da vela alinhado (como na Bybit)
    return b.reset_index(drop=True)


def div4h(lo, hi, r4, m):   # m = número de velas 4h visíveis (a última é m-1); igual a div4h em lib/sim.js
    if m < 31: return 0
    old = range(m - 30, m - 6); rec = range(m - 6, m)
    o1 = min(old, key=lambda i: (lo[i], i)); o2 = min(rec, key=lambda i: (lo[i], i))
    p1 = min(old, key=lambda i: (-hi[i], i)); p2 = min(rec, key=lambda i: (-hi[i], i))
    if not math.isnan(r4[o1]) and not math.isnan(r4[o2]) and lo[o2] < lo[o1] and r4[o2] > r4[o1] + 2: return 1
    if not math.isnan(r4[p1]) and not math.isnan(r4[p2]) and hi[p2] > hi[p1] and r4[p2] < r4[p1] - 2: return -1
    return 0


def build_coin(sym):
    m = pd.read_parquet(os.path.join(CACHE, sym + '.parquet'), columns=['t', 'o', 'h', 'l', 'c', 'v']).astype({'o': 'f8', 'h': 'f8', 'l': 'f8', 'c': 'f8', 'v': 'f8'})
    m = m[m.t < END].sort_values('t').reset_index(drop=True)
    h1 = resample(m, 60); h4 = resample(m, 240)
    h1 = h1[h1.n >= 50].reset_index(drop=True); h4 = h4[h4.n >= 200].reset_index(drop=True)
    c1, hh1, ll1 = h1.c.values, h1.h.values, h1.l.values
    r1 = rsi(c1); as1 = atr_series(hh1, ll1, c1)
    c4, hh4, ll4, v4 = h4.c.values, h4.h.values, h4.l.values, h4.v.values
    r4 = rsi(c4); as4 = atr_series(hh4, ll4, c4)
    t1 = h1.t.values; t4 = h4.t.values
    mt = m.t.values; mh = m.h.values; ml = m.l.values; mc = m.c.values
    rows = []
    for T in t4:
        if T % (8 * 3600000) != 0: continue
        n = np.searchsorted(t1, T)          # velas 1h com início < T
        q = np.searchsorted(t4, T)          # velas 4h com início < T (fechadas em T)
        if n < 760 or q < 60: continue
        if t1[n - 1] != T - 3600000 or t4[q - 1] != T - 4 * 3600000: continue   # falta a vela imediatamente anterior
        a1 = as1[n - 1]; a4 = as4[q - 1]
        if not (a1 > 0 and a4 > 0): continue
        C = c1[n - 1]
        lo20 = ll4[q - 20:q].min(); hi20 = hh4[q - 20:q].max()
        med30 = float(np.median(v4[q - 31:q - 1])); medA = float(np.nanmedian(as1[max(0, n - 720):n]))
        f = [r1[n - 1], r4[q - 1], (C - c1[n - 25]) / a1, (C - c4[max(0, q - 43)]) / a4,
             (C - lo20) / (hi20 - lo20) if hi20 > lo20 else 0.5,
             math.log(v4[q - 1] / med30) if med30 > 0 and v4[q - 1] > 0 else 0.0,
             math.log(a1 / medA) if medA > 0 else 0.0,
             div4h(ll4, hh4, r4, q)]
        if any(isinstance(x, float) and math.isnan(x) for x in f): continue
        i0 = np.searchsorted(mt, T); i1 = np.searchsorted(mt, T + HMIN * 60000)
        if i1 - i0 < int(HMIN * 0.97) or i1 >= len(mt) + 1: continue
        wh = mh[i0:i1]; wl = ml[i0:i1]; wt = mt[i0:i1]
        z12 = (mc[i1 - 1] - C) / a1
        step = ((wt - T) // 300000).astype(int)
        up = []; dn = []
        for k in K:
            u = np.nonzero(wh >= C + k * a1)[0]; d = np.nonzero(wl <= C - k * a1)[0]
            up.append(int(step[u[0]]) if len(u) else 255); dn.append(int(step[d[0]]) if len(d) else 255)
        rows.append((int(T // 3600000), z12, f, up, dn))
    return rows


def main():
    t0 = time.time(); allr = []
    for ci, sym in enumerate(COINS):
        r = build_coin(sym)
        allr += [(ci,) + x for x in r]
        print(f'{sym}: {len(r)}  ({time.time() - t0:.0f}s)', flush=True)
    F = np.array([x[3] for x in allr], dtype='f8')
    mean = F.mean(0); sd = F.std(0); sd[sd == 0] = 1
    hdr = {'v': 2, 'h': H_HOURS, 'coins': COINS, 'feat': FEAT, 'mean': mean.round(6).tolist(), 'sd': sd.round(6).tolist(), 'K': K, 'rows': len(allr),
           'step_min': 5, 'from': min(x[1] for x in allr) * 3600, 'to': max(x[1] for x in allr) * 3600, 'built': time.strftime('%Y-%m-%d')}
    hb = json.dumps(hdr, separators=(',', ':')).encode()
    buf = bytearray(struct.pack('<I', len(hb)) + hb)
    rec = struct.Struct('<IBh8h6B6B')
    for (ci, hr, z12, f, up, dn) in allr:
        zf = [int(max(-32767, min(32767, round((f[j] - mean[j]) / sd[j] * 1000)))) for j in range(8)]
        buf += rec.pack(hr, ci, int(max(-32767, min(32767, round(z12 * 100)))), *zf, *up, *dn)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with gzip.open(OUT, 'wb', compresslevel=9) as g: g.write(bytes(buf))
    print(f'{len(allr)} linhas, {len(buf)/1e6:.1f} MB → {os.path.getsize(OUT)/1e6:.1f} MB gzip; média {mean.round(3)} sd {sd.round(3)}')


if __name__ == '__main__':
    main()
