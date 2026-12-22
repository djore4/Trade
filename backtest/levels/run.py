"""backtest/levels/run.py — estudo v2 (docs/estudo-niveis-btc.md): candidatos em níveis, modelo por variante,
validação progressiva trimestral, política principal, comparação com níveis falsos, critérios.

    python3 -I backtest/levels/run.py            # descoberta (2023-01 a 2026-05)
    python3 -I backtest/levels/run.py --final    # período final (jun–nov/2026), uma única vez
"""
import json, os, sys, time, warnings
warnings.filterwarnings('ignore')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import pandas as pd
import lightgbm as lgb
import engine as E

ROOT = E.ROOT
OUT = os.path.join(ROOT, 'out')
FINAL = '--final' in sys.argv
START, END = '2022-12-01', ('2026-12-01' if FINAL else '2026-06-01')
TEST_FROM = pd.Timestamp('2026-06-01' if FINAL else '2024-01-01', tz='UTC')
QUARTERS = (pd.DatetimeIndex([pd.Timestamp('2026-06-01', tz='UTC'), pd.Timestamp('2026-12-01', tz='UTC')]) if FINAL
            else pd.date_range('2024-01-01', '2026-06-01', freq='QS', tz='UTC').append(pd.DatetimeIndex([pd.Timestamp('2026-06-01', tz='UTC')])).unique())
VARIANTS = [f'{bi}{m}' for bi in range(len(E.BUFS)) for m in E.BE_MODES]
MIN_PRED = 0.10
RISK_EUR, MARGIN, MAX_LEV = 20.0, 1000.0, 25.0
PARAMS = dict(objective='l2', learning_rate=0.03, num_leaves=15, min_data_in_leaf=100, feature_fraction=0.7,
              bagging_fraction=0.8, bagging_freq=1, lambda_l2=10.0, verbose=-1, num_threads=4, seed=7)
log = lambda s: print(s, file=sys.stderr, flush=True)


def features(d, cd):
    c, v, tb = d.c.to_numpy(), d.v.to_numpy(), d.tb.to_numpy()
    i = cd.arm.to_numpy()
    side = cd.side.to_numpy()
    lc = np.log(c)
    F = pd.DataFrame(index=cd.index)
    F['side'] = side
    F['strength'] = cd.strength
    for b, name in [(1, 'm15'), (2, 'h1'), (4, 'h4'), (8, 'dia'), (16, 'sem')]:
        F[f'src_{name}'] = (cd.src.to_numpy() & b) > 0
    F['age_h'] = cd.age / 60
    F['touch'] = cd.touch
    F['nlev'] = cd.nlev
    F['dist_lv'] = side * (c[i] - cd.lvp) / cd.lvp
    F['tp1_d'] = side * (cd.tp1 - cd.entry) / cd.entry
    F['tp2_d'] = side * (cd.tp2 - cd.entry) / cd.entry
    cs_v, cs_b = np.concatenate([[0], np.cumsum(v)]), np.concatenate([[0], np.cumsum(tb)])
    r1 = np.diff(lc, prepend=lc[0])
    cs_r2 = np.concatenate([[0], np.cumsum(r1 ** 2)])
    for k in (15, 60, 240):
        j = np.maximum(i - k, 0)
        F[f'app_{k}'] = side * (lc[i] - lc[j])
        vv = cs_v[i + 1] - cs_v[j + 1]
        F[f'imb_{k}'] = side * (2 * (cs_b[i + 1] - cs_b[j + 1]) - vv) / np.maximum(vv, 1e-9)
        F[f'rv_{k}'] = np.sqrt((cs_r2[i + 1] - cs_r2[j + 1]) / k)
    j = np.maximum(i - 1440, 0)
    F['rv_1d'] = np.sqrt((cs_r2[i + 1] - cs_r2[j + 1]) / np.maximum(i - j, 1))
    F['vol15_vs_1d'] = (cs_v[i + 1] - cs_v[np.maximum(i - 15, 0) + 1]) / 15 / np.maximum((cs_v[i + 1] - cs_v[j + 1]) / np.maximum(i - j, 1), 1e-9)
    F['round1000'] = np.minimum(cd.lvp % 1000, 1000 - cd.lvp % 1000) / cd.lvp
    tarm = cd.t_arm + pd.Timedelta(minutes=1)
    F['hour'] = tarm.dt.hour + tarm.dt.minute / 60
    F['dow'] = tarm.dt.dayofweek
    # contexto de 15 min (última vela fechada)
    tab = pd.read_parquet(os.path.join(ROOT, '.cache', 'ml', 'table-final.parquet' if FINAL and os.path.exists(os.path.join(ROOT, '.cache', 'ml', 'table-final.parquet')) else 'table.parquet'))
    tab = tab[tab.symbol == 'BTCUSDT']
    ctx_cols = [x for x in tab.columns if x not in ('t', 'symbol', 'close') and not x.startswith(('ret_', 'y_'))]
    tab = tab.assign(td=(tab.t + pd.Timedelta(minutes=15)).astype('datetime64[ns, UTC]'))[['td'] + ctx_cols].sort_values('td')
    q = pd.DataFrame({'ta': tarm.astype('datetime64[ns, UTC]').to_numpy(), 'k': np.arange(len(cd))}).sort_values('ta')
    m = pd.merge_asof(q, tab, left_on='ta', right_on='td', direction='backward', tolerance=pd.Timedelta(hours=1)).sort_values('k')
    for col in ctx_cols:
        F[f'x_{col}'] = m[col].to_numpy()
    for col in ('x_r_15m', 'x_r_1h', 'x_r_4h', 'x_r_24h', 'x_r_3d', 'x_r_7d', 'x_imb_15m', 'x_imb_1h', 'x_imb_4h', 'x_btc_r_1h', 'x_btc_r_4h', 'x_btc_r_24h'):
        if col in F:
            F[col + '_s'] = F[col] * side
    return F.astype('float32')


