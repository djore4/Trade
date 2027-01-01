"""Descarrega pageviews da Wikipedia e velas diárias BTC/ETH (Coinbase) para backtest/.cache/atencao."""
import json, os, time, subprocess, datetime as dt
from urllib.parse import quote
D = os.path.join(os.path.dirname(__file__), '..', '.cache', 'atencao')
FIM = '2026-12-30'
ARTIGOS = [(l, 'Bitcoin') for l in ('en', 'es', 'pt', 'de', 'fr', 'it', 'tr')] + [('ru', 'Биткойн'), ('ja', 'ビットコイン')] + \
    [('en', a) for a in ('Cryptocurrency', 'Coinbase', 'Blockchain', 'Ethereum', 'Stock_market', 'Inflation', 'S&P_500', 'Gold', 'Interest_rate')]

def get(url):
    r = subprocess.run(['curl', '-sS', '-m', '30', '-A', 'AttentionIndexResearch/0.1 (generic research client) curl/8', url], capture_output=True)
    try: return json.loads(r.stdout)
    except ValueError: return None

def nome(l, a): return os.path.join(D, 'wiki', f'{l}.{quote(a, safe="")}.json')

def wiki():
    for l, a in ARTIGOS:
        f = nome(l, a)
        try:
            if json.load(open(f)).get('items'): continue
        except (OSError, ValueError): pass
        for t in range(8):
            j = get(f'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/{l}.wikipedia/all-access/user/{quote(a, safe="")}/daily/2015070100/{FIM.replace("-", "")}00')
            if j and j.get('items'): json.dump(j, open(f, 'w')); break
            time.sleep(6)
        print(l, a, 'ok' if j and j.get('items') else 'FALHOU', flush=True)

def velas():
    for p, ini in (('BTC-USD', '2015-07-20'), ('ETH-USD', '2016-05-18')):
        f = os.path.join(D, p + '.json')
        if os.path.exists(f): continue
        out, d, fim = {}, dt.date.fromisoformat(ini), dt.date.fromisoformat(FIM)
        while d <= fim:
            e = min(d + dt.timedelta(days=290), fim)
            j = get(f'https://api.exchange.coinbase.com/products/{p}/candles?granularity=86400&start={d}&end={e}')
            if not isinstance(j, list): print(p, d, j); time.sleep(2); continue
            out.update({str(dt.datetime.fromtimestamp(x[0], dt.timezone.utc).date()): x[4] for x in j})
            d = e + dt.timedelta(days=1); time.sleep(.3)
        json.dump(out, open(f, 'w')); print(p, len(out), min(out), max(out), flush=True)

if __name__ == '__main__':
    os.makedirs(os.path.join(D, 'wiki'), exist_ok=True); velas(); wiki()
