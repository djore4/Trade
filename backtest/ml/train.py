"""backtest/ml/train.py — o modelo descobre sozinho as combinações (LightGBM), com validação progressiva.

Para cada trimestre de 2024-T1 a 2026-T2 (até maio): treina só com o passado (de jan/2023 até ao início do trimestre,
menos um intervalo de segurança), com mais peso no passado recente (meia-vida de 1 ano), e prevê o trimestre.
O resultado fora da amostra, somado trimestre a trimestre, é a medida honesta.

Regra de negociação (fixada antes de correr): por horizonte, entra quando a previsão está no 2%, 5% ou 10% mais
extremo das previsões do próprio treino; uma posição de cada vez por moeda; custo de ida e volta 0,17% (base),
0,10% (maker) e 0,25% (conservador). "R" = movimento em unidades de volatilidade esperada (1 R ≈ 1 desvio).

Critérios: uma configuração (horizonte × limiar, 9 no total) passa se o R médio depois de custos base tiver o limite
inferior do intervalo a 99,4% (Bonferroni 0,05/9) acima de 0 e for positiva em ≥ 60% dos trimestres. Depois, e só
então, o período final (jun–nov/2026) corre uma vez.

    python3 -I backtest/ml/train.py
"""
import json, os, sys, time
import numpy as np
import pandas as pd
import lightgbm as lgb

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TABLE = os.path.join(ROOT, '.cache', 'ml', 'table.parquet')
OUT = os.path.join(ROOT, 'out')
HORIZONS = {'1h': 4, '4h': 16, '24h': 96}
QUANTS = [0.02, 0.05, 0.10]
COSTS = {'maker': 0.0010, 'base': 0.0017, 'conservador': 0.0025}
TRAIN_FROM = pd.Timestamp('2023-01-01', tz='UTC')
QUARTERS = pd.date_range('2024-01-01', '2026-06-01', freq='QS', tz='UTC')
END = pd.Timestamp('2026-06-01', tz='UTC')
HALF_LIFE_D = 365
PARAMS = dict(objective='l2', learning_rate=0.03, num_leaves=63, min_data_in_leaf=5000, feature_fraction=0.7,
              bagging_fraction=0.7, bagging_freq=1, lambda_l2=10.0, verbose=-1, num_threads=4, seed=7)
log = lambda s: print(s, file=sys.stderr, flush=True)


def main():
    t0 = time.time()
    df = pd.read_parquet(TABLE)
    df = df[df.t >= TRAIN_FROM].reset_index(drop=True)
    drop = {'t', 'symbol', 'close'} | {c for c in df.columns if c.startswith(('ret_', 'y_'))}
    feats = [c for c in df.columns if c not in drop]
    df['vol24_log'] = np.log(df.vol24)
    feats = [c for c in feats if c != 'vol24'] + ['vol24_log']
    log(f'{len(df)} linhas, {len(feats)} variáveis ({time.time() - t0:.0f} s)')
    X = df[feats].to_numpy(np.float32)
    tt = df.t.dt.tz_convert(None).to_numpy()
    res = {}
    imp = pd.Series(0.0, index=feats)
    for hname, H in HORIZONS.items():
        y = df[f'y_{hname}'].clip(-5, 5).to_numpy(np.float32)
        pred = np.full(len(df), np.nan, np.float32)
        thr = {q: np.full(len(df), np.nan, np.float32) for q in QUANTS}
        for qi in range(len(QUARTERS) - 1):
            qs, qe = QUARTERS[qi], min(QUARTERS[qi + 1], END)
            gap = pd.Timedelta(minutes=15 * H) + pd.Timedelta(days=1)
            tr_end = qs - gap
            va_start = tr_end - pd.Timedelta(days=60)
            m_tr = (tt < (va_start - gap).to_datetime64()) & ~np.isnan(y)
            m_va = (tt >= va_start.to_datetime64()) & (tt < tr_end.to_datetime64()) & ~np.isnan(y)
            m_te = (tt >= qs.to_datetime64()) & (tt < qe.to_datetime64())
            idx_tr = np.where(m_tr)[0][::2]                  # metade das linhas (vizinhas quase iguais)
            age = (tr_end.to_datetime64() - tt[idx_tr]) / np.timedelta64(1, 'D')
            w = 0.5 ** (age / HALF_LIFE_D)
            dtr = lgb.Dataset(X[idx_tr], y[idx_tr], weight=w, feature_name=feats, free_raw_data=True)
            dva = lgb.Dataset(X[m_va], y[m_va], reference=dtr)
            bst = lgb.train(PARAMS, dtr, num_boost_round=1500, valid_sets=[dva], callbacks=[lgb.early_stopping(60, verbose=False)])
            pred[m_te] = bst.predict(X[m_te], num_iteration=bst.best_iteration)
            ptr = bst.predict(X[idx_tr[::10]], num_iteration=bst.best_iteration)
            for q in QUANTS:
                thr[q][m_te] = np.quantile(np.abs(ptr), 1 - q)
            imp += pd.Series(bst.feature_importance('gain'), index=feats) / max(1, bst.feature_importance('gain').sum())
            log(f'  {hname} {qs.date()}: {m_tr.sum() // 2} treino, {bst.best_iteration} árvores, {m_te.sum()} teste ({time.time() - t0:.0f} s)')
        df[f'pred_{hname}'] = pred
        for q in QUANTS:
            df[f'thr_{hname}_{q}'] = thr[q]
    df[['t', 'symbol', 'vol24'] + [f'ret_{h}' for h in HORIZONS] + [f'y_{h}' for h in HORIZONS] + [c for c in df.columns if c.startswith(('pred_', 'thr_'))]].to_parquet(os.path.join(ROOT, '.cache', 'ml', 'oos.parquet'))
    report(df, imp.sort_values(ascending=False))
    log(f'feito em {time.time() - t0:.0f} s')


