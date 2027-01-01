"""Pós-resultado, exploratório (não altera gates): atenção -> ETH/BTC no mês seguinte, e retornos com P baixo."""
from estudo import *
I = indice(); P = perc(I); k = pd.DataFrame({'i': I, 'e': np.log(eth / btc), 'b': np.log(btc), 'eth': np.log(eth)}).dropna()
def c28(ini, fim, alvo='e', lag=28):
    o = []
    for s in range(28):
        z = k[ini:fim].iloc[s::28].diff().dropna(); o.append(z.i.rank().corr(z[alvo].shift(-1).rank()))
    return np.array(o)
for n, a, b in (('tudo', None, None), ('2016-2018', None, '2018-12-31'), ('2019-2022', '2019-01-01', '2022-12-31'), ('2023-2026', '2023-01-01', None)):
    for t in ('e', 'b', 'eth'): o = c28(a, b, t); print(f'{n:10} -> {t:4} seguinte: média das 28 fases {o.mean():.2f} (min {o.min():.2f}, max {o.max():.2f}) n~{len(k[a:b])//28}')
d = pd.DataFrame({'P': P, 'f': f180, 'm': mx180}).dropna()
for lo, hi in ((0, 20), (20, 80), (80, 101)):
    z = d[(d.P >= lo) & (d.P < hi)]; e = episodios((P >= lo) & (P < hi) & P.notna()); print(f'P {lo}-{hi}: dias={len(z)} episódios={len(e)} mediana 180d {pc(z.f.median())}  acerto+25% {100*(z.m>=.25).mean():.0f}%')
for y in range(2017, 2027): z = d[(d.index.year == y) & (d.P < 20)]; print(y, len(z), pc(z.f.median()), end=' | ')
print('\nP hoje %.0f' % P.iloc[-1], 'há 30d %.0f' % P.iloc[-31], 'há 60d %.0f' % P.iloc[-61])
