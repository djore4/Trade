"""
similar_check.py — as "situações parecidas" preveem alguma coisa? Teste de vizinhos mais próximos sobre data/similar.bin.gz.

Para 3000 momentos ao acaso: os 150 vizinhos mais próximos (distância nas 8 características padronizadas) dão probabilidades
alta/lateral/baixa ao horizonte da base (hdr['h']: 4 h desde 26/12/2026, com ±0,6 ATR e base 28/44/28; antes 12 h, ±1 ATR,
29/41/30); compara-se o Brier com essas frequências gerais.
  A) exclui só a mesma moeda a ±10 dias        → parece haver skill (≈ +2%), mas é contaminação: as moedas mexem juntas
  B) exclui também TODAS as moedas a ±48 h      → skill ≈ 0 (o número honesto, e o que o Lab usa)
Uso: python3 backtest/similar_check.py
"""
import gzip, json, os, struct
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
raw = gzip.open(os.path.join(HERE, '..', 'data', 'similar.bin.gz')).read()
hl = struct.unpack('<I', raw[:4])[0]; hdr = json.loads(raw[4:4 + hl])
dt = np.dtype([('hr', '<u4'), ('c', 'u1'), ('z', '<i2'), ('f', '<i2', (8,)), ('up', 'u1', (6,)), ('dn', 'u1', (6,))])
a = np.frombuffer(raw[4 + hl:], dtype=dt)
F = a['f'].astype('f4') / 1000; z = a['z'] / 100; hr = a['hr'].astype('i8'); c = a['c']
H = hdr.get('h', 12); KZ = 0.6 if H == 4 else 1.0
y = np.where(z >= KZ, 0, np.where(z <= -KZ, 2, 1)); base = np.array([.28, .44, .28]) if H == 4 else np.array([.29, .41, .30])
print(f'horizonte {H} h, limiar ±{KZ} ATR, base {base}, frequências na base: {np.bincount(y, minlength=3) / len(y)}')
Q = np.random.default_rng(1).choice(len(a), 3000, replace=False)
for name, cross in (('A: só a mesma moeda ±10 dias', False), ('B: + todas as moedas ±48 h', True)):
    bs, b0, hit, R = [], [], [], []
    for q in Q:
        d = ((F - F[q]) ** 2).sum(1)
        bad = (c == c[q]) & (np.abs(hr - hr[q]) < 240)
        if cross: bad |= np.abs(hr - hr[q]) < 48
        d[bad] = np.inf
        nn = np.argpartition(d, 150)[:150]
        p = np.bincount(y[nn], minlength=3) / 150; o = np.eye(3)[y[q]]
        bs.append(((p - o) ** 2).sum()); b0.append(((base - o) ** 2).sum()); hit.append(p.argmax() == y[q]); R.append(np.sign(p[0] - p[2]) * z[q])
    bs, b0, R = map(np.array, (bs, b0, R)); g = b0 - bs
    print(f'{name}: skill {1 - bs.mean() / b0.mean():+.4f} ± {2 * g.std() / np.sqrt(len(g)) / b0.mean():.4f} · '
          f'mais provável certo {np.mean(hit):.3f} · direção dos vizinhos {R.mean():+.3f} ± {2 * R.std() / np.sqrt(len(R)):.3f} ATR')
