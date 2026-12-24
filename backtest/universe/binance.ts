// backtest/universe/binance.ts — universo POINT-IN-TIME a partir do arquivo público da Binance (USDT-M).
//
// O arquivo guarda também os contratos já retirados, por isso dá para saber, em cada data, que perpétuos
// existiam e quanto negociavam — sem usar a lista de hoje (enviesamento de sobrevivência).
// Limitação: é o universo da BINANCE. O da Bybit é parecido nas moedas grandes e diferente na cauda;
// o histórico da Bybit começa a ser guardado agora (cs_universe_snapshots).
import { unzipFirst } from '../binance.ts';
import { NON_CRYPTO_BASES } from '../../supabase/functions/_shared/cs-symbols.ts';

const S3 = 'https://s3-ap-northeast-1.amazonaws.com/data.binance.vision';
const BASE = 'https://data.binance.vision';
const DAY = 86_400_000;

export async function listPrefixes(prefix: string, kind: 'dirs' | 'keys'): Promise<string[]> {
  const out: string[] = []; let marker = '';
  for (let guard = 0; guard < 50; guard++) {
    const r = await fetch(`${S3}?delimiter=/&prefix=${encodeURIComponent(prefix)}${marker ? `&marker=${encodeURIComponent(marker)}` : ''}`);
    if (!r.ok) throw new Error(`listagem ${r.status}`);
    const x = await r.text();
    const re = kind === 'dirs' ? /<Prefix>([^<]+)<\/Prefix><\/CommonPrefixes>/g : /<Key>([^<]+)<\/Key>/g;
    for (const m of x.matchAll(re)) out.push(m[1]);
    const next = x.match(/<NextMarker>([^<]+)<\/NextMarker>/)?.[1];
    if (!/<IsTruncated>true/.test(x)) break;
    marker = next ?? out[out.length - 1];
  }
  return out;
}

// Perpétuos da Binance que NÃO são cripto: metais, energia, ações e ETFs tokenizados (a partir do fim de 2025).
// O arquivo não diz o tipo do contrato, por isso a lista é explícita (a Bybit marca-os em symbolType).
// Nota: SPXUSDT é a memecoin SPX6900, não o índice — fica.
export const TRADFI_BASES = new Set(['XAU', 'XAG', 'XPT', 'XPD', 'CL', 'NATGAS', 'COPPER', 'AAPL', 'AMD', 'AMZN', 'BABA', 'COIN', 'CRCL', 'HOOD',
  'IBIT', 'INTC', 'META', 'MSFT', 'MSTR', 'NFLX', 'NVDA', 'ORCL', 'PLTR', 'QQQ', 'SPY', 'TQQQ', 'TSLA']);