def boot(t, v, B=3000, seed=11, alpha=0.006):
    if len(v) < 5:
        return np.nan, np.nan, np.nan
    wk = pd.Series(v).groupby((pd.to_datetime(pd.Series(t), utc=True).astype('datetime64[ns, UTC]').astype('int64') // (7 * 86400 * 10**9)).values)
    blocks = [g.to_numpy() for _, g in wk]
    rng = np.random.default_rng(seed)
    sums = np.array([b.sum() for b in blocks]); cnts = np.array([len(b) for b in blocks])
    ms = []
    for _ in range(B):
        k = rng.integers(0, len(blocks), len(blocks))
        ms.append(sums[k].sum() / cnts[k].sum())
    ms = np.sort(ms)
    return float(np.mean(v)), float(ms[int(alpha / 2 * B)]), float(ms[int((1 - alpha / 2) * B) - 1])


def trades(df, h, H, q):
    """Uma posição de cada vez por moeda: depois de entrar, espera H velas."""
    p, th = df[f'pred_{h}'].to_numpy(), df[f'thr_{h}_{q}'].to_numpy()
    sel = (~np.isnan(p)) & (np.abs(p) >= th) & (~np.isnan(df[f'ret_{h}'].to_numpy()))
    sel &= ~np.isnan(df.vol24.to_numpy())
    d = df.loc[sel, ['t', 'symbol', 'vol24', f'ret_{h}', f'pred_{h}']].sort_values(['symbol', 't'])
    keep = []
    for _, g in d.groupby('symbol'):
        nxt = None
        for i, t in zip(g.index, g.t):
            if nxt is None or t >= nxt:
                keep.append(i); nxt = t + pd.Timedelta(minutes=15 * H)
    d = d.loc[keep].sort_values('t')
    side = np.sign(d[f'pred_{h}'].to_numpy())
    unit = d.vol24.to_numpy() * np.sqrt(H)
    g = side * d[f'ret_{h}'].to_numpy()
    out = pd.DataFrame({'t': d.t.to_numpy(), 'symbol': d.symbol.to_numpy(), 'side': side, 'gross': g, 'unit': unit})
    for k, c in COSTS.items():
        out[f'r_{k}'] = (g - c) / unit
        out[f'net_{k}'] = g - c
    return out


def report(df, imp):
    rows, L = [], []
    oos = df[~df[f'pred_1h'].isna()]
    weeks = (oos.t.max() - oos.t.min()).days / 7
    ic = {}
    for h in HORIZONS:
        d = oos[['t', f'pred_{h}', f'y_{h}']].dropna()
        daily = d.groupby(d.t.dt.date).apply(lambda g: g[f'pred_{h}'].corr(g[f'y_{h}'], method='spearman'))
        ic[h] = (float(daily.mean()), float(daily.mean() / daily.std() * np.sqrt(len(daily))))
    for h, H in HORIZONS.items():
        for q in QUANTS:
            tr = trades(oos, h, H, q)
            if len(tr) < 5:
                continue
            m, lo, hi = boot(tr.t, tr.r_base.to_numpy())
            qtr = tr.groupby(tr.t.dt.to_period('Q')).r_base.mean()
            mon = tr.groupby(tr.t.dt.to_period('M')).r_base.sum()
            rows.append(dict(h=h, q=q, n=len(tr), per_week=len(tr) / weeks, hit=float((tr.gross > 0).mean()),
                             gross_pct=float(tr.gross.mean() * 100), net_pct=float(tr.net_base.mean() * 100),
                             r_maker=float(tr.r_maker.mean()), r_base=m, lo=lo, hi=hi, r_cons=float(tr.r_conservador.mean()),
                             q_pos=float((qtr > 0).mean()), r_month=float(mon.mean()),
                             passes=bool(lo > 0 and (qtr > 0).mean() >= 0.6), by_q={str(k): round(float(v), 4) for k, v in qtr.items()}))
    best = max(rows, key=lambda r: r['r_base']) if rows else None
    L.append('# Modelo que descobre sozinho (LightGBM), validação progressiva 2024-01 a 2026-05\n')
    L.append(f'{len(df):,} linhas (20 moedas, a cada 15 min). Retreino trimestral só com o passado, mais peso no último ano. Variáveis: preço e volume em vários prazos, fluxo comprador/vendedor, OI, rácios long/short, funding, BTC, ranking entre moedas, horas, Fear & Greed, VIX.\n')
    L.append('## Veredicto\n')
    L.append('**Passa** numa ou mais configurações (falta o período final).' if any(r['passes'] for r in rows) else '**Não passa.** Nenhuma configuração tem resultado positivo depois de custos com a confiança exigida.')
    L.append('\n## Capacidade de previsão (correlação de ordem diária entre previsão e movimento seguinte)\n')
    L.append('| Horizonte | IC médio | t |\n|---|---|---|')
    for h, (a, b) in ic.items():
        L.append(f'| {h} | {a:.4f} | {b:.1f} |')
    L.append('\n## Negociação teórica fora da amostra\n')
    L.append('R = movimento em unidades de volatilidade esperada. Intervalo a 99,4% (Bonferroni para 9 configurações).\n')
    L.append('| Horizonte | Limiar | Trades | Por semana | Acerto | Bruto % | Líquido % | R maker | R base [99,4%] | R conservador | Trim. positivos | R por mês | Passa |')
    L.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for r in rows:
        L.append(f"| {r['h']} | {int(r['q'] * 100)}% | {r['n']} | {r['per_week']:.0f} | {100 * r['hit']:.1f}% | {r['gross_pct']:.3f} | {r['net_pct']:.3f} | {r['r_maker']:.3f} | {r['r_base']:.3f} [{r['lo']:.3f}; {r['hi']:.3f}] | {r['r_cons']:.3f} | {100 * r['q_pos']:.0f}% | {r['r_month']:.1f} | {'sim' if r['passes'] else 'não'} |")
    if best:
        L.append(f"\nMelhor configuração: {best['h']}, {int(best['q'] * 100)}%. Por trimestre (R médio): " + ', '.join(f'{k} {v:+.3f}' for k, v in best['by_q'].items()))
        if best['r_month'] > 0:
            L.append(f"\nCom 1% de risco por unidade de R, {best['r_month']:.1f} R por mês seriam {best['r_month']:.1f}% do capital por mês (sem juros compostos nem limite de posições simultâneas). Para 2000 €/mês seriam precisos cerca de {2000 / (best['r_month'] / 100):,.0f} €.")
    L.append('\n## Variáveis que o modelo mais usou (ganho médio)\n')
    L.append('| Variável | Peso |\n|---|---|')
    tot = imp.sum()
    for k, v in imp.head(20).items():
        L.append(f'| {k} | {100 * v / tot:.1f}% |')
    L.append('\n## Limitações\n')
    L.append('- Preços e métricas da Binance (proxy da Bybit); lista de moedas de hoje (viés de sobrevivência).')
    L.append('- Saída por tempo (1 h, 4 h, 24 h), sem stop nem alvo; o stop e o alvo ótimos são o passo seguinte, se houver sinal.')
    L.append('- Uma posição de cada vez por moeda, mas várias moedas ao mesmo tempo: o R por mês ignora o limite de exposição.')
    os.makedirs(OUT, exist_ok=True)
    open(os.path.join(OUT, 'ml-v1-2024-01_2026-05.md'), 'w').write('\n'.join(L) + '\n')
    json.dump(dict(version='ml-v1', ic=ic, rows=rows, importance={k: float(v) for k, v in imp.head(40).items()}), open(os.path.join(OUT, 'ml-v1-2024-01_2026-05.json'), 'w'), indent=1)
    log('relatório: backtest/out/ml-v1-2024-01_2026-05.md')


if __name__ == '__main__':
    main()
