"""Estudo atencao-v1. Regras em docs/preregisto-atencao.md. Uso: python3 backtest/atencao/estudo.py"""
import json, os
import numpy as np, pandas as pd
from dados import D, ARTIGOS, nome
CTRL = {'Stock_market', 'Inflation', 'S&P_500', 'Gold', 'Interest_rate'}

def preco(p): s = pd.Series(json.load(open(os.path.join(D, p + '.json')))); s.index = pd.to_datetime(s.index); return s.sort_index().asfreq('D').ffill()
def views(l, a):
    i = json.load(open(nome(l, a)))['items']
    return pd.Series([x['views'] for x in i], pd.to_datetime([x['timestamp'][:8] for x in i])).astype(float).asfreq('D').interpolate()

btc, eth = preco('BTC-USD'), preco('ETH-USD')
V = {(l, a): views(l, a) for l, a in ARTIGOS}
L = pd.DataFrame({k: np.log(v.rolling(28).mean()) for k, v in V.items()}).shift(2)
ctrl = L[[k for k in V if k[1] in CTRL]].mean(axis=1)
BT = [k for k in V if k[1] in ('Bitcoin', 'Биткойн', 'ビットコイン')]; TE = [k for k in V if k[1] not in CTRL and k not in BT]
assert len(BT) == 9 and len(TE) == 4

def indice(com_ctrl=True):
    X = L.sub(ctrl, axis=0) if com_ctrl else L
    Z = X - X.expanding(180).mean()
    return .5 * Z[BT].median(axis=1, skipna=False) + .5 * Z[TE].mean(axis=1, skipna=False)
def perc(i): return i.rolling(730, min_periods=365).rank(pct=True) * 100
r28 = btc / btc.shift(28) - 1

def pivots(p):
    """Topo = máximo seguido de queda >= 50%; fundo = mínimo até o preço duplicar."""
    out, modo, ext, d = [], 'topo', p.iloc[0], p.index[0]
    for t, x in p.items():
        if modo == 'topo':
            if x > ext: ext, d = x, t
            elif x <= ext * .5: out.append(('topo', d, ext)); modo, ext, d = 'fundo', x, t
        else:
            if x < ext: ext, d = x, t
            elif x >= ext * 2: out.append(('fundo', d, ext)); modo, ext, d = 'topo', x, t
    return out, (modo, d, ext)

def silencio(cond, n=180):
    out, last = [], None
    for t in cond.index[cond.fillna(False)]:
        if last is None or (t - last).days >= n: out.append(t); last = t
    return out
def despertar(i, m=1.5):
    c = (i - i.rolling(180).median() >= np.log(m))
    return silencio((c.rolling(21).sum() == 21) & (r28.reindex(i.index) > 0))
def episodios(c, gap=90):
    d = c.index[c.fillna(False)]; out = []
    for t in d:
        if not out or (t - out[-1][1]).days > gap: out.append([t, t])
        else: out[-1][1] = t
    return out
mx180 = btc[::-1].rolling(180).max()[::-1].shift(-1) / btc - 1   # máximo nos 180 dias seguintes
f180 = btc.shift(-180) / btc - 1
pc = lambda x: 'n/d' if x != x else f'{100*x:+.0f}%'
def avalia(ds, rot):
    a = mx180.reindex(ds).dropna(); b = f180.reindex(ds).dropna()
    print(f'  {rot}: n={len(a)} acerto(+25% em 180d)={100*(a>=.25).mean():.0f}% ganho mediano 180d={pc(b.median())}')
    return (a >= .25).mean(), b.median(), len(a)