def walk(cd, F):
    """Previsão fora da amostra por variante e trimestre."""
    tt = cd.t_arm
    filled = cd.fill.to_numpy() >= 0
    preds = {v: np.full(len(cd), np.nan) for v in VARIANTS}
    imp = pd.Series(0.0, index=list(F.columns) + ['rr'])
    for qi in range(len(QUARTERS) - 1):
        qs, qe = QUARTERS[qi], QUARTERS[qi + 1]
        tr_end = qs - pd.Timedelta(days=2)                     # trades de até 24 h + folga
        va_start = tr_end - pd.Timedelta(days=60)
        m_tr = filled & (tt < va_start - pd.Timedelta(days=2)).to_numpy()
        m_va = filled & ((tt >= va_start) & (tt < tr_end)).to_numpy()
        m_te = ((tt >= qs) & (tt < qe)).to_numpy()
        age = ((tr_end - tt[m_tr]).dt.total_seconds() / 86400).to_numpy()
        w = 0.5 ** (age / 365)
        for v in VARIANTS:
            X = F.assign(rr=F.tp1_d / cd[f'R_{v}'].fillna(cd['R_' + VARIANTS[0]]).to_numpy()).to_numpy(np.float32)
            y = cd[f'r_{v}'].clip(-1.5, 10).to_numpy(np.float32)
            dtr = lgb.Dataset(X[m_tr], y[m_tr], weight=w)
            dva = lgb.Dataset(X[m_va], y[m_va], reference=dtr)
            b = lgb.train(PARAMS, dtr, 2000, valid_sets=[dva], callbacks=[lgb.early_stopping(80, verbose=False)])
            preds[v][m_te] = b.predict(X[m_te], num_iteration=b.best_iteration)
            g = b.feature_importance('gain')
            imp += pd.Series(g / max(g.sum(), 1e-9), index=imp.index)
        log(f'  {qs.date()}: treino {m_tr.sum()}, teste {m_te.sum()} candidatos')
    return preds, imp


