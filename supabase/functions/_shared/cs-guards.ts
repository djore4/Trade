// cs-guards — leituras de estado usadas pelos guarda-costas do bot (cs-bot,
// cs-order, cs-exec). Regra: FAIL-CLOSED. Se a Bybit ou o Supabase não
// responderem como esperado, estas funções lançam GuardError em vez de
// devolver 0 — um erro nunca pode ser lido como "sem posições"/"sem risco".
import { bybitGet, type BybitKeys } from './bybit.ts';

export class GuardError extends Error {}

export const hasKeys = (k: BybitKeys) => !!(k.apiKey && (k.apiSecret || k.privateKeyPem));

// Nº de posições lineares USDT abertas na subconta. Lança se a resposta não for válida.
export async function openPositionCount(keys: BybitKeys): Promise<number> {
  if (!hasKeys(keys)) throw new GuardError('credenciais Bybit da subconta em falta');
  let pos: any;
  try { pos = await bybitGet('/v5/position/list', 'category=linear&settleCoin=USDT', keys); }
  catch (e) { throw new GuardError(`position/list: ${(e as Error)?.message || e}`); }
  if (pos?.retCode !== 0 || !Array.isArray(pos?.result?.list))
    throw new GuardError(`position/list: ${pos?.retCode ?? '?'} ${pos?.retMsg ?? 'resposta inválida'}`);
  return pos.result.list.filter((p: any) => Math.abs(+p.size) > 0).length;
}

// Reserva atómica (RPC cs_claim_order): valida killswitch, status, risk_usd,
// posições (reais + em colocação), ordens e risco do dia UTC e notional, e marca
// a ordem 'placing' — tudo numa transação serializada no Postgres. Devolve
// { ok:true } ou { ok:false, reason }. Lança GuardError se a RPC falhar.
export async function claimOrder(supa: any, orderId: number, openPositions: number): Promise<{ ok: boolean; reason?: string }> {
  const { data, error } = await supa.rpc('cs_claim_order', { p_order_id: orderId, p_open_positions: openPositions });
  if (error || !data || typeof data.ok !== 'boolean') throw new GuardError(`cs_claim_order: ${error?.message ?? 'resposta inválida'}`);
  return data;
}

// Nº de ordens na fila (ainda não colocadas nem terminadas). Lança em erro.
export async function pendingCount(supa: any): Promise<number> {
  const { count, error } = await supa.from('cs_bot_orders')
    .select('*', { count: 'exact', head: true }).in('status', ['pending_confirm', 'confirmed', 'placing']);
  if (error || count == null) throw new GuardError(`cs_bot_orders (fila): ${error?.message ?? 'contagem indisponível'}`);
  return count;
}

// risk_usd de uma ordem nova: tem de ser finito e > 0 para entrar nos limites diários.
export const validRisk = (v: unknown) => v != null && Number.isFinite(+v) && +v > 0;
