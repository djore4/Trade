"""backtest/levels/run_sweep.py — estudo v3 (docs/estudo-confirmacao-btc.md).

    python3 -I backtest/levels/run_sweep.py            # descoberta (2023-01 a 2026-05)
    python3 -I backtest/levels/run_sweep.py --final    # período final, uma única vez
"""
import json, os, sys, time, warnings
warnings.filterwarnings('ignore')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import pandas as pd
import lightgbm as lgb
import engine as E
import run as R0
import sweep as S

VARIANTS = S.VARIANTS
log = R0.log


def features(d, cd):
    F = R0.features(d, cd)
    v, tb, c = d.v.to_numpy(), d.tb.to_numpy(), d.c.to_numpy()
    cs_v, cs_b = np.concatenate([[0], np.cumsum(v)]), np.concatenate([[0], np.cumsum(tb)])
    s0, i, side = cd.sweep0.to_numpy(), cd.arm.to_numpy(), cd.side.to_numpy()
    F['sw_depth'] = side * (cd.lvp - cd.ext) / cd.lvp
    F['sw_dur'] = i - s0 + 1
    F['conf_str'] = side * (c[i] - cd.lvp) / cd.lvp
    vv = cs_v[i + 1] - cs_v[s0]
    F['sw_imb'] = side * (2 * (cs_b[i + 1] - cs_b[s0]) - vv) / np.maximum(vv, 1e-9)
    pre = cs_v[s0] - cs_v[np.maximum(s0 - 60, 0)]
    F['sw_vol'] = (vv / F['sw_dur']) / np.maximum(pre / 60, 1e-9)
    F['risk_mkt'] = side * (cd.entry_0 - cd.ext) / cd.entry_0
    return F.astype('float32')


def walk(cd, F):
    tt = cd.t_arm
    preds = {v: np.full(len(cd), np.nan) for v in VARIANTS}
    imp = pd.Series(0.0, index=list(F.columns) + ['rr'])
    for qi in range(len(R0.QUARTERS) - 1):
        qs, qe = R0.QUARTERS[qi], R0.QUARTERS[qi + 1]
        tr_end = qs - pd.Timedelta(days=2)
        va_start = tr_end - pd.Timedelta(days=60)
        base_tr = (tt < va_start - pd.Timedelta(days=2)).to_numpy()
        base_va = ((tt >= va_start) & (tt < tr_end)).to_numpy()
        m_te = ((tt >= qs) & (tt < qe)).to_numpy()
        for v in VARIANTS:
            filled = cd[f'fill_{v}'].to_numpy() >= 0
            m_tr, m_va = base_tr & filled, base_va & filled
            if m_tr.sum() < 200 or m_va.sum() < 30:
                continue
            age = ((tr_end - tt[m_tr]).dt.total_seconds() / 86400).to_numpy()
            X = F.assign(rr=(F.tp1_d / cd[f'R_{v}'].fillna(cd['R_' + VARIANTS[0]])).to_numpy()).to_numpy(np.float32)
            y = cd[f'r_{v}'].clip(-1.5, 10).to_numpy(np.float32)
            dtr = lgb.Dataset(X[m_tr], y[m_tr], weight=0.5 ** (age / 365))
            dva = lgb.Dataset(X[m_va], y[m_va], reference=dtr)
            b = lgb.train(R0.PARAMS, dtr, 2000, valid_sets=[dva], callbacks=[lgb.early_stopping(80, verbose=False)])
            preds[v][m_te] = b.predict(X[m_te], num_iteration=b.best_iteration)
            g = b.feature_importance('gain')
            imp += pd.Series(g / max(g.sum(), 1e-9), index=imp.index)
        log(f'  {qs.date()}: treino {int(base_tr.sum())}, teste {int(m_te.sum())} candidatos')
    return preds, imp


def policy(cd, preds):
    P = np.column_stack([np.where(cd[f'fill_{v}'].to_numpy() >= 0, preds[v], np.nan) for v in VARIANTS])
    ok = ~np.isnan(P).all(axis=1)
    best = np.full(len(cd), -1)
    best[ok] = np.nanargmax(P[ok], axis=1)
    bp = np.full(len(cd), np.nan); bp[ok] = np.nanmax(P[ok], axis=1)
    sel = np.where(ok & (bp >= R0.MIN_PRED))[0]
    fills = np.array([cd[f'fill_{VARIANTS[best[k]]}'].iat[k] for k in sel], dtype=np.int64)
    rows, busy_until = [], -1
    for k, f in sorted(zip(sel, fills), key=lambda x: x[1]):
        if f <= busy_until:
            continue
        v = VARIANTS[best[k]]
        busy_until = f + int(cd[f'dur_{v}'].iat[k])
        Rv, r = float(cd[f'R_{v}'].iat[k]), float(cd[f'r_{v}'].iat[k])
        notional = R0.RISK_EUR / Rv
        scale = min(1.0, R0.MAX_LEV * R0.MARGIN / notional)
        rows.append(dict(t=cd.t_arm.iat[k], side=int(cd.side.iat[k]), var=v, pred=float(bp[k]), R=Rv, r=r,
                         out=int(cd[f'out_{v}'].iat[k]), eur=r * R0.RISK_EUR * scale, lev=notional * scale / R0.MARGIN))
    return pd.DataFrame(rows)


