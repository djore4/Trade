// cs-guards — leituras de estado usadas pelos guarda-costas do bot (cs-bot,
// cs-order, cs-exec). Regra: FAIL-CLOSED. Se a Bybit ou o Supabase não
// responderem como esperado, estas funções lançam GuardError em vez de
// devolver 0 — um erro nunca pode ser lido como "sem posições"/"sem risco".
import { bybitGet, type BybitKeys } from './bybit.ts';

export class GuardError extends Error {}

export const utcDayStart = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d.toISOString(); };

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

// Ordens colocadas hoje (UTC) e risco somado. Lança em erro de leitura ou se
// alguma ordem colocada não tiver risk_usd finito (não se assume 0).
export async function placedToday(supa: any): Promise<{ count: number; risk: number }> {
  const { data, error } = await supa.from('cs_bot_orders')
    .select('id,risk_usd').eq('status', 'placed').gte('placed_at', utcDayStart());
  if (error || !Array.isArray(data)) throw new GuardError(`cs_bot_orders: ${error?.message ?? 'resposta inválida'}`);
  let risk = 0;
  for (const r of data) {
    const v = r.risk_usd == null ? NaN : +r.risk_usd;
    if (!Number.isFinite(v) || v < 0) throw new GuardError(`ordem ${r.id} colocada hoje sem risk_usd válido`);
    risk += v;
  }
  return { count: data.length, risk };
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
