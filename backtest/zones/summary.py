"""Junta as iterações num JSON para o Lab (cs_analyses.metrics, version zonas-v6)."""
import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import engine as Z
OD = os.path.join(Z.ROOT, '.cache', 'zones'); MAIN = 'vies-AB-sem-f0.25-alvo'
IT = [
 ('v6.0', '24/12', 'cripto', 'Regras do documento em velas de 1 h: zonas 4H/D/W, sweep ou reteste com fecho, stop no extremo com folga, alvo na zona oposta ≥ 3R, 1% por trade.',
  'As zonas não preveem a direção: 24 h depois do gatilho o preço andou +0,003 ATR, zero. Só o viés de tendência separa. Os custos comem 0,16 R por trade e 52% dos stops são na 1.ª hora.', None),
 ('v6.1', '24/12', 'cripto', 'O mesmo um nível acima: gatilho em 4H, zonas D/W, viés obrigatório. Objetivo: stops 2× maiores, custos a metade, menos ruído.',
  'Custos caíram, bruto continua ≈ 0. 54% dos trades param na vela do gatilho ou na seguinte: a entrada logo a seguir ao sweep é cedo demais.', None),
 ('v6.2', '24/12', 'cripto', 'Espera confirmação: a vela de 4H seguinte tem de fechar a favor; stop atrás do extremo das duas velas.',
  'A melhor variante dá +0,09 R, mas o IC cruza zero. Contra o mesmo trade numa hora ao acaso, a principal perde 0,14 R (± 0,09): o ganho dos shorts é a queda das altcoins. Com as altcoins a subir, os longs perdem 0,30 R face ao acaso: as zonas falham nos dois sentidos do mercado.', [-0.144, 0.09]),
 ('ouro', '24/12', 'ouro', 'As mesmas regras (v6.0 a v6.2) no ouro, o mercado de origem do método (PAXG, token 1:1 com ouro, validado contra o perpétuo XAU), com custos de ouro.',
  'Todas as versões perdem entre −0,4 e −0,6 R por trade; longs e shorts. Contra a hora ao acaso: −0,22 R (± 0,26). O método também não funciona no ouro com regras fixas.', [-0.219, 0.255]),
 ('v6.3', '24/12', 'cripto', 'Adaptação a cripto com order flow real (velas de 1 min, volume agressor): só sweeps com absorção alta, CVD a cair com o preço a aguentar e compradores a entrar depois do extremo.',
  'O order flow não separa nada: os 10 decis de absorção dão o mesmo, tal como o CVD, a retoma e a queda do OI (liquidações). A regra dá −0,06 R e perde 0,17 R face à hora ao acaso, nos dois regimes.', [-0.17, 0.195]),
]
out = []
G = json.load(open(os.path.join(OD, 'gold.json')))
O3 = json.load(open(os.path.join(OD, 'v6.3', 'result.json')))
for v, d, mk, ch, lesson, vr in IT:
    if v == 'ouro':
        g = G['v6.0-ouro']; b, m = g['best'], g['main']; best = g['best_id']; nv = 3 * g['n_variants']
    elif v == 'v6.3':
        m = b = O3['portfolio']; best = 'regra pré-registada'; nv = 1
    else:
        R = json.load(open(os.path.join(OD, v, 'variants.json'))); nv = len(R)
        best = max(R, key=lambda k: R[k].get('net', -9) if R[k].get('n', 0) >= 300 else -9)
        b, m = R[best], R[MAIN]
    out.append(dict(v=v, date=d, market=mk, change=ch, lesson=lesson, variants=nv, best=best, best_net=b['net'], best_ci=b['ci'], best_q=b['q_pos'], best_n=b['n'],
                    main_net=m['net'], main_ci=m['ci'], main_q=m['q_pos'], main_n=m['n'], vs_rnd=vr))
M = dict(version='zonas-v6', title='Zonas e liquidez (v6)', status='rejeitada', period='2022-01 a 2026-05 · 167 moedas e ouro',
         prereg='docs/estrategia-zonas-v6.md', iterations=out,
         flow=['Viés: tendência diária (fecho vs média de 50 dias)', 'Zonas do tempo maior: pivots semanais, diários e 4H, retângulo pavio–corpo',
               'Gatilho com fecho de vela: sweep e recuperação, ou quebra e reteste', 'Order flow como confirmação (absorção), nunca sozinho',
               'Stop na invalidação, atrás do extremo, com folga', 'Alvo na zona oposta; se não paga 3R já com custos, não há trade',
               'Risco 1% por trade, 2 entradas/dia, 3 posições, zona morre com 2 perdas'],
         gates=['≥ 300 trades', 'R líquido > 0 com limite inferior do IC > 0', '≥ 60% dos trimestres positivos',
                'melhor do que o mesmo trade numa hora ao acaso (tira a deriva do mercado)', 'vale nos dois regimes: altcoins a subir e a descer'],
         verdict='Sem edge ao fim de 5 testes (3 iterações em cripto, ouro e order flow real): em 167 moedas e no ouro, o momento escolhido pelas zonas não é melhor do que uma hora ao acaso, nem com o mercado a subir nem a descer.',
         next='Parar as estratégias de reação a níveis: seis estudos (v2 a v6) dão o mesmo resultado. O que está em paper (momentum entre moedas) já é dinâmico: ganha sobretudo na perna long e foi positivo em 2021, 2022, 2024 e 2025.')
json.dump(M, open(os.path.join(OD, 'summary.json'), 'w'), ensure_ascii=False, indent=1)
print(json.dumps(M, ensure_ascii=False)[:3000])
