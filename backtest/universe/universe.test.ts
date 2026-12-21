import { assert, assertEquals } from 'jsr:@std/assert@1';
import { buildUniverse, isResearchPerp, memberFn, type DailyMap } from './binance.ts';

const DAY = 86_400_000, T0 = Date.UTC(2024, 0, 1);   // segunda-feira
const days = (from: number, n: number, qv: number) => Array.from({ length: n }, (_, k) => ({ t: from + k * DAY, qv, c: 1 }));

Deno.test('universo: sem lista de hoje — idade, atividade, mediana e top N em cada data', () => {
  const d: DailyMap = {
    BIGUSDT: days(T0 - 200 * DAY, 300, 500e6),
    MIDUSDT: days(T0 - 200 * DAY, 300, 50e6),
    SMALLUSDT: days(T0 - 200 * DAY, 300, 5e6),                  // abaixo do mínimo de 20 M$
    YOUNGUSDT: days(T0 - 20 * DAY, 120, 900e6),                 // só fica elegível aos 60 dias
    DEADUSDT: days(T0 - 200 * DAY, 210, 300e6),                 // deixa de negociar ao fim de 10 dias de 2024
    SPIKEUSDT: [...days(T0 - 200 * DAY, 199, 1e6), ...days(T0 - DAY, 3, 2000e6)],   // pico isolado: a mediana não deixa entrar
  };
  const u = buildUniverse(d, T0, T0 + 70 * DAY, { id: 't', topN: 3, floorUsd: 20e6, minAgeDays: 60, windowDays: 30 });
  const at = (t: number) => u.rebal.find((r) => r.t === t)!.members.map((m) => m.symbol);
  assertEquals(at(T0), ['BIGUSDT', 'DEADUSDT', 'MIDUSDT']);
  assertEquals(at(T0 + 14 * DAY), ['BIGUSDT', 'MIDUSDT']);                  // DEAD já não negociou na véspera
  assertEquals(at(T0 + 42 * DAY), ['YOUNGUSDT', 'BIGUSDT', 'MIDUSDT']);     // YOUNG com 62 dias entra, e entra à frente
  const isM = memberFn(u.mem);
  assert(isM('DEADUSDT', T0 + 3600_000));
  assert(!isM('DEADUSDT', T0 + 15 * DAY));
  assert(!isM('YOUNGUSDT', T0 + 41 * DAY));
  assert(isM('YOUNGUSDT', T0 + 42 * DAY + 3600_000));
  assert(!isM('SPIKEUSDT', T0 + 3600_000));
  assert(!isM('BIGUSDT', T0));   // a decisão exatamente na revisão ainda usa o universo anterior
});

Deno.test('universo: só perpétuos USDT de cripto', () => {
  assert(isResearchPerp('BTCUSDT'));
  assert(isResearchPerp('1000PEPEUSDT'));
  assert(!isResearchPerp('BTCUSDT_240329'));
  assert(!isResearchPerp('ETHBTC'));
  assert(!isResearchPerp('USDCUSDT'));
  assert(!isResearchPerp('BTCDOMUSDT'));
  assert(!isResearchPerp('PAXGUSDT'));
  assert(!isResearchPerp('XAUUSDT'));
  assert(!isResearchPerp('TSLAUSDT'));
  assert(isResearchPerp('SPXUSDT'));   // memecoin SPX6900
});

Deno.test('universo: perpétuos TradFi saem a partir de dez/2025, homónimos cripto antigos ficam', async () => {
  const { TRADFI_SYMBOLS, TRADFI_FROM } = await import('./binance.ts');
  assert(TRADFI_SYMBOLS.has('MRVLUSDT') && TRADFI_SYMBOLS.has('MUUSDT') && TRADFI_SYMBOLS.has('ANTUSDT'));
  assert(!TRADFI_SYMBOLS.has('BTCUSDT') && !TRADFI_SYMBOLS.has('PENGUUSDT') && !TRADFI_SYMBOLS.has('LITUSDT'));
  assert(TRADFI_FROM === Date.UTC(2025, 11, 1));
});
