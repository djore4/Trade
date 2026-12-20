// backtest/regime/macro.ts — séries macro e de sentimento, point-in-time (rede + cache em disco).
//
// Cada observação fica com o instante em que JÁ ESTAVA PUBLICADA (data + atraso de publicação). O backtest só
// lê valores com esse instante ≤ t. Atrasos conservadores (docs/preregisto-tendencia-regime.md):
//   DTWEXBGS dólar amplo (publicado à segunda, semana anterior) 7 d · WALCL/WTREGEN balanço Fed e conta do Tesouro
//   (quarta, publicado quinta) 2 d · RRPONTSYD reverse repo 1 d · DGS2 juro 2 anos 1 d · VIXCLS 1 d · Fear & Greed 1 d.
// Fontes: as oficiais (quem publica), porque o FRED bloqueia pedidos automáticos deste ambiente.
//   Fed H.4.1 (balanço, conta do Tesouro, reverse repo "others" = ON RRP; nível de quarta-feira) · Fed H.10 (dólar amplo)
//   Tesouro dos EUA (curva diária, 2 anos) · CBOE (VIX) · alternative.me (Fear & Greed).
// Os ids mantêm os nomes do FRED (as séries são as mesmas). RRPONTSYD passa a semanal (H.4.1), com atraso de 2 d.
// Limite conhecido: dão a série revista de hoje, não a que existia na altura (estas séries quase não são revistas).
const DAY = 86_400_000;

export interface Obs { t: number; v: number }          // t = instante em que o valor passa a ser conhecido

export const MACRO_SERIES = {
  DTWEXBGS: { lag: 7, desc: 'Dólar amplo (Fed, índice nominal)' },
  WALCL: { lag: 2, desc: 'Balanço da Fed (M$)' },
  WTREGEN: { lag: 2, desc: 'Conta do Tesouro na Fed (mM$)' },
  RRPONTSYD: { lag: 2, desc: 'Reverse repo overnight (mM$)' },
  DGS2: { lag: 1, desc: 'Juro do Tesouro a 2 anos (%)' },
  VIXCLS: { lag: 1, desc: 'VIX' },
} as const;
export type MacroId = keyof typeof MACRO_SERIES;

async function cached(url: string, file: string, maxAgeH: number, log: (s: string) => void): Promise<string> {
  try {
    const st = await Deno.stat(file);
    if (Date.now() - (st.mtime?.getTime() ?? 0) < maxAgeH * 3_600_000) return await Deno.readTextFile(file);
  } catch (_e) { /* sem cache */ }
  let last = '';
  for (let k = 0; k < 4; k++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'research-backtest' } });
      const txt = await r.text();
      if (r.ok && !/<html/i.test(txt.slice(0, 200))) { await Deno.writeTextFile(file, txt); return txt; }
      last = `HTTP ${r.status}`;
    } catch (e) { last = (e as Error).message; }
    log(`  ${url.split('?')[0]}: ${last}, nova tentativa em ${15 * (k + 1)} s`);
    await new Promise((res) => setTimeout(res, 15_000 * (k + 1)));
  }
  try { const old = await Deno.readTextFile(file); log(`  a usar a cache antiga (${last})`); return old; } catch (_e) { /* nada */ }
  throw new Error(`${url}: ${last}`);
}

// CSV do FRED (observation_date,ID). Valores em falta ('.') ignorados.
export function parseFred(csv: string, lagDays: number): Obs[] {
  return csv.trim().split('\n').slice(1).map((l) => l.split(',')).filter((r) => r[1] && r[1] !== '.' && r[1] !== '')
    .map((r) => ({ t: Date.parse(r[0] + 'T00:00:00Z') + lagDays * DAY, v: +r[1] })).filter((o) => Number.isFinite(o.v));
}

// Entrada `name` de um .zip (deflate), lida pelo diretório central.
async function unzipEntry(buf: Uint8Array, name: string): Promise<string> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip inválido');
  let p = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
  for (let k = 0; k < n; k++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), fl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const fname = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + fl));
    if (fname === name) {
      const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true), data = buf.subarray(start, start + csize);
      if (method === 0) return new TextDecoder().decode(data);
      const out = new Blob([data.slice() as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(out).text();
    }
    p += 46 + fl + el + cl;
  }
  throw new Error(`zip sem ${name}`);
}

async function cachedBin(url: string, file: string, maxAgeH: number, log: (s: string) => void): Promise<Uint8Array> {
  try { const st = await Deno.stat(file); if (Date.now() - (st.mtime?.getTime() ?? 0) < maxAgeH * 3_600_000) return await Deno.readFile(file); } catch (_e) { /* sem cache */ }
  try {
    const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const b = new Uint8Array(await r.arrayBuffer()); await Deno.writeFile(file, b); return b;
  } catch (e) {
    try { const old = await Deno.readFile(file); log(`  ${url.split('?')[0]}: ${(e as Error).message}; a usar a cache antiga`); return old; } catch (_e) { throw e; }
  }
}

