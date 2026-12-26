"""Calibração dos cenários do analista IA (alta / lateral / baixa) para um horizonte H.

Cenário: fecho daqui a H horas ≥ ref + k·ATR14(1h) → alta; ≤ ref − k·ATR14(1h) → baixa; entre os dois → lateral.
ref = último fecho no momento da decisão; ATR de Wilder com as velas de 1 h já fechadas; o fecho a H é o da última
vela de 5 min antes de ref_t + H (como no browser, aiBars/aiScore). Momentos ao acaso numa grelha de 4 h entre
1 jan 2021 e 10 mai 2026 (como o simulador), nas 30 moedas do simulador.

Uso: python3 backtest/scen_calib.py [H_horas ...]   (por omissão 4 e 12)
"""
import sys, numpy as np, pandas as pd

COINS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'AVAXUSDT', 'LINKUSDT', 'LTCUSDT', 'BNBUSDT', 'DOTUSDT',
         'NEARUSDT', 'APTUSDT', 'ARBUSDT', 'OPUSDT', 'SUIUSDT', 'INJUSDT', '1000PEPEUSDT', 'WIFUSDT', 'TIAUSDT', 'SEIUSDT', 'FILUSDT', 'ATOMUSDT',
         'TRXUSDT', 'AAVEUSDT', 'UNIUSDT', 'ENAUSDT', 'ONDOUSDT', 'TONUSDT', 'ETCUSDT']
T0, T1 = 1609459200, 1778371200
KS = [0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1.0, 1.2]
N_PER_COIN = 1500


def wilder_atr(h, l, c, p=14):
    tr = np.maximum(h - l, np.maximum(np.abs(h - np.r_[c[0], c[:-1]]), np.abs(l - np.r_[c[0], c[:-1]])))
    out = np.full(len(tr), np.nan); a = tr[:p].mean(); out[p - 1] = a
    for i in range(p, len(tr)):
        a = (a * (p - 1) + tr[i]) / p; out[i] = a
    return out


def main(hs):
    rng = np.random.default_rng(11)
    rows = []
    for sym in COINS:
        try:
            d = pd.read_parquet(f'backtest/.cache/m1/{sym}.parquet', columns=['t', 'o', 'h', 'l', 'c'])
        except Exception as e:
            print('sem dados', sym, e); continue
        d['ts'] = d.t // 1000
        h1 = d.assign(k=d.ts // 3600 * 3600).groupby('k').agg(h=('h', 'max'), l=('l', 'min'), c=('c', 'last'))
        atr = pd.Series(wilder_atr(h1.h.values, h1.l.values, h1.c.values), index=h1.index)
        m5 = d.assign(k=d.ts // 300 * 300).groupby('k').c.last()
        t5, c5 = m5.index.values, m5.values
        lo, hi = max(T0, int(h1.index[0]) + 20 * 3600), T1
        grid = np.arange((lo // 14400 + 1) * 14400, hi, 14400)
        if len(grid) < 50: continue
        for now in rng.choice(grid, size=min(N_PER_COIN, len(grid)), replace=False):
            i_ref = np.searchsorted(t5, now) - 1          # última vela de 5 min fechada antes de `now`
            if i_ref < 0 or now - t5[i_ref] > 600: continue
            ref = c5[i_ref]
            a = atr.get(now - 3600)                        # ATR com a última vela de 1 h fechada
            if a is None or not np.isfinite(a) or a <= 0: continue
            r = {'sym': sym, 'now': now, 'ref': ref, 'atr': a}
            ok = True
            for H in hs:
                j = np.searchsorted(t5, now + H * 3600) - 1
                if j <= i_ref or now + H * 3600 - t5[j] > 900: ok = False; break
                r[f'c{H}'] = c5[j]
            if ok: rows.append(r)
    df = pd.DataFrame(rows)
    print(f'{len(df)} momentos, {df.sym.nunique()} moedas')
    for H in hs:
        z = (df[f'c{H}'] - df.ref) / df.atr
        print(f'\nH = {H} h   (desvio do fecho em ATR(1h): mediana |z| = {np.median(np.abs(z)):.2f})')
        for k in KS:
            up, dn = (z >= k).mean(), (z <= -k).mean()
            print(f'  k = {k:<4}  alta {up*100:5.1f}%  lateral {(1-up-dn)*100:5.1f}%  baixa {dn*100:5.1f}%')
        # estabilidade: metade antiga vs metade recente
        cut = df.now.median()
        for lab, m in (('até ' + pd.to_datetime(cut, unit='s').strftime('%Y-%m'), df.now <= cut), ('depois', df.now > cut)):
            zz = z[m]; k = 0.6 if H <= 6 else 1.0
            print(f'    k={k} {lab:>12}: alta {(zz>=k).mean()*100:5.1f}%  lateral {((zz<k)&(zz>-k)).mean()*100:5.1f}%  baixa {(zz<=-k).mean()*100:5.1f}%')


if __name__ == '__main__':
    main([int(x) for x in sys.argv[1:]] or [4, 12])