// Perpétuos TradFi da Binance (ações, ETFs, ETFs alavancados, matérias-primas, pré-IPO, câmbio), lista verificada a 17/12/2026
// (vozeso.com/contracts/binance-tradfi-perpetuals-list). A lista por base acima ficou curta: a Binance lançou mais de 200 em 2026
// e alguns (MRVL, LITE, NBIS…) entraram no top 50. Corta-se só a partir de 01/12/2025, quando começaram: MDT, NU e ANT eram
// moedas cripto antes disso (Measurable Data, NuCypher, Aragon) e o histórico delas fica.
export const TRADFI_FROM = Date.UTC(2025, 11, 1);
export const TRADFI_SYMBOLS = new Set([
  'XAUUSDT', 'XAGUSDT', 'TSLAUSDT', 'XPTUSDT', 'XPDUSDT', 'INTCUSDT', 'HOODUSDT', 'MSTRUSDT', 'AMZNUSDT', 'CRCLUSDT', 'COINUSDT',
  'PLTRUSDT', 'COPPERUSDT', 'EWYUSDT', 'EWJUSDT', 'PAYPUSDT', 'METAUSDT', 'NVDAUSDT', 'GOOGLUSDT', 'CLUSDT', 'BZUSDT', 'NATGASUSDT',
  'QQQUSDT', 'SPYUSDT', 'AAPLUSDT', 'TSMUSDT', 'MUUSDT', 'SNDKUSDT', 'MSFTUSDT', 'AVGOUSDT', 'BABAUSDT', 'AMDUSDT', 'QCOMUSDT', 'USARUSDT',
  'LITEUSDT', 'ORCLUSDT', 'DISUSDT', 'UBERUSDT', 'CSCOUSDT', 'HDUSDT', 'SOXLUSDT', 'MRVLUSDT', 'CRWVUSDT', 'WMTUSDT', 'JPMUSDT', 'VUSDT',
  'BRKBUSDT', 'FLNCUSDT', 'DRAMUSDT', 'RKLBUSDT', 'CBRSUSDT', 'NBISUSDT', 'WDCUSDT', 'ARMUSDT', 'BEUSDT', 'COHRUSDT', 'LLYUSDT', 'NVOUSDT',
  'BBXUSDT', 'NOKUSDT', 'EWTUSDT', 'ASTSUSDT', 'SKHYNIXUSDT', 'SAMSUNGUSDT', 'HYUNDAIUSDT', 'DELLUSDT', 'IBMUSDT', 'NOWUSDT', 'CRMUSDT',
  'IRENUSDT', 'ONDSUSDT', 'BXUSDT', 'HPEUSDT', 'AMATUSDT', 'CRWDUSDT', 'CRDOUSDT', 'AAOIUSDT', 'IWMUSDT', 'AXTIUSDT', 'NFLXUSDT',
  'COSTUSDT', 'URNMUSDT', 'HIMSUSDT', 'EBAYUSDT', 'ZMUSDT', 'DKNGUSDT', 'RIVNUSDT', 'GMEUSDT', 'XLEUSDT', 'EWZUSDT', 'BMNRUSDT',
  'UVXYUSDT', 'ADBEUSDT', 'GLWUSDT', 'STXXUSDT', 'ASMLUSDT', 'LRCXUSDT', 'KLACUSDT', 'ALABUSDT', 'SMCIUSDT', 'CIENUSDT', 'KORUUSDT',
  'SONYUSDT', 'MVLLUSDT', 'TQQQUSDT', 'SQQQUSDT', 'STRCUSDT', 'CATUSDT', 'TXNUSDT', 'FLEXUSDT', 'TERUSDT', 'TTWOUSDT', 'KSTRUSDT',
  'BSPUSDT', 'BOTUSDT', 'WENUSDT', 'INTWUSDT', 'SNXXUSDT', 'XBIUSDT', 'BNCUSDT', 'FWDIUSDT', 'GEVUSDT', 'VRTUSDT', 'SNOWUSDT', 'APPUSDT',
  'SKHYUSDT', 'MUUUSDT', 'SOXSUSDT', 'TZAUSDT', 'MINIMAXUSDT', 'ZHIPUUSDT', 'SHAZUSDT', 'SOFIUSDT', 'PANWUSDT', 'PENGUSDT', 'HK0700USDT',
  'HK1810USDT', 'TENCENTUSDT', 'POPMARTUSDT', 'TMFUSDT', 'TBTUSDT', 'BITOUSDT', 'PYPLUSDT', 'GSUSDT', 'SMHUSDT', 'GIGADEVUSDT', 'KOUSDT',
  'RDDTUSDT', 'KUAISHOUUSDT', 'MEITUANUSDT', 'CSOPSKHYNIX2LUSDT', 'CSOPSAMSUNG2LUSDT', 'ZHONGJIUSDT', 'SAMSUNGEMUSDT', 'HANMIUSDT',
  'LGELECTRONICSUSDT', 'NAVERUSDT', 'KODEX200USDT', 'GDXUSDT', 'NETUSDT', 'VSTUSDT', 'SHOPUSDT', 'LYTEUSDT', 'CXMTUSDT', 'UNITREEUSDT',
  'SKUUUSDT', 'SKDDUSDT', 'RAMUSDT', 'DJTUSDT', 'MRNAUSDT', 'TEMUSDT', 'MRKUSDT', 'IONQUSDT', 'MARAUSDT', 'PDDUSDT', 'HK0625USDT',
  'NVDLUSDT', 'TSLLUSDT', 'DDOGUSDT', 'TEAMUSDT', 'MDBUSDT', 'ZSUSDT', 'GTLBUSDT', 'GPROUSDT', 'BYDUSDT', 'HK0992USDT', 'PATHUSDT',
  'AMCUSDT', 'CYPHUSDT', 'ANETUSDT', 'HUTUSDT', 'APLDUSDT', 'AGPUUSDT', 'OKLOUSDT', 'TWSTUSDT', 'CVNAUSDT', 'RUMUSDT', 'XOMUSDT',
  'CRMLUSDT', 'BWETUSDT', 'ACNUSDT', 'MPUSDT', 'SECZUSDT', 'UNHUSDT', 'NKEUSDT', 'USDEXUSDT', 'VKTXUSDT', 'MCDUSDT', 'AKAMUSDT',
  'ZCSHUSDT', 'MSTUUSDT', 'SNPSUSDT', 'RDWUSDT', 'CEGUSDT', 'BACUSDT', 'IBKRUSDT', 'MDTUSDT', 'EIDOUSDT', 'EQTUSDT', 'STMUSDT', 'ABBVUSDT',
  'EWZSUSDT', 'SMRUSDT', 'OXYUSDT', 'AMGNUSDT', 'PFEUSDT', 'MELIUSDT', 'NUUSDT', 'FRHCUSDT', 'ANTUSDT', 'SOXXUSDT', 'IGVUSDT', 'ARTYUSDT',
  'IBITUSDT', 'CCJUSDT', 'ETNUSDT', 'JNJUSDT', 'AMDLUSDT', 'NIOUSDT', 'XIAOMIUSDT', 'HK1888USDT', 'MEDIATEKUSDT', 'FOXCONNUSDT', 'ASEUSDT',
  'DAMDUSDT', 'NVDUSDT', 'ANDDUSDT', 'ANUUUSDT', 'TSMCUSDT', 'JDUSDT', 'SPCXUSDT', 'OPENAIUSDT', 'QNTXUSDT', 'ANTHROPICUSDT',
  'MOONSHOTUSDT', 'OURAUSDT', 'USDBRLUSDT'
]);
// Índices e cabazes sintéticos da Binance (não são uma moeda).
const INDEX_BASES = new Set(['BTCDOM', 'DEFI', 'FOOTBALL', 'BLUEBIRD', 'USDC', 'BUSD', 'TUSD']);