def policy(cd, preds):
    P = np.column_stack([preds[v] for v in VARIANTS])
    ok = ~np.isnan(P).all(axis=1)
    best = np.full(len(cd), -1)
    best[ok] = np.nanargmax(P[ok], axis=1)
    bp = np.where(ok, np.nanmax(np.where(np.isnan(P), -9, P), axis=1), np.nan)
    sel = ok & (bp >= MIN_PRED) & (cd.fill.to_numpy() >= 0)
    rows = []
    busy_until = -1
    for k in np.where(sel)[0][np.argsort(cd.fill.to_numpy()[sel], kind='stable')]:
        f = int(cd.fill.iat[k])
        if f <= busy_until:
            continue
        v = VARIANTS[best[k]]
        dur = int(cd[f'dur_{v}'].iat[k])
        busy_until = f + dur
        R = float(cd[f'R_{v}'].iat[k]); r = float(cd[f'r_{v}'].iat[k])
        notional = RISK_EUR / R
        scale = min(1.0, MAX_LEV * MARGIN / notional)
        rows.append(dict(t=cd.t_arm.iat[k], side=int(cd.side.iat[k]), var=v, pred=float(bp[k]), R=R, r=r,
                         out=int(cd[f'out_{v}'].iat[k]), eur=r * RISK_EUR * scale, lev=notional * scale / MARGIN))
    return pd.DataFrame(rows)


def boot(t, v, B=4000, seed=3, alpha=0.01):
    if len(v) < 5:
        return np.nan, np.nan
    wk = pd.to_datetime(pd.Series(t)).dt.tz_convert(None).dt.to_period('W').astype(str).to_numpy()
    s = pd.DataFrame({'w': wk, 'v': v}).groupby('w').v.agg(['sum', 'count'])
    sums, cnts = s['sum'].to_numpy(), s['count'].to_numpy()
    rng = np.random.default_rng(seed)
    ms = np.sort([sums[k].sum() / cnts[k].sum() for k in (rng.integers(0, len(s), len(s)) for _ in range(B))])
    return float(ms[int(alpha / 2 * B)]), float(ms[int((1 - alpha / 2) * B) - 1])


def summary(tr):
    if len(tr) == 0:
        return dict(n=0)
    lo, hi = boot(tr.t, tr.r.to_numpy())
    qtr = tr.groupby(tr.t.dt.tz_convert(None).dt.to_period('Q')).r.mean()
    mon = tr.groupby(tr.t.dt.tz_convert(None).dt.to_period('M')).eur.sum()
    weeks = max(1.0, (QUARTERS[-1] - QUARTERS[0]).days / 7)
    return dict(n=len(tr), per_week=len(tr) / weeks, r=float(tr.r.mean()), lo=lo, hi=hi,
                win=float((tr.r > 0).mean()), stop=float((tr.out == 0).mean()), tp2=float((tr.out == 2).mean()),
                q_pos=float((qtr > 0).mean()), by_q={str(k): round(float(x), 3) for k, x in qtr.items()},
                eur_month=float(mon.mean()), eur_total=float(tr.eur.sum()), lev_med=float(tr.lev.median()),
                worst_month=float(mon.min()) if len(mon) else 0.0)


def main():
    t0 = time.time()
    d = E.load_1m(START, END)
    lv = E.levels(d)
    res = {}
    for name, L in [('reais', lv), ('falsos', E.shifted(lv))]:
        cd = E.candidates(d, L)
        cd = cd[cd.t_arm >= pd.Timestamp('2023-01-01', tz='UTC')].reset_index(drop=True)
        F = features(d, cd)
        log(f'{name}: {len(cd)} candidatos, {(cd.fill >= 0).sum()} executados, {F.shape[1]} variáveis ({time.time() - t0:.0f} s)')
        preds, imp = walk(cd, F)
        tr = policy(cd, preds)
        oos = cd[cd.t_arm >= TEST_FROM]
        f = oos[oos.fill >= 0]
        base = {v: float(f[f'r_{v}'].mean()) for v in VARIANTS}
        res[name] = dict(summary=summary(tr), base=base, n_cand=int(len(oos)), n_fill=int(len(f)), imp=imp.sort_values(ascending=False), trades=tr)
    report(res, time.time() - t0)


