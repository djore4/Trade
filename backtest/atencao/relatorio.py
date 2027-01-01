"""Relatório de interesse e adoção: descreve o presente, não prevê.
Cada métrica: média de 7 dias, variação face aos 30 dias anteriores a esses 7, e posição (0-100) no último ano."""
import glob, os, subprocess, json, re
import numpy as np, pandas as pd
from estudo import D, V, btc, BT, TE
LC = os.path.join(D, 'lunarcrush')
def tab(f):
    r = [[c.strip() for c in l.strip().strip('|').split('|')] for l in open(f) if l.startswith('| ')]
    d = pd.DataFrame([x for x in r if x[0][:2] == '20'], columns=r[0]).set_index('time').apply(pd.to_numeric, errors='coerce'); d.index = pd.to_datetime(d.index); return d
FIM = pd.Timestamp('2026-12-30')
kb, kc = tab(f'{LC}/kw_bitcoin.txt'), tab(f'{LC}/kw_crypto.txt')
seg = pd.DataFrame({os.path.basename(f)[2:-4]: tab(f).followers.replace(0, np.nan) for f in glob.glob(f'{LC}/x_*.txt')}).asfreq('D').interpolate(limit_area='inside')
ganho = seg.diff().rolling(7, min_periods=5).median()   # mediana de 7 dias por conta: ignora saltos de contagem
# Dia suspeito no X: posts novos caem para < 40% da mediana dos 14 dias anteriores sem o YouTube acompanhar (>= 70%). Fica fora das contas.
def suspeito(k):
    q = lambda c: k[c] / k[c].rolling(14, min_periods=7).median().shift(1)
    return (q('twitter_posts_created') < .4) & (q('youtube_posts_created') >= .7)
falhas = {n: suspeito(k) for n, k in (('bitcoin', kb), ('crypto', kc))}
for n, k in (('bitcoin', kb), ('crypto', kc)):
    c = [x for x in k.columns if x.startswith('twitter_')]; k[c] = k[c].astype(float); k.loc[falhas[n], c] = np.nan
M = {  # bloco, nome, série
 'wb': ('Pesquisa', 'Wikipedia: Bitcoin (9 línguas)', pd.DataFrame({k: V[k] for k in BT}).sum(axis=1, min_count=9)),
 'wt': ('Pesquisa', 'Wikipedia: cripto, Coinbase, Blockchain, Ethereum', pd.DataFrame({k: V[k] for k in TE}).sum(axis=1, min_count=4)),
 'xp': ('X', 'Posts novos sobre Bitcoin', kb.twitter_posts_created), 'xa': ('X', 'Contas ativas a falar de Bitcoin', kb.twitter_contributors_active),
 'xi': ('X', 'Interações em posts de Bitcoin', kb.twitter_interactions), 'cp': ('X', 'Posts novos sobre crypto', kc.twitter_posts_created), 'ci': ('X', 'Interações em posts de crypto', kc.twitter_interactions),
 'yi': ('Vídeo', 'YouTube: interações sobre Bitcoin', kb.youtube_interactions), 'yc': ('Vídeo', 'YouTube: interações sobre crypto', kc.youtube_interactions),
 'sg': ('Seguidores', 'Novos seguidores/dia em 6 contas do setor', ganho.sum(axis=1, min_count=6)),
}
def calc(s):
    s = s['2024-01-01':FIM].astype(float); m = s.rolling(7, min_periods=3).mean(); b = s.rolling(30, min_periods=20).mean().shift(7)
    return m, b, m.rolling(365, min_periods=300).rank(pct=True) * 100
R = {k: (b, n) + calc(s) for k, (b, n, s) in M.items()}
pos = pd.DataFrame({k: r[4] for k, r in R.items()}); blo = pd.DataFrame({b: pos[[k for k in R if R[k][0] == b]].mean(axis=1, skipna=False) for b in ('Pesquisa', 'X', 'Vídeo', 'Seguidores')}); tot = blo.mean(axis=1, skipna=False)
nivel = lambda p: 'PICO' if p >= 95 else 'alto' if p >= 80 else 'normal' if p >= 20 else 'baixo'
def estado(d):
    """Adoção = as pessoas procuram E ficam (seguidores), não só barulho."""
    b = blo.loc[d]; r = btc[d] / btc[d - pd.Timedelta(days=28)] - 1; amplo = (b >= 80).sum()
    if b.Pesquisa >= 80 and b.Seguidores >= 80: return 'ADOÇÃO'
    if b.Seguidores <= 20 and max(b.Pesquisa, b.X) >= 70: return 'BARULHO SEM ADOÇÃO'
    if amplo >= 2: return 'INTERESSE ALTO'
    return 'ADORMECIDO' if tot[d] <= 30 else 'NORMAL'