if __name__ == '__main__':
    I = indice(); P = perc(I); ini = P.first_valid_index(); base = slice(ini, None)
    print('P começa', ini.date(), '| atual', P.index[-1].date(), 'P=%.0f' % P.iloc[-1], '| índice vs máximo: %.0f%%' % (100 * np.exp(I.iloc[-1] - I.max())), 'máx em', I.idxmax().date())
    pv, ab = pivots(btc); print('\nTOPOS E FUNDOS (em aberto:', ab[0], ab[1].date(), round(ab[2]), ')')
    tp, fd = [], []
    for k, d, x in pv + ([('fundo*', ab[1], ab[2])] if ab[0] == 'fundo' else []):
        w = P[d - pd.Timedelta(days=89):d] if k == 'topo' else P[d - pd.Timedelta(days=45):d + pd.Timedelta(days=45)]
        m = w.mean(); print(f'  {k:7}{d.date()} {x:>8.0f}  P médio={m:.0f} máx={w.max():.0f} | índice vs máximo até essa data {100*np.exp(I.get(d, np.nan)-I[:d].max()):.0f}%')
        if k != 'fundo*' and m == m: (tp if k == 'topo' else fd).append(m)
    g1 = np.mean(np.array(tp) >= 80) >= .5 and np.mean(np.array(fd) <= 50) >= .5
    print(f'GATE 1: topos>=80: {sum(x>=80 for x in tp)}/{len(tp)}; fundos<=50: {sum(x<=50 for x in fd)}/{len(fd)} ->', 'PASSA' if g1 else 'FALHA')
    ds = [d for d in despertar(I) if d >= ini]
    print('\nDESPERTAR'); [print('  ', d.date(), round(btc[d]), 'P=%.0f' % P[d], 'máx 180d', pc(mx180[d]), '180d', pc(f180.get(d, np.nan))) for d in ds]
    h, g, n = avalia(ds, 'despertar'); bh = (mx180[base].dropna() >= .25).mean(); print(f'  dia qualquer: acerto={100*bh:.0f}% ganho mediano={pc(f180[base].median())}')
    print('GATE 2:', 'PASSA' if h >= .6 and h >= bh + .15 else 'FALHA')
    ma = btc.rolling(200).mean(); cr = (btc > ma) & (btc.shift() <= ma.shift()); md = silencio(cr[base])
    print('  cruzamentos:', [str(d.date()) for d in md]); h2, g2, _ = avalia(md, 'só preço (média 200d)'); print('GATE 3:', 'PASSA' if h > h2 or g > g2 else 'FALHA')
    print('\nEUFORIA'); ep = episodios((P >= 90) & (r28.reindex(P.index) > 0)); fr = f180.reindex([a for a, _ in ep])
    for a, b in ep: print('  ', a.date(), '->', b.date(), round(btc[a]), 'BTC 180d', pc(f180.get(a, np.nan)), '| desde o último dia', pc(f180.get(b, np.nan)))
    print('  mediana desde o início', pc(fr.median()), 'desde o fim (só se sabe depois)', pc(f180.reindex([b for _, b in ep]).median()), 'todos os dias', pc(f180[base].median()))
    print('GATE 4:', 'PASSA' if fr.median() < f180[base].median() else 'FALHA')
    a7 = pd.DataFrame({k: V[k].rolling(7).mean() / V[k].rolling(28).mean().shift(7) for k in BT}).median(axis=1).shift(2)
    pan = episodios((a7 >= 1.5) & (r28.reindex(a7.index) <= -.15), 30)
    print('\nPÂNICO', len(pan)); [print('  ', a.date(), round(btc[a]), '180d', pc(f180.get(a, np.nan))) for a, _ in pan if a >= ini]
    print('\nALTCOINS vs BTC (variações a 28 dias, não sobrepostas)')
    k = pd.DataFrame({'i': I, 'b': np.log(btc), 'e': np.log(eth / btc), 'eth': np.log(eth)}).dropna().iloc[::28].diff().dropna()
    for c, n_ in (('b', 'BTC'), ('eth', 'ETH'), ('e', 'ETH/BTC')): print(f'  {n_}: mesmo mês {k.i.rank().corr(k[c].rank()):.2f} | mês seguinte {k.i.rank().corr(k[c].shift(-1).rank()):.2f}')
    print('  n =', len(k), 'IC95 ~±%.2f' % (1.96 / len(k) ** .5))
    print('\nSENSIBILIDADE')
    for c in (True, False):
        J = indice(c); Q = perc(J); print(' com controlo' if c else ' sem controlo', 'P atual %.0f' % Q.iloc[-1], 'vs máx %.0f%%' % (100*np.exp(J.iloc[-1]-J.max())), '| P médio 90d até topos', [round(Q[d - pd.Timedelta(days=89):d].mean()) for kk, d, _ in pv if kk == 'topo' and Q[:d].notna().any()])
        for m in (1.25, 1.5, 2): avalia([d for d in despertar(J, m) if d >= ini], f'despertar x{m}')
        for u in (80, 90, 95): e = episodios((Q >= u) & (r28.reindex(Q.index) > 0)); print(f'  euforia >={u}: {len(e)} episódios, mediana 180d {pc(f180.reindex([a for a, _ in e]).median())}')
    print('\nMÉDIA ANUAL DE P', {y.year: round(v) for y, v in P.resample('YE').mean().items() if v == v})
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    f, (a, b) = plt.subplots(2, 1, figsize=(11, 6.4), sharex=True, gridspec_kw={'height_ratios': [3, 2]}); ix = P[base].index
    a.semilogy(btc[base], color='#2a4d7c', lw=1.3); a.set_ylabel('BTC (USD, escala log)'); a.set_title('Atenção do público (Wikipedia) e preço do Bitcoin', loc='left', weight='bold')
    for kk, d, x in pv:
        if d >= ini: a.plot(d, x, 'v' if kk == 'topo' else '^', color='#b3261e' if kk == 'topo' else '#1b7f4b', ms=8)
    for d in ds: a.axvline(d, color='#c77700', ls='--', lw=1)
    rel = 100 * np.exp(I - I.max()); b.fill_between(ix, rel[base], color='#7a5195', alpha=.35, lw=0); b.plot(rel[base], color='#7a5195', lw=1); b.set_ylabel('% do pico de atenção'); b.set_ylim(0)
    a.plot([], [], 'v', color='#b3261e', label='topo'); a.plot([], [], '^', color='#1b7f4b', label='fundo'); a.plot([], [], '--', color='#c77700', label='alerta despertar'); a.legend(frameon=False, loc='upper left')
    for x in (a, b): x.spines[['top', 'right']].set_visible(False); x.grid(axis='y', alpha=.25)
    f.tight_layout(); f.savefig(os.path.join(os.path.dirname(__file__), '../../docs/estudo-atencao.png'), dpi=150)