def label(v):
    return f"{'mercado' if v[0] == '0' else 'reteste'}, folga {S.BUFS[int(v[1])] * 100:.2f}%, stop p/ entrada {'após TP1' if v[2] == '0' else 'a meio'}"


def main():
    t0 = time.time()
    d = E.load_1m(R0.START, R0.END)
    lv = E.levels(d)
    res = {}
    for name, L in [('reais', lv), ('falsos', E.shifted(lv))]:
        cd = S.candidates(d, L)
        cd = cd[cd.t_arm >= pd.Timestamp('2023-01-01', tz='UTC')].reset_index(drop=True)
        F = features(d, cd)
        log(f'{name}: {len(cd)} confirmações ({time.time() - t0:.0f} s)')
        preds, imp = walk(cd, F)
        tr = policy(cd, preds)
        oos = cd[cd.t_arm >= R0.TEST_FROM]
        base = {v: dict(n=int((oos[f'fill_{v}'] >= 0).sum()), r=float(oos[f'r_{v}'].mean()),
                        stop=float((oos[f'out_{v}'] == 0).sum() / max(1, (oos[f'fill_{v}'] >= 0).sum())),
                        risk=float(oos[f'R_{v}'].median())) for v in VARIANTS}
        res[name] = dict(summary=R0.summary(tr), base=base, n=int(len(oos)), imp=imp.sort_values(ascending=False), trades=tr)
    report(res, time.time() - t0)


def report(res, secs):
    a, b = res['reais']['summary'], res['falsos']['summary']
    gates = {'1. ≥ 200 trades': a.get('n', 0) >= 200,
             '2. intervalo a 99% acima de 0': a.get('n', 0) >= 5 and a['lo'] > 0,
             '3. ≥ 60% dos trimestres positivos': a.get('q_pos', 0) >= 0.6,
             '4. reais melhores do que falsos': a.get('r', -9) > b.get('r', -9)}
    passed = all(gates.values())
    tag = 'final-2026-06_2026-11' if R0.FINAL else '2024-01_2026-05'
    L = [f'# Estudo v3 — entrada com confirmação depois da varridela, BTC ({"período final" if R0.FINAL else "descoberta"}, {tag})\n',
         'Regras fixadas antes de correr em `docs/estudo-confirmacao-btc.md`.\n', '## Veredicto\n',
         ('**Passa.**' if passed else '**Não passa.**') + ' ' + ' · '.join(f"{k}: {'sim' if v else 'não'}" for k, v in gates.items()), '']
    L.append(f"## Sem modelo: todas as confirmações fora da amostra ({res['reais']['n']} reais, {res['falsos']['n']} falsas)\n")
    L.append('| Variante | Trades | R médio (reais) | Stop total | Risco mediano | R médio (falsos) |\n|---|---|---|---|---|---|')
    for v in VARIANTS:
        x, y = res['reais']['base'][v], res['falsos']['base'][v]
        L.append(f"| {label(v)} | {x['n']} | {x['r']:+.3f} | {100 * x['stop']:.0f}% | {100 * x['risk']:.2f}% | {y['r']:+.3f} |")
    L.append('\n## Com modelo: política principal (variante com maior R previsto, entra se ≥ 0,10)\n')
    L.append('| | Níveis reais | Níveis falsos |\n|---|---|---|')
    for lbl, key, fmt in [('Trades', 'n', '{}'), ('Por semana', 'per_week', '{:.1f}'), ('R médio líquido', 'r', '{:+.3f}'),
                          ('Intervalo a 99% (inferior)', 'lo', '{:+.3f}'), ('Intervalo a 99% (superior)', 'hi', '{:+.3f}'),
                          ('Trades a ganhar', 'win', '{:.0%}'), ('Stop total', 'stop', '{:.0%}'), ('Trimestres positivos', 'q_pos', '{:.0%}'),
                          ('€ por mês (€1000, €20 por R)', 'eur_month', '{:+.0f}'), ('Pior mês (€)', 'worst_month', '{:+.0f}'),
                          ('Alavancagem mediana', 'lev_med', '{:.0f}×')]:
        f = lambda s: fmt.format(s[key]) if key in s and s[key] == s[key] else '—'
        L.append(f'| {lbl} | {f(a)} | {f(b)} |')
    if a.get('by_q'):
        L.append('\nR médio por trimestre (reais): ' + ', '.join(f'{k} {v:+.3f}' for k, v in a['by_q'].items()))
    L.append('\n## Variáveis que o modelo mais usou\n\n| Variável | Peso |\n|---|---|')
    imp = res['reais']['imp']
    for k, v in imp.head(15).items():
        L.append(f'| {k} | {100 * v / max(imp.sum(), 1e-9):.1f}% |')
    L.append(f'\nCorreu em {secs:.0f} s.')
    open(os.path.join(R0.OUT, f'confirmacao-btc-v3-{tag}.md'), 'w').write('\n'.join(L) + '\n')
    js = {k: dict(summary=v['summary'], base=v['base'], n=v['n'], importance={x: float(y) for x, y in v['imp'].head(30).items()}) for k, v in res.items()}
    js['gates'] = gates; js['passed'] = passed
    json.dump(js, open(os.path.join(R0.OUT, f'confirmacao-btc-v3-{tag}.json'), 'w'), indent=1, default=str)
    log(f'relatório: backtest/out/confirmacao-btc-v3-{tag}.md')


if __name__ == '__main__':
    main()