// Perpétuos USDT de cripto (sem contratos trimestrais, stablecoins, índices nem ativos tradicionais).
export const isResearchPerp = (sym: string) => {
  if (!/^[A-Z0-9]+USDT$/.test(sym)) return false;
  const base = sym.replace(/USDT$/, '').replace(/^1000+/, '').replace(/^1M/, '');
  return !NON_CRYPTO_BASES.has(base) && !INDEX_BASES.has(base) && !TRADFI_BASES.has(base);
};

export interface DayVol { t: number; qv: number; c: number }       // volume em USDT (quote) do dia
export type DailyMap = Record<string, DayVol[]>;

// Cache em disco; um 404 (moeda ainda não listada nesse mês) fica marcado com um ficheiro vazio .404.
export async function getCached(url: string, file: string): Promise<string | null> {
  try { return await unzipFirst(await Deno.readFile(file)); } catch (_e) { /* sem cache */ }
  try { await Deno.stat(file + '.404'); return null; } catch (_e) { /* não marcado */ }
  for (let a = 0; ; a++) {
    try {
      const r = await fetch(url);
      if (r.status === 404) { await r.body?.cancel(); await Deno.writeFile(file + '.404', new Uint8Array()); return null; }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = new Uint8Array(await r.arrayBuffer());
      await Deno.writeFile(file, buf);
      return await unzipFirst(buf);
    } catch (e) { if (a >= 4) throw e; await new Promise((ok) => setTimeout(ok, 500 * 2 ** a)); }
  }
}
async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (k < items.length) { const i = k++; out[i] = await f(items[i]); } }));
  return out;
}

// Volume diário (USDT) de todos os perpétuos USDT do arquivo, entre fromMs e toMs.
export async function loadDailyUniverse(fromMs: number, toMs: number, cacheDir: string, log = (_: string) => {}): Promise<DailyMap> {
  const idx = `${cacheDir}/bn-universe-symbols.json`;
  let syms: string[];
  try { syms = JSON.parse(await Deno.readTextFile(idx)); } catch (_e) {
    syms = (await listPrefixes('data/futures/um/monthly/klines/', 'dirs')).map((p) => p.split('/')[5]).filter(Boolean);
    await Deno.mkdir(cacheDir, { recursive: true });
    await Deno.writeTextFile(idx, JSON.stringify(syms));
  }
  const perps = syms.filter(isResearchPerp);
  log(`arquivo: ${syms.length} contratos, ${perps.length} perpétuos USDT de cripto`);
  await Deno.mkdir(`${cacheDir}/bn1d`, { recursive: true });
  const months: string[] = []; for (const d = new Date(fromMs); d.getTime() <= toMs; d.setUTCMonth(d.getUTCMonth() + 1, 1)) months.push(d.toISOString().slice(0, 7));
  const jobs = perps.flatMap((s) => months.map((m) => [s, m] as const));
  let done = 0;
  const res = await pool(jobs, 24, async ([s, m]) => {
    const csv = await getCached(`${BASE}/data/futures/um/monthly/klines/${s}/1d/${s}-1d-${m}.zip`, `${cacheDir}/bn1d/${s}-${m}.zip`);
    if (++done % 2000 === 0) log(`  ${done}/${jobs.length}`);
    if (!csv) return [s, []] as const;
    return [s, csv.trim().split('\n').filter((l) => /^\d/.test(l)).map((l) => l.split(',')).map((r) => ({ t: +r[0], qv: +r[7], c: +r[4] }))] as const;
  });
  const out: DailyMap = {};
  for (const [s, rows] of res) if (rows.length) (out[s] ??= []).push(...rows);
  for (const s in out) {
    out[s].sort((a, b) => a.t - b.t);
    if (TRADFI_SYMBOLS.has(s)) { out[s] = out[s].filter((r) => r.t < TRADFI_FROM); if (!out[s].length) delete out[s]; }
  }
  return out;
}

