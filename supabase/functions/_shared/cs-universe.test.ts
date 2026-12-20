import { assertEquals, assertAlmostEquals } from 'jsr:@std/assert@1';
import { catalogFrom, depthUsd, snapshotFrom, stateOf, vanished } from './cs-universe.ts';

const NOW = Date.UTC(2026, 11, 20);
const DAY = 86_400_000;
Deno.test('universo: estado do contrato (observação, ativo, retirado, suspenso)', () => {
  assertEquals(stateOf('Trading', new Date(NOW - 10 * DAY).toISOString(), NOW), 'observacao');
  assertEquals(stateOf('Trading', new Date(NOW - 400 * DAY).toISOString(), NOW), 'ativo');
  assertEquals(stateOf('PreLaunch', null, NOW), 'descoberto');
  assertEquals(stateOf('Closed', null, NOW), 'retirado');
  assertEquals(stateOf('Settling', null, NOW), 'retirado');
  assertEquals(stateOf('Halted', null, NOW), 'suspenso');
});
Deno.test('universo: catálogo só com perpétuos USDT e marca não-cripto', () => {
  const inst = [
    { symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', settleCoin: 'USDT', contractType: 'LinearPerpetual', status: 'Trading', launchTime: String(NOW - 900 * DAY) },
    { symbol: 'NEWUSDT', baseCoin: 'NEW', quoteCoin: 'USDT', settleCoin: 'USDT', contractType: 'LinearPerpetual', status: 'Trading', launchTime: String(NOW - 3 * DAY) },
    { symbol: 'XAUTUSDT', baseCoin: 'XAUT', quoteCoin: 'USDT', settleCoin: 'USDT', contractType: 'LinearPerpetual', status: 'Trading', launchTime: String(NOW - 900 * DAY) },
    { symbol: 'BTCUSDC', baseCoin: 'BTC', quoteCoin: 'USDC', settleCoin: 'USDC', contractType: 'LinearPerpetual', status: 'Trading' },
    { symbol: 'BTCUSDT-27MAR27', baseCoin: 'BTC', quoteCoin: 'USDT', settleCoin: 'USDT', contractType: 'LinearFutures', status: 'Trading' },
  ];
  const c = catalogFrom(inst, NOW);
  assertEquals(c.map((x) => x.symbol), ['BTCUSDT', 'NEWUSDT', 'XAUTUSDT']);
  assertEquals(c.map((x) => x.state), ['ativo', 'observacao', 'ativo']);
  assertEquals(c.find((x) => x.symbol === 'XAUTUSDT')!.is_crypto, false);
  assertEquals(vanished([{ symbol: 'BTCUSDT', state: 'ativo' }, { symbol: 'OLDUSDT', state: 'ativo' }, { symbol: 'DEADUSDT', state: 'retirado' }], c), ['OLDUSDT']);
});
Deno.test('universo: spread e profundidade (lado mais fino, dados em falta = null)', () => {
  const s = snapshotFrom({ symbol: 'X', lastPrice: '100', bid1Price: '99.95', ask1Price: '100.05', turnover24h: '1e7', openInterestValue: '' }, 'T');
  assertAlmostEquals(s.spread_bps!, 10, 1e-9);
  assertEquals(s.oi_value, null);
  const book = { b: [['100', '10'], ['99.8', '10'], ['99', '100']] as [string, string][], a: [['100.2', '5'], ['100.4', '5'], ['102', '100']] as [string, string][] };
  // médio 100,1 → ±0,5% = [99,5995 ; 100,6005]: compras 1998, vendas 1003 → lado fino 1003
  assertAlmostEquals(depthUsd(book, 0.5)!, 100.2 * 5 + 100.4 * 5, 1e-9);
  assertEquals(depthUsd({ b: [], a: [] }, 1), null);
});
