const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const AMS = require('../../lib/strategies.js');
const Z = process.env.ZIPS || path.join(__dirname, '.cache');   // zips mensais de 1h do arquivo público da Binance (data.binance.vision)
const files = fs.readdirSync(Z).filter(f => f.endsWith('.zip'));
const bySym = {};
for (const f of files) { const sym = f.split('-')[0]; (bySym[sym] = bySym[sym] || []).push(f); }
const st = AMS.get('varrimento'), over = JSON.parse(process.argv[2] || '{}'), P = AMS.params(st, over);
const from = Date.UTC(2023, 0, 1) / 1000, to = Date.UTC(2026, 10, 30, 23) / 1000;
const all = [];
for (const [sym, fs2] of Object.entries(bySym)) {
  const rows = [];
  for (const f of fs2.sort()) {
    const txt = execSync(`unzip -p ${path.join(Z, f)}`, { maxBuffer: 1 << 26 }).toString();
    for (const line of txt.split('\n')) { const a = line.split(','); if (!/^\d+$/.test(a[0])) continue;
      const t = Math.floor(+a[0] / 1000); rows.push({ t, o: +a[1], h: +a[2], l: +a[3], c: +a[4], v: +a[5] }); }
  }
  rows.sort((a, b) => a.t - b.t);
  const bars = rows.filter((b, i) => !i || b.t !== rows[i - 1].t);
  const tr = AMS.runSymbol(sym, bars, st, P, { from: Math.max(from, bars[Math.min(bars.length - 1, 80)].t), to });
  all.push(...tr);
}
const S = AMS.stats(all), V = AMS.verdict(S);
const f2 = v => v == null ? '—' : (v >= 0 ? '+' : '') + v.toFixed(3);
console.log(JSON.stringify(P));
console.log(`sinais ${S.signals} · trades ${S.n} · não executou ${S.noFill} · acerto ${(S.win * 100).toFixed(1)}% · R médio ${f2(S.meanR)} IC [${f2(S.ci[0])}; ${f2(S.ci[1])}] · total ${S.totR.toFixed(1)} R · PF ${S.pf && S.pf.toFixed(2)} · pior queda ${S.maxDD.toFixed(1)} R`);
console.log(`acaso mesma geometria ${f2(S.rndMean)} · diferença ${f2(S.edge)} IC [${f2(S.edgeCi[0])}; ${f2(S.edgeCi[1])}] · trimestres positivos ${(S.qPos * 100).toFixed(0)}%`);
console.log('saídas', JSON.stringify(S.exits));
console.log('critérios', V.gates.map(g => (g[1] ? '✅ ' : '❌ ') + g[0]).join(' | '), '→', V.pass ? 'PASSA' : 'REJEITADA');
const by = (k) => { const m = new Map(); for (const t of all.filter(t => isFinite(t.R) && t.status !== 'em aberto')) { const g = k(t); if (!m.has(g)) m.set(g, []); m.get(g).push(t.R); } return [...m.entries()].map(([g, v]) => [g, v.length, v.reduce((a, b) => a + b, 0) / v.length]); };
console.log('ano', by(t => new Date(t.t * 1000).getUTCFullYear()).sort().map(([g, n, m]) => `${g} ${f2(m)} (${n})`).join(' · '));
console.log('lado', by(t => t.side).map(([g, n, m]) => `${g} ${f2(m)} (${n})`).join(' · '));
console.log('trim', S.quarters.map(([q, v]) => `${q} ${v.toFixed(1)}`).join(' · '));
const mfe = all.filter(t => isFinite(t.R)); console.log('stop médio %', (mfe.reduce((a, t) => a + t.riskPct, 0) / mfe.length * 100).toFixed(2), '· chegaram a +1R:', (mfe.filter(t => t.mfeR >= 1).length / mfe.length * 100).toFixed(0) + '%', '· ambíguos', mfe.filter(t => t.ambig).length);
console.log('moeda', by(t => t.sym.replace('USDT', '')).sort((a, b) => b[2] - a[2]).map(([g, n, m]) => `${g} ${f2(m)} (${n})`).join(' · '));
fs.writeFileSync(path.join(__dirname, '../out/strategy-' + (process.argv[3] || 'main') + '.json'), JSON.stringify({ P, stats: { ...S, curve: undefined }, verdict: V }, null, 1));