// ── Regra de elegibilidade (versionada) ─────────────────────────────────
// Revista semanalmente (segunda-feira 00:00 UTC), só com dados até ao domingo anterior:
//  1. idade ≥ minAgeDays desde o primeiro dia com negociação (contratos novos ficam em observação);
//  2. negociou no dia anterior (exclui suspensos/retirados);
//  3. mediana do volume diário dos últimos 30 dias ≥ floorUsd (mediana: um pico isolado não chega);
//  4. os topN por essa mediana.
export interface UniverseRule { id: string; topN: number; floorUsd: number; minAgeDays: number; windowDays: number }
export const RULE_V1: UniverseRule = { id: 'uv-bn-2026.12.20-v1', topN: 50, floorUsd: 20e6, minAgeDays: 60, windowDays: 30 };

export interface Membership { symbol: string; from: number; to: number; rank: number; medUsd: number }
export interface Rebalance { t: number; members: { symbol: string; rank: number; medUsd: number }[]; candidates: number; excluded: { young: number; floor: number; inactive: number } }

const median = (a: number[]) => { const s = a.slice().sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const mondayOnOrAfter = (t: number) => { const d = new Date(Math.floor(t / DAY) * DAY); while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1); return d.getTime(); };

export function buildUniverse(daily: DailyMap, fromMs: number, toMs: number, rule: UniverseRule = RULE_V1) {
  const rebal: Rebalance[] = [];
  for (let t = mondayOnOrAfter(fromMs); t <= toMs; t += 7 * DAY) {
    const cand: { symbol: string; medUsd: number }[] = []; const ex = { young: 0, floor: 0, inactive: 0 };
    for (const [s, rows] of Object.entries(daily)) {
      if (!rows.length || rows[0].t >= t) continue;                       // ainda não existia
      const win = rows.filter((r) => r.t >= t - rule.windowDays * DAY && r.t < t);
      const last = rows.filter((r) => r.t < t).at(-1)!;
      if (last.t < t - DAY) { if (t - last.t < 120 * DAY) ex.inactive++; continue; }
      if (t - rows[0].t < rule.minAgeDays * DAY) { ex.young++; continue; }
      const med = median(win.map((r) => r.qv));
      if (!(med >= rule.floorUsd)) { ex.floor++; continue; }
      cand.push({ symbol: s, medUsd: med });
    }
    cand.sort((a, b) => b.medUsd - a.medUsd);
    rebal.push({ t, candidates: cand.length, excluded: ex, members: cand.slice(0, rule.topN).map((c, k) => ({ ...c, rank: k + 1 })) });
  }
  // períodos contínuos de pertença
  const mem: Membership[] = [], open = new Map<string, Membership>();
  rebal.forEach((r, k) => {
    const end = k + 1 < rebal.length ? rebal[k + 1].t : r.t + 7 * DAY;
    const now = new Set(r.members.map((m) => m.symbol));
    for (const [s, m] of open) if (!now.has(s)) { mem.push(m); open.delete(s); }
    for (const m of r.members) {
      const o = open.get(m.symbol);
      if (o) { o.to = end; } else open.set(m.symbol, { symbol: m.symbol, from: r.t, to: end, rank: m.rank, medUsd: m.medUsd });
    }
  });
  mem.push(...open.values());
  return { rule, rebal, mem };
}

// Pertença em t (instante de decisão): o universo em vigor é o da última revisão ≤ t.
export function memberFn(mem: Membership[]) {
  const by = new Map<string, Membership[]>();
  for (const m of mem) (by.get(m.symbol) ?? by.set(m.symbol, []).get(m.symbol)!).push(m);
  return (symbol: string, t: number) => (by.get(symbol) ?? []).some((m) => t > m.from && t <= m.to);
}
