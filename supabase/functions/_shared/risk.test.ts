import { assertEquals } from 'jsr:@std/assert@1';
import { DEFAULT_RULES as RU, evaluate, groupTrades, newViolations, periodStarts, positionRisk, type Position } from './risk.ts';

const T = Date.parse('2026-12-22T15:00:00Z');   // terça; Lisboa = UTC no inverno
const pos = (o: Partial<Position>): Position => ({ symbol: 'BTCUSDT', side: 'long', size: 0.1, entry: 100000, mark: 100000, value: 10000, stop: 99800, liq: null, upnl: 0, ...o });

Deno.test('início do dia e da semana em Lisboa', () => {
  const { day, week } = periodStarts(T, 'Europe/Lisbon');
  assertEquals(new Date(day).toISOString(), '2026-12-22T00:00:00.000Z');
  assertEquals(new Date(week).toISOString(), '2026-12-21T00:00:00.000Z');
  const s = periodStarts(Date.parse('2026-07-01T10:00:00Z'), 'Europe/Lisbon');   // verão: UTC+1
  assertEquals(new Date(s.day).toISOString(), '2026-06-30T23:00:00.000Z');
});

Deno.test('risco da posição: até ao stop; lucro trancado = 0; sem stop = null', () => {
  assertEquals(positionRisk(pos({})), 20);
  assertEquals(positionRisk(pos({ side: 'short', stop: 100300 })), 30);
  assertEquals(positionRisk(pos({ stop: 100100 })), 0);
  assertEquals(positionRisk(pos({ stop: null })), null);
});

Deno.test('dentro das regras = ok', () => {
  const e = evaluate(RU, [pos({})], [], T);
  assertEquals(e.status, 'ok');
  assertEquals(e.open[0].risk_r, 1);
});

Deno.test('sem stop e risco alto = aviso', () => {
  const e = evaluate(RU, [pos({ stop: null }), pos({ symbol: 'ETHUSDT', size: 1, entry: 3000, stop: 2950, value: 3000 })], [], T);
  assertEquals(e.status, 'aviso');
  assertEquals(e.violations.map((x) => x.code), ['sem_stop', 'risco_alto']);
});

Deno.test('perda do dia de 3 R = bloqueio; perdas de ontem só contam para a semana', () => {
  const h = (hh: number) => Date.parse(`2026-12-22T${String(hh).padStart(2, '0')}:00:00Z`);
  const cl = [{ symbol: 'A', side: 'long' as const, entry: 1, pnl: -20, t: h(9) }, { symbol: 'B', side: 'long' as const, entry: 1, pnl: -25, t: h(10) },
    { symbol: 'C', side: 'short' as const, entry: 1, pnl: -15, t: h(11) }, { symbol: 'D', side: 'long' as const, entry: 1, pnl: -40, t: Date.parse('2026-12-21T12:00:00Z') }];
  const e = evaluate(RU, [], cl, T);
  assertEquals(e.day.r, -3);
  assertEquals(e.week.r, -5);
  assertEquals(e.violations.map((x) => x.code), ['perda_dia']);
  assertEquals(e.status, 'bloqueio');
});

Deno.test('2 perdas seguidas: pausa de 60 min a contar do último fecho', () => {
  const cl = [{ symbol: 'A', side: 'long' as const, entry: 1, pnl: 30, t: T - 3 * 3600e3 }, { symbol: 'B', side: 'long' as const, entry: 1, pnl: -10, t: T - 50 * 60e3 },
    { symbol: 'C', side: 'long' as const, entry: 1, pnl: -10, t: T - 20 * 60e3 }];
  const e = evaluate(RU, [], cl, T);
  assertEquals(e.streak, 2);
  assertEquals(e.violations[0].code, 'pausa');
  assertEquals(e.violations[0].until, T + 40 * 60e3);
  assertEquals(evaluate(RU, [], cl, T + 41 * 60e3).status, 'ok');
});

Deno.test('fechos parciais contam como um trade; máximo de trades por dia', () => {
  const g = groupTrades([{ symbol: 'A', side: 'long', entry: 5, pnl: 10, t: T - 9e5 }, { symbol: 'A', side: 'long', entry: 5, pnl: 12, t: T - 6e5 }]);
  assertEquals(g.length, 1); assertEquals(g[0].pnl, 22);
  const cl = Array.from({ length: 6 }, (_, i) => ({ symbol: 'S' + i, side: 'long' as const, entry: 1, pnl: i % 2 ? 5 : -1, t: T - (i + 1) * 6e5 }));
  assertEquals(evaluate(RU, [], cl, T).violations.map((x) => x.code), ['trades_dia']);
});

Deno.test('só avisa o que é novo', () => {
  const a = [{ code: 'sem_stop', level: 'aviso' as const, text: '', symbol: 'BTCUSDT' }];
  const b = [...a, { code: 'perda_dia', level: 'bloqueio' as const, text: '' }];
  assertEquals(newViolations(a, b).map((x) => x.code), ['perda_dia']);
});
