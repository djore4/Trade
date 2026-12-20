// _shared/cs-universe.ts — lógica pura do Asset Universe Engine (Bybit, perpétuos USDT).
//
// Três níveis (doc. "Asset Universe Engine"):
//  1. Descoberta: catálogo de TODOS os contratos lineares USDT, com estado e mudanças de estado.
//  2. Snapshots: liquidez e custo de execução de cada contrato a cada 6 h (volume, OI, spread, profundidade).
//  3. Elegibilidade: NÃO é automática nesta versão. Primeiro junta-se a distribuição real das métricas;
//     os limites saem dela e ficam versionados em cs_universe (list_name = versão da regra).
// Nada disto decide long/short: só diz onde vale a pena olhar.
import { coinOf, isCryptoInstrument } from './cs-symbols.ts';

export const SNAPSHOT_METHOD = 'uv-snap-v1 · bybit v5 tickers + orderbook(200) top 60';
export const OBSERVATION_DAYS = 60;   // contrato novo fica em observação até ter este histórico
export const DEPTH_TOP = 60;          // profundidade só para os N mais negociados (pedidos por contrato)

export type State = 'descoberto' | 'observacao' | 'ativo' | 'suspenso' | 'retirado';

export interface CatalogRow {
  symbol: string; base_coin: string; quote_coin: string; contract_type: string; status: string;
  is_crypto: boolean; launch_at: string | null; delivery_at: string | null; state: State; meta: Record<string, unknown>;
}

const iso = (ms: unknown) => { const n = Number(ms); return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : null; };

// Estado do contrato a partir do estado na exchange e da idade.
export function stateOf(status: string, launchAt: string | null, now: number): State {
  if (status === 'PreLaunch') return 'descoberto';
  if (status === 'Trading') {
    const age = launchAt ? now - Date.parse(launchAt) : Infinity;
    return age < OBSERVATION_DAYS * 86_400_000 ? 'observacao' : 'ativo';
  }
  if (['Settling', 'Delivering', 'Closed'].includes(status)) return 'retirado';
  return 'suspenso';
}

// Só perpétuos lineares liquidados em USDT.
export function catalogFrom(instruments: any[], now: number): CatalogRow[] {
  return instruments
    .filter((it) => it.quoteCoin === 'USDT' && it.settleCoin === 'USDT' && it.contractType === 'LinearPerpetual')
    .map((it) => {
      const launch = iso(it.launchTime);
      return {
        symbol: it.symbol, base_coin: it.baseCoin ?? coinOf(it.symbol), quote_coin: it.quoteCoin, contract_type: it.contractType,
        status: it.status, is_crypto: isCryptoInstrument(it.symbolType, it.baseCoin ?? coinOf(it.symbol)),
        launch_at: launch, delivery_at: iso(it.deliveryTime), state: stateOf(it.status, launch, now),
        meta: { symbolType: it.symbolType ?? null, fundingInterval: it.fundingInterval ?? null, tickSize: it.priceFilter?.tickSize ?? null, maxLeverage: it.leverageFilter?.maxLeverage ?? null },
      };
    });
}

// Contratos que existiam no catálogo e deixaram de aparecer → retirados.
export function vanished(prev: { symbol: string; state: string }[], cur: CatalogRow[]): string[] {
  const now = new Set(cur.map((c) => c.symbol));
  return prev.filter((p) => !now.has(p.symbol) && p.state !== 'retirado').map((p) => p.symbol);
}

export interface SnapshotRow {
  snapshot_at: string; symbol: string; price: number | null; turnover_24h: number | null; volume_24h: number | null;
  oi_value: number | null; funding_rate: number | null; bid: number | null; ask: number | null; spread_bps: number | null;
  depth_05_usd: number | null; depth_1_usd: number | null; method: string;
}
const num = (x: unknown) => { const n = parseFloat(String(x)); return Number.isFinite(n) ? n : null; };

export function snapshotFrom(t: any, at: string): SnapshotRow {
  const bid = num(t.bid1Price), ask = num(t.ask1Price);
  const mid = bid && ask ? (bid + ask) / 2 : null;
  return {
    snapshot_at: at, symbol: t.symbol, price: num(t.lastPrice), turnover_24h: num(t.turnover24h), volume_24h: num(t.volume24h),
    oi_value: num(t.openInterestValue), funding_rate: num(t.fundingRate), bid, ask,
    spread_bps: mid && ask! >= bid! ? (ask! - bid!) / mid * 1e4 : null, depth_05_usd: null, depth_1_usd: null, method: SNAPSHOT_METHOD,
  };
}

// Profundidade em USDT a ±pct do preço médio. Conta o lado MAIS FINO (é esse que limita uma saída).
export function depthUsd(book: { b: [string, string][]; a: [string, string][] }, pct: number): number | null {
  const bb = num(book.b?.[0]?.[0]), ba = num(book.a?.[0]?.[0]);
  if (!bb || !ba) return null;
  const mid = (bb + ba) / 2, lo = mid * (1 - pct / 100), hi = mid * (1 + pct / 100);
  let bid = 0, ask = 0;
  for (const [p, q] of book.b) { const P = +p; if (P < lo) break; bid += P * +q; }
  for (const [p, q] of book.a) { const P = +p; if (P > hi) break; ask += P * +q; }
  return Math.min(bid, ask);
}