if __name__ == '__main__':
    f = lambda v: f'{v:,.0f}'.replace(',', ' ')
    print('RELATÓRIO', FIM.date(), '| BTC', f(btc[FIM]), '28d %+.0f%%' % (100*(btc[FIM]/btc[FIM-pd.Timedelta(days=28)]-1)))
    for k, (b, n, m, bs, p) in R.items():
        v, w = m[FIM], bs[FIM]; var = f'{100*(v/w-1):+.0f}%' if w > 0 else f'antes {f(w)}'
        print(f'  {b:10} {n:52} {f(v):>12}/dia  vs 30d: {var:>10}  pos. 1 ano {p[FIM]:3.0f} {nivel(p[FIM])}')
    print('dias do X excluídos por falha de recolha, últimos 30:', {n: [str(d.date()) for d in x.index[x] if FIM - pd.Timedelta(days=30) < d <= FIM] for n, x in falhas.items()}, '| desde 2024:', {n: int(x['2024':].sum()) for n, x in falhas.items()})
    print('BLOCOS', blo.loc[FIM].round().astype(int).to_dict(), 'GERAL %.0f' % tot[FIM], '->', estado(FIM))
    print('seguidores ganhos por dia, últimos 28 dias:', (ganho[:FIM].tail(28).mean()).round().astype(int).to_dict())
    print('\nSEMANAS (estado)'); ok = blo.dropna().index; w = [d for d in ok if d.dayofweek == 2]
    e = pd.Series({d: estado(d) for d in w}); print(e.groupby([e.index.to_period('Q'), e]).size().unstack(fill_value=0).to_string())
    for d in w:
        if e[d] == 'ADOÇÃO': print('  ADOÇÃO', d.date(), f(btc[d]), blo.loc[d].round().astype(int).to_dict())
    print('\nMENSAL'); z = blo.resample('ME').mean(); z['GERAL'] = tot.resample('ME').mean(); z['BTC'] = btc.resample('ME').last(); z['seg/dia'] = ganho.sum(axis=1, min_count=6).resample('ME').mean(); print(z['2024-09':].round().astype('Int64').to_string())
    get = lambda u: subprocess.run(['curl', '-sS', '-m', '25', '-A', 'AttentionIndexResearch/0.1 (generic research client)', u], capture_output=True, text=True).stdout
    print('\nRANKING DE SITES (menor = mais visitado)')
    for s in ('coinbase.com', 'binance.com', 'coinmarketcap.com', 'coingecko.com'):
        try: q = json.loads(get(f'https://tranco-list.eu/api/ranks/domain/{s}'))['ranks']; print('  ', s, q[0]['date'], q[0]['rank'], '| há', len(q), 'registos,', q[-1]['date'], q[-1]['rank'])
        except Exception as x: print('  ', s, 'falhou', x)
    for g in ('US', 'PT', 'GB', 'BR'):
        t = re.findall(r'<title>([^<]+)</title>', get(f'https://trends.google.com/trending/rss?geo={g}'))[1:]; print('   Google em alta', g, len(t), 'temas; cripto:', [x for x in t if re.search(r'bitcoin|crypto|cripto|btc|ethereum|coinbase|binance|dogecoin|solana|xrp', x, re.I)])
    for g in ('us', 'pt'):
        try: a = [x['im:name']['label'] for x in json.loads(get(f'https://itunes.apple.com/{g}/rss/topfreeapplications/limit=100/genre=6015/json'))['feed']['entry']]; print('   App Store Finanças', g, {n[:28]: i + 1 for i, n in enumerate(a) if re.search('coinbase|binance|crypto|kraken|bybit|okx|bitpanda', n, re.I)})
        except Exception as x: print('   App Store', g, 'falhou', x)