// Observações de uma série no XML SDMX da Fed (H.4.1, H.10): <kf:Series SERIES_NAME="…"> … <frb:Obs OBS_VALUE TIME_PERIOD/>.
export function fedSeries(xml: string, name: string, lagDays: number, scale = 1): Obs[] {
  const i = xml.indexOf(`SERIES_NAME="${name}"`); if (i < 0) throw new Error(`Fed: série ${name} não encontrada`);
  const j = xml.indexOf('</kf:Series>', i), block = xml.slice(i, j), out: Obs[] = [];
  for (const m of block.matchAll(/OBS_VALUE="([^"]+)" TIME_PERIOD="(\d{4}-\d{2}-\d{2})"/g)) {
    const v = +m[1]; if (Number.isFinite(v) && m[1] !== '-9999') out.push({ t: Date.parse(m[2] + 'T00:00:00Z') + lagDays * DAY, v: v * scale });
  }
  return out;
}

export async function loadMacro(cacheDir: string, log = (_: string) => {}, maxAgeH = 24): Promise<Record<MacroId | 'FNG', Obs[]>> {
  const dir = `${cacheDir}/macro`; await Deno.mkdir(dir, { recursive: true });
  const out = {} as Record<MacroId | 'FNG', Obs[]>, L = (id: MacroId) => MACRO_SERIES[id].lag;
  const fed = async (rel: string) => unzipEntry(await cachedBin(`https://www.federalreserve.gov/datadownload/Output.aspx?rel=${rel}&filetype=zip`, `${dir}/${rel}.zip`, maxAgeH, log), `${rel}_data.xml`);
  const h41 = await fed('H41');
  out.WALCL = fedSeries(h41, 'RESPPMA_N.WW', L('WALCL'));                   // M$
  out.WTREGEN = fedSeries(h41, 'RESPPLLDT_N.WW', L('WTREGEN'), 1 / 1000);   // M$ → mM$
  out.RRPONTSYD = fedSeries(h41, 'RESPPLLRD_N.WW', L('RRPONTSYD'), 1 / 1000);
  out.DTWEXBGS = fedSeries(await fed('H10'), 'JRXWTFB_N.B', L('DTWEXBGS'));
  // Tesouro: um CSV por ano (Date mm/dd/yyyy, …, "2 Yr", …)
  out.DGS2 = [];
  for (let y = 2019; y <= new Date().getUTCFullYear(); y++) {
    const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${y}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${y}&page&_format=csv`;
    const csv = await cached(url, `${dir}/ust-${y}.csv`, y < new Date().getUTCFullYear() ? 24 * 3650 : maxAgeH, log);
    const rows = csv.trim().split('\n'), hdr = rows[0].split(',').map((h) => h.replaceAll('"', '')), c = hdr.indexOf('2 Yr');
    for (const r of rows.slice(1)) { const x = r.split(','), [mm, dd, yy] = x[0].split('/'); const v = +x[c]; if (Number.isFinite(v) && x[c] !== '') out.DGS2.push({ t: Date.UTC(+yy, +mm - 1, +dd) + L('DGS2') * DAY, v }); }
  }
  out.DGS2.sort((a, b) => a.t - b.t);
  const vix = await cached('https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv', `${dir}/VIX.csv`, maxAgeH, log);
  out.VIXCLS = vix.trim().split('\n').slice(1).map((r) => r.split(',')).map((x) => { const [mm, dd, yy] = x[0].split('/'); return { t: Date.UTC(+yy, +mm - 1, +dd) + L('VIXCLS') * DAY, v: +x[4] }; }).filter((o) => Number.isFinite(o.v));
  for (const id of Object.keys(MACRO_SERIES) as MacroId[]) log(`${id}: ${out[id].length} observações, última ${out[id].length ? new Date(out[id].at(-1)!.t - L(id) * DAY).toISOString().slice(0, 10) : '—'}`);
  // Fear & Greed (alternative.me): valor do dia d tem carimbo d 00:00 UTC; usa-se só a partir de d+1.
  const j = JSON.parse(await cached('https://api.alternative.me/fng/?limit=0&format=json', `${dir}/FNG.json`, maxAgeH, log));
  out.FNG = (j.data as { value: string; timestamp: string }[]).map((d) => ({ t: +d.timestamp * 1000 + DAY, v: +d.value })).sort((a, b) => a.t - b.t);
  return out;
}

// Último valor conhecido em t (pesquisa binária); null se ainda não havia nenhum ou se o último é mais velho que maxStaleDays.
export function asOf(s: Obs[], t: number, maxStaleDays = 21): number | null {
  let lo = 0, hi = s.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (s[m].t <= t) lo = m + 1; else hi = m; }
  if (!lo) return null;
  const o = s[lo - 1];
  return t - o.t > maxStaleDays * DAY ? null : o.v;
}
