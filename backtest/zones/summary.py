"""Junta as iterações num JSON para o Lab (cs_analyses.metrics, version zonas-v6)."""
import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import engine as Z
OD = os.path.join(Z.ROOT, '.cache', 'zones'); MAIN = 'vies-AB-sem-f0.25-alvo'
IT = [
 ('v6.0', '24/12', 'Regras do documento em velas de 1 h: zonas 4H/D/W, sweep ou reteste com fecho, stop no extremo com folga, alvo na zona oposta ≥ 3R, 1% por trade.',
  'As zonas não preveem a direção: 24 h depois do gatilho o preço andou +0,003 ATR, zero. Só o viés de tendência separa. Os custos comem 0,16 R por trade e 52% dos stops são na 1.ª hora.'),
 ('v6.1', '24/12', 'O mesmo um nível acima: gatilho em 4H, zonas D/W, viés obrigatório. Objetivo: stops 2× maiores, custos a metade, menos ruído.',
  'Custos caíram, bruto continua ≈ 0. 54% dos trades param na vela do gatilho ou na seguinte: a entrada logo a seguir ao sweep é cedo demais.'),
 ('v6.2', '24/12', 'Espera confirmação: a vela de 4H seguinte tem de fechar a favor; stop atrás do extremo das duas velas.',
  'Primeira variante positiva (+0,06 R), mas IC a cruzar zero e 9/18 trimestres. Teste da deriva: os shorts da estratégia dão +0,24 R e um short numa hora ao acaso da mesma moeda dá +0,23 R; os longs dão −0,20 R contra +0,08 R ao acaso. O momento escolhido pelas zonas vale −0,12 R (± 0,10) face ao acaso: o ganho é a queda das altcoins, não a leitura das zonas.'),
]
out = []
for v, d, ch, lesson in IT:
    R = json.load(open(os.path.join(OD, v, 'variants.json')))
    best = max(R, key=lambda k: R[k].get('net', -9) if R[k].get('n', 0) >= 300 else -9)
    b, m = R[best], R[MAIN]
    out.append(dict(v=v, date=d, change=ch, lesson=lesson, variants=len(R), best=best, best_net=b['net'], best_ci=b['ci'], best_q=b['q_pos'], best_n=b['n'],
                    main_net=m['net'], main_gross=m['gross'], main_ci=m['ci'], main_q=m['q_pos'], main_n=m['n'], main_rnd=m['rnd']))
M = dict(version='zonas-v6', title='Zonas e liquidez (v6)', status='em iteração', period='2022-01 a 2026-05 · 167 moedas',
         prereg='docs/estrategia-zonas-v6.md', iterations=out,
         flow=['Viés: tendência diária (fecho vs média de 50 dias)', 'Zonas do tempo maior: pivots semanais, diários e 4H, retângulo pavio–corpo',
               'Gatilho com fecho de vela: sweep e recuperação, ou quebra e reteste', 'Order flow como confirmação (absorção), nunca sozinho',
               'Stop na invalidação, atrás do extremo, com folga', 'Alvo na zona oposta; se não paga 3R já com custos, não há trade',
               'Risco 1% por trade, 2 entradas/dia, 3 posições, zona morre com 2 perdas'],
         gates=['≥ 300 trades', 'R líquido > 0 com limite inferior do IC > 0', '≥ 60% dos trimestres positivos', 'melhor do que entradas ao acaso'],
         verdict='Sem edge ao fim de 3 iterações: em 167 moedas, o momento escolhido pelas zonas não é melhor do que uma hora ao acaso. O que dá dinheiro na amostra é a tendência (viés), que já está em paper trading.',
         next='Parado à espera de decisão: mais iterações sobre as mesmas regras seriam ajustar ao ruído. Opções na conversa.')
json.dump(M, open(os.path.join(OD, 'summary.json'), 'w'), ensure_ascii=False, indent=1)
print(json.dumps(M, ensure_ascii=False)[:3000])
