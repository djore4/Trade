"""backtest/zones/autopsy.py — autópsia de uma iteração: porque perdem os trades e o que os mudaria.
Uso: python3 -I autopsy.py <tag> [variante]"""
import os, sys, json
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import engine as Z

tag = sys.argv[1] if len(sys.argv) > 1 else 'v6.0'
od = os.path.join(Z.ROOT, '.cache', 'zones', tag)
A = pd.read_parquet(os.path.join(od, 'all.parquet'))
V = A[(A.buf == 0.25) & (~A.be)].copy()           # universo de candidatos simulados (antes da carteira)
out = {}
def g(df, by):
    r = df.groupby(by).agg(n=('r', 'size'), net=('r', 'mean'), gross=('gross', 'mean'), rnd=('r_rnd', 'mean'),
                           win=('r', lambda x: (x > 0).mean()), stop_pct=('risk', 'median'))
    return r.round(3)
print('== candidatos com folga 0,25 ATR, alvo inteiro (sem regras de carteira) ==', len(V))
print('líquido', round(V.r.mean(), 3), 'bruto', round(V.gross.mean(), 3), 'acaso', round(V.r_rnd.mean(), 3), 'acerto', round((V.r > 0).mean(), 3))
print('desfechos', V.exit.map({0: 'stop', 1: 'alvo', 2: 'tempo', 3: 'stop na entrada'}).value_counts().to_dict())
V['tf'] = np.select([V.ztf & 4 > 0, V.ztf & 2 > 0], ['semanal', 'diário'], '4H')
V['trig_'] = V.trig.map({0: 'sweep', 1: 'reteste'})
V['vies'] = np.where(V.bias == V.side, 'a favor', np.where(V.bias == -V.side, 'contra', '?'))
V['rr_b'] = pd.cut(V.rr, [3, 4, 6, 10, 1e9], labels=['3-4', '4-6', '6-10', '>10'])
V['stop_b'] = pd.qcut(V.risk, 5)
V['yr'] = V.t.dt.year
for by in ('trig_', 'tf', 'vies', 'absorb', 'rr_b', 'stop_b', 'yr', 'side'):
    print('\n--', by); print(g(V, by).to_string())
# stop curto? trades que bateram no stop e cujo MFE posterior... medimos MFE só até ao stop; usar o pós-stop
S = V[V.exit == 0]
print('\nMFE antes do stop (R): mediana', round(S.mfe.median(), 2), '| % com MFE >= 1R antes de parar', round((S.mfe >= 1).mean(), 3))
print('barras até ao stop: mediana', S.bars.median(), '| % parados na 1.ª hora', round((S.bars <= 1).mean(), 3))
W = V[V.exit == 1]; print('vencedores: barras mediana', W.bars.median(), 'R médio', round(W.r.mean(), 2))
# folgas
print('\n-- folga do stop (todas as entradas iguais, sem carteira)')
for b in (0.0, 0.25, 0.5):
    for be in (False, True):
        X = A[(A.buf == b) & (A.be == be)]
        print(f'folga {b} {"BE" if be else "alvo"}: n {len(X)} líquido {X.r.mean():.3f} bruto {X.gross.mean():.3f} acaso {X.r_rnd.mean():.3f} acerto {(X.r>0).mean():.3f}')
# por moeda: top e bottom
pm = g(V, 'sym').query('n >= 40').sort_values('net')
print('\npiores moedas'); print(pm.head(8).to_string()); print('melhores moedas'); print(pm.tail(8).to_string())
print('moedas com líquido > 0:', int((pm.net > 0).sum()), 'de', len(pm))