def report(res, secs):
    a, b = res['reais']['summary'], res['falsos']['summary']
    gates = {
        '1. ≥ 200 trades': a.get('n', 0) >= 200,
        '2. R médio > 0 com intervalo a 99% acima de 0': a.get('n', 0) >= 5 and a['lo'] > 0,
        '3. ≥ 60% dos trimestres positivos': a.get('q_pos', 0) >= 0.6,
        '4. níveis reais melhores do que os falsos': a.get('r', -9) > b.get('r', -9),
    }
    passed = all(gates.values())
    tag = 'final-2026-06_2026-11' if FINAL else '2024-01_2026-05'
    L = [f'# Estudo v2 — trades em níveis no BTC ({"período final" if FINAL else "descoberta"}, {tag})\n',
         'Regras fixadas antes de correr em `docs/estudo-niveis-btc.md`. Velas de 1 min, ordem limite no nível, stop apertado atrás do nível, 2 parciais, stop para a entrada, sem reentrada. Custos sobre o valor total da posição.\n',
         '## Veredicto\n', ('**Passa.**' if passed else '**Não passa.**') + ' ' + ' · '.join(f"{k}: {'sim' if v else 'não'}" for k, v in gates.items()), '']
    L.append('## Sem modelo: todos os trades executados, por variante (R médio líquido)\n')
    L.append('| Variante | Níveis reais | Níveis falsos |\n|---|---|---|')
    for v in VARIANTS:
        L.append(f"| folga {E.BUFS[int(v[0])] * 100:.2f}%, stop p/ entrada {'após TP1' if v[1] == '0' else 'a meio do TP1'} | {res['reais']['base'][v]:+.3f} | {res['falsos']['base'][v]:+.3f} |")
    L.append(f"\nCandidatos fora da amostra: {res['reais']['n_cand']} (reais), dos quais {res['reais']['n_fill']} executados.\n")
    L.append('## Com modelo: política principal (variante com maior R previsto, entra se ≥ 0,10)\n')
    L.append('| | Níveis reais | Níveis falsos |\n|---|---|---|')
    def row(lbl, key, fmt):
        L.append(f"| {lbl} | {fmt(a[key]) if key in a else '—'} | {fmt(b[key]) if key in b else '—'} |")
    row('Trades', 'n', lambda x: f'{x}')
    row('Por semana', 'per_week', lambda x: f'{x:.1f}')
    row('R médio líquido', 'r', lambda x: f'{x:+.3f}')
    row('Intervalo a 99%', 'lo', lambda x: f'{x:+.3f}')
    row('', 'hi', lambda x: f'{x:+.3f}')
    row('Trades a ganhar', 'win', lambda x: f'{100 * x:.0f}%')
    row('Stop total', 'stop', lambda x: f'{100 * x:.0f}%')
    row('TP2 atingido', 'tp2', lambda x: f'{100 * x:.0f}%')
    row('Trimestres positivos', 'q_pos', lambda x: f'{100 * x:.0f}%')
    row('€ por mês (margem €1000, €20 por R)', 'eur_month', lambda x: f'{x:+.0f}')
    row('Pior mês (€)', 'worst_month', lambda x: f'{x:+.0f}')
    row('Alavancagem mediana', 'lev_med', lambda x: f'{x:.0f}×')
    if a.get('by_q'):
        L.append('\nR médio por trimestre (reais): ' + ', '.join(f'{k} {v:+.3f}' for k, v in a['by_q'].items()))
    L.append('\n## Variáveis que o modelo mais usou (níveis reais)\n')
    L.append('| Variável | Peso |\n|---|---|')
    imp = res['reais']['imp']
    for k, v in imp.head(15).items():
        L.append(f'| {k} | {100 * v / imp.sum():.1f}% |')
    L.append('\n## Limitações\n')
    L.append('- Binance como proxy da Bybit. Ordem conservadora dentro de cada vela de 1 min: com stops de 0,1–0,2%, a resolução real exigiria os trades um a um.')
    L.append('- A execução da ordem limite exige que o preço passe o nível; não modela a fila de ordens.')
    L.append(f'\nCorreu em {secs:.0f} s.')
    os.makedirs(OUT, exist_ok=True)
    open(os.path.join(OUT, f'niveis-btc-v2-{tag}.md'), 'w').write('\n'.join(L) + '\n')
    js = {k: dict(summary=v['summary'], base=v['base'], n_cand=v['n_cand'], n_fill=v['n_fill'], importance={x: float(y) for x, y in v['imp'].head(30).items()}) for k, v in res.items()}
    js['gates'] = gates; js['passed'] = passed
    json.dump(js, open(os.path.join(OUT, f'niveis-btc-v2-{tag}.json'), 'w'), indent=1, default=str)
    res['reais']['trades'].to_csv(os.path.join(ROOT, '.cache', f'niveis-trades-{tag}.csv'), index=False)
    log(f'relatório: backtest/out/niveis-btc-v2-{tag}.md')


if __name__ == '__main__':
    main()
