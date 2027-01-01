// backtest/universe/load.ts — carrega as séries de 1 h do universo de investigação (rede + cache em disco).
// Partilhado pelo scan de features e pelo backtest de carteiras, para os dois verem exatamente os mesmos dados.
//   dyn  = universo point-in-time da Binance (RULE_V1: top 50 por liquidez, revisto à segunda, inclui retirados)
//   core = lista fixa de hoje (referência; tem enviesamento de sobrevivência)
import { loadSeriesBinance, pool } from '../binance.ts';
import { CORE } from '../universe.ts';
import type { Series1h } from '../../supabase/functions/_shared/features/registry.ts';
import { buildUniverse, loadDailyUniverse, memberFn, RULE_V1, type Membership } from './binance.ts';

const DAY = 86_400_000;

export interface UniverseData {
  series: Series1h[];
  btc: Series1h | null;
  member?: (symbol: string, t: number) => boolean;   // undefined = todas as moedas, sempre
  mem: Membership[];
  note: string;
}

export async function loadUniverseSeries(o: {
  fromMs: number; toMs: number; dyn: boolean; symbols?: string[]; oi?: boolean; cacheDir: string; log?: (s: string) => void;
  warmupDays?: number;
  tailDays?: number;     // dias de preços depois de a moeda sair do universo (2 chega só para rebalancear à quarta)
}): Promise<UniverseData> {
  const log = o.log ?? (() => {}), warm = (o.warmupDays ?? 35) * DAY;
  let ranges: { symbol: string; from: number; to: number }[];
  let member: UniverseData['member'], mem: Membership[] = [], note = '';
  if (o.dyn) {
    const daily = await loadDailyUniverse(o.fromMs - 70 * DAY, o.toMs, o.cacheDir, log);
    const u = buildUniverse(daily, o.fromMs - 7 * DAY, o.toMs);
    mem = u.mem; member = memberFn(mem);
    const by = new Map<string, { symbol: string; from: number; to: number }>();
    for (const m of mem) {
      const r = by.get(m.symbol);
      if (r) { r.from = Math.min(r.from, m.from); r.to = Math.max(r.to, m.to); } else by.set(m.symbol, { symbol: m.symbol, from: m.from, to: m.to });
    }
    if (!by.has('BTCUSDT')) by.set('BTCUSDT', { symbol: 'BTCUSDT', from: o.fromMs, to: o.toMs });
    ranges = [...by.values()];
    const sizes = u.rebal.map((r) => r.members.length);
    note = `universo point-in-time Binance (${RULE_V1.id}: top ${RULE_V1.topN}, mediana 30 d ≥ ${RULE_V1.floorUsd / 1e6} M$, idade ≥ ${RULE_V1.minAgeDays} d, revisto à segunda-feira) · ` +
      `${ranges.length} moedas diferentes ao longo do período · ${Math.min(...sizes)}–${Math.max(...sizes)} membros por semana`;
  } else {
    const symbols = o.symbols ?? CORE;
    ranges = symbols.map((s) => ({ symbol: s, from: o.fromMs, to: o.toMs }));
    note = `lista core (${symbols.length} moedas, a de hoje — referência)`;
  }
  log(note);
  const loaded = await pool(ranges, 4, async (r): Promise<Series1h | null> => {   // 4 moedas de cada vez; a ordem mantém-se
    try {
      const x = await loadSeriesBinance(r.symbol, Math.max(o.fromMs, r.from) - warm, Math.min(o.toMs, r.to) + (o.tailDays ?? 2) * DAY, o.cacheDir, log, { k15: false, metrics: o.oi ?? false });
      return x.k60.length ? { symbol: r.symbol, k60: x.k60, funding: x.funding, oi: x.oi } : null;
    } catch (e) { log(`${r.symbol}: falhou (${(e as Error).message})`); return null; }
  });
  const series = loaded.filter((x): x is Series1h => x != null);
  return { series, btc: series.find((s) => s.symbol === 'BTCUSDT') ?? null, member, mem, note };
}

// Commit e estado do código, para registar em cada relatório.
export async function gitStamp(paths = ['backtest', 'supabase/functions/_shared']): Promise<string> {
  const git = async (...args: string[]) => {
    try { const o = await new Deno.Command('git', { args, stdout: 'piped', stderr: 'null' }).output(); return new TextDecoder().decode(o.stdout).trim(); } catch (_e) { return ''; }
  };
  return ((await git('rev-parse', '--short', 'HEAD')) || '?') + ((await git('status', '--porcelain', '--', ...paths)) ? ' + alterações locais' : '');
}
