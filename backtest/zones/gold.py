"""backtest/zones/gold.py — as regras v6 no ouro (o mercado de origem do método).
PAXGUSDT (spot Binance, token 1:1 com ouro físico) de 2020-08 a 2026-05, só dias úteis (fim de semana = mercado de ouro fechado).
Custos de ouro (CFD/futuros): 0,03% por lado a mercado, 0,01% no alvo; sensibilidade com custos de cripto.
Comparação fidedigna: mesmo lado, stop e alvo numa hora ao acaso (±15 dias)."""
import os, sys, json, warnings; warnings.filterwarnings('ignore')
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import engine as Z
import run as RUN
LOCK = pd.Timestamp('2026-06-01', tz='UTC')
CFG = {'v6.0': (1, 7, 0), 'v6.1': (4, 6, 0), 'v6.2': (4, 6, 1)}
COSTS = {'ouro': (0.0003, 0.0001, 0.00002), 'cripto': (Z.TAKER + Z.SLIP, Z.MAKER, Z.FUND_8H)}


def load_gold(sym='PAXGUSDT'):
    d = Z.load(sym)
    wk = d.t.dt.dayofweek >= 5
    d.loc[wk, ['o', 'h', 'l', 'c']] = np.nan
    return d


def set_costs(name):
    fin, mk, fu = COSTS[name]
    Z.FEE_IN = Z.FEE_STOP = fin; Z.MAKER = mk; Z.FUND_8H = fu


def rnd_time(T, d, n_draw=30, seed=7):
    db = Z.to_bars(d, Z.BAR_H); o, h, l, c = (db[k].to_numpy() for k in 'ohlc'); n = len(c)
    rng = np.random.default_rng(seed); fb = Z.FUND_8H * Z.BAR_H / 8; span = Z.nb(24 * 15); out = []
    for x in T.itertuples():
        sp = x.risk - Z.FEE_IN - Z.FEE_STOP; tp = abs(x.tgt - x.entry) / x.entry; rs = []
        for _ in range(n_draw):
            k = int(np.clip(x.i + 1 + rng.integers(-span, span + 1), 50, n - 50)); e = o[k]
            if e != e: continue
            p, R, *_ = Z.simulate(o, h, l, c, k, x.side, e, e * (1 - x.side * sp), e * (1 + x.side * tp), bool(x.be), Z.nb(Z.HOLD), fb)
            rs.append(p / R)
        out.append(np.mean(rs) if rs else np.nan)
    return np.array(out)


if __name__ == '__main__':
    d0 = load_gold(); res = {}
    for tag, (bh, bits, conf) in CFG.items():
        Z.BAR_H, Z.ZONE_BITS, Z.CONFIRM = bh, bits, conf
        for cn in COSTS:
            set_costs(cn)
            C, d = Z.candidates('PAXGUSDT', d0.copy())
            C = C[(C.t >= pd.Timestamp('2021-01-01', tz='UTC')) & (C.t < LOCK)].reset_index(drop=True)
            parts = []
            for b in RUN.BUFS:
                for be in RUN.BES:
                    E = Z.evaluate(C, d, b, be, rnd_seed=int(b * 100) + be); E['buf'] = b; E['be'] = be; parts.append(E)
            A = pd.concat(parts).reset_index(drop=True)
            R = {vid: RUN.stats(*Z.portfolio(V)) for vid, V in RUN.variants(A)}
            main = 'vies-AB-sem-f0.25-alvo'; ok = {k: v for k, v in R.items() if v.get('n', 0) >= 60}
            best = max(ok, key=lambda k: ok[k]['net']) if ok else main
            # comparação fidedigna na principal e na melhor (pool de candidatos, sem carteira)
            fair = {}
            for nm, vid in (('principal', main), ('melhor', best)):
                V = dict(RUN.variants(A))[vid]
                if len(V) < 10: continue
                rt = rnd_time(V, d0); dl = V.r.to_numpy() - rt
                fair[nm] = dict(vid=vid, n=len(V), r=round(float(V.r.mean()), 3), r_time=round(float(np.nanmean(rt)), 3),
                                diff=round(float(np.nanmean(dl)), 3), se2=round(float(2 * np.nanstd(dl) / np.sqrt(len(dl))), 3),
                                long=round(float(V.r[V.side > 0].mean()), 3), short=round(float(V.r[V.side < 0].mean()), 3))
            res[f'{tag}-{cn}'] = dict(main=R[main], best_id=best, best=R[best], fair=fair, n_variants=len(R))
            m, b_ = R[main], R[best]
            print(f"{tag} custos {cn}: principal n={m.get('n')} net={m.get('net')} ci={m.get('ci')} q={m.get('q_pos')} | melhor {best} n={b_.get('n')} net={b_.get('net')} ci={b_.get('ci')} q={b_.get('q_pos')}", flush=True)
            for k, v in fair.items(): print('   ', k, v, flush=True)
    json.dump(res, open(os.path.join(Z.ROOT, '.cache', 'zones', 'gold.json'), 'w'), indent=1, ensure_ascii=False, default=str)
