"""Exporta as séries em bruto para JSON (comparação com interest.js e carga inicial)."""
from relatorio import *
def cm(a): d = pd.DataFrame(json.load(open(f'{D}/cm_{a}.json'))['data']); d.index = pd.to_datetime(d.time.str[:10]); return d.AdrBalCnt.astype(float)
st = json.load(open(f'{D}/stable.json')); st = pd.Series([x['totalCirculatingUSD']['peggedUSD'] for x in st], pd.to_datetime([int(x['date']) for x in st], unit='s'))
b0, c0 = tab(f'{LC}/kw_bitcoin.txt'), tab(f'{LC}/kw_crypto.txt')
S = {'wb': M['wb'][2], 'wt': M['wt'][2], 'btc': btc, 'stable': st, 'wal_btc': cm('btc'), 'wal_eth': cm('eth'), 'xp': b0.twitter_posts_created, 'xa': b0.twitter_contributors_active, 'xi': b0.twitter_interactions, 'yi': b0.youtube_interactions, 'yq': b0.youtube_posts_created, 'cp': c0.twitter_posts_created, 'ci': c0.twitter_interactions, 'yc': c0.youtube_interactions, 'cq': c0.youtube_posts_created}
S |= {'f_' + k: tab(f'{LC}/x_{k}.txt').followers.replace(0, np.nan) for k in seg}
json.dump({k: [[str(d.date()), float(v)] for d, v in s['2023-12-01':FIM].dropna().items()] for k, s in S.items()}, open(f'{D}/series.json', 'w'))
ds = [d for d in blo.dropna().index if d.dayofweek == 2]
json.dump([[str(d.date()), estado(d), float(tot[d]), *[float(x) for x in blo.loc[d]]] for d in ds], open(f'{D}/ref.json', 'w'))
