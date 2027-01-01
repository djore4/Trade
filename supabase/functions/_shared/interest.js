/*
 * interest.js — relatório de interesse e novos entrantes em cripto, PURO (sem DOM nem rede).
 * Corre na edge function am-interest e em Node (testes). Descreve o presente; não prevê.
 * Entrada: S = { metrica: [['AAAA-MM-DD', valor], ...] }. Regras em docs/relatorio-interesse-2026-12-30.md.
 */
(function (root) {
  const DAY = 86400000, WIN = 365, MINW = 300, STALE = 10;
  const FOL = ['f_coinbase', 'f_binance', 'f_saylor', 'f_bitcoinmagazine', 'f_ethereum', 'f_cointelegraph'];
  const BLOCKS = { pesquisa: ['wb', 'wt'], x: ['xp', 'xa', 'xi', 'cp', 'ci'], video: ['yi', 'yc'], seguidores: ['seg'] };
  // Ritmo médio na única onda de adoção do histórico (nov/2024 a jan/2025), para dar escala
  const WAVE = { seg: 19600, stable: 478e6 };
  const day = (t) => new Date(t).toISOString().slice(0, 10), ts = (d) => Date.parse(d + 'T00:00:00Z');
  const ok = (v) => v != null && Number.isFinite(v);
  const med = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
  const roll = (a, n, min, f) => a.map((_, i) => { const w = a.slice(Math.max(0, i - n + 1), i + 1).filter(ok); return w.length >= min ? f(w) : null; });
  const mean = (w) => w.reduce((s, v) => s + v, 0) / w.length;
  const diff = (a) => a.map((v, i) => i && ok(v) && ok(a[i - 1]) ? v - a[i - 1] : null);
  function dense(pts, t0, n) { const a = Array(n).fill(null); for (const [d, v] of pts || []) { const i = Math.round((ts(d) - t0) / DAY); if (i >= 0 && i < n && v != null && Number.isFinite(+v)) a[i] = +v; } return a; }
  function interp(a) { const o = [...a]; let p = -1; for (let i = 0; i < o.length; i++) if (ok(a[i])) { if (p >= 0) for (let j = p + 1; j < i; j++) o[j] = a[p] + (a[i] - a[p]) * (j - p) / (i - p); p = i; } return o; }
  // Falha de recolha no X: posts novos < 40% da mediana dos 14 dias anteriores sem o YouTube acompanhar (>= 70%)
  function suspect(x, y) {
    const r = (a, i) => { const w = a.slice(Math.max(0, i - 14), i).filter(ok); return w.length >= 7 && ok(a[i]) ? a[i] / med(w) : null; };
    return x.map((_, i) => { const p = r(x, i), q = r(y, i); return p != null && q != null && p < .4 && q >= .7; });
  }
  function build(S, end) {
    const all = Object.values(S).flatMap((p) => p.length ? [p[0][0]] : []).sort(); if (!all.length) return null;
    const t1 = ts(end), t0 = Math.max(ts(all[0]), t1 - 900 * DAY), n = Math.round((t1 - t0) / DAY) + 1; if (n < 1) return null;
    const A = {}; for (const k in S) A[k] = dense(S[k], t0, n);
    const Z = Array(n).fill(null), g = (k) => A[k] || Z, bad = {};
    for (const [lbl, x, y, ks] of [['bitcoin', 'xp', 'yq', ['xp', 'xa', 'xi']], ['crypto', 'cp', 'cq', ['cp', 'ci']]]) {
      const b = suspect(g(x), g(y)); bad[lbl] = b.map((v, i) => v ? day(t0 + i * DAY) : null).filter(Boolean);
      for (const k of ks) A[k] = g(k).map((v, i) => b[i] ? null : v);
    }
    const gains = FOL.map((k) => roll(diff(interp(g(k))), 7, 5, med));
    const lv = FOL.map((k) => interp(g(k)));
    A.seg = Z.map((_, i) => gains.every((a, j) => ok(a[i]) && ok(lv[j][i])) ? gains.reduce((s, a) => s + a[i], 0) : null);
    A.dstable = diff(interp(g('stable'))); A.dwb = diff(interp(g('wal_btc'))); A.dwe = diff(interp(g('wal_eth')));
    return { A, n, t0, bad, fol: FOL.map((k, j) => [k.slice(2), lv[j]]) };
  }
  // Leitura de uma métrica: média de 7 dias, variação face aos 30 dias anteriores a esses 7, posição (0-100) no último ano
  function read(a, n, t0) {
    if (!a) return null;
    const m = roll(a, 7, 3, mean); let L = n - 1; while (L >= 0 && !ok(a[L])) L--;
    if (L < 0 || !ok(m[L])) return null;
    const w = m.slice(Math.max(0, L - WIN + 1), L + 1).filter(ok), b = a.slice(Math.max(0, L - 36), Math.max(0, L - 6)).filter(ok);
    const base = b.length >= 20 ? mean(b) : null, v = m[L];
    const pos = w.length >= MINW ? (w.filter((q) => q < v).length + (w.filter((q) => q === v).length + 1) / 2) / w.length * 100 : null;
    return { v, base, chg: base > 0 ? (v / base - 1) * 100 : null, pos, asof: day(t0 + L * DAY), stale: n - 1 - L > STALE };
  }
  // Soma dos últimos 30 dias (fluxo). Falta de dias é extrapolada pela média, com mínimo de 20.
  function flow30(a, n, t0) { let L = n - 1; while (L >= 0 && !ok(a[L])) L--; const w = L < 0 ? [] : a.slice(Math.max(0, L - 29), L + 1).filter(ok); return w.length >= 20 && n - 1 - L <= STALE ? { total: mean(w) * 30, day: mean(w), asof: day(t0 + L * DAY) } : null; }
  // Saldo real de seguidores em 30 dias (nível agora menos nível há 30 dias; mediana de 3 dias em cada ponta contra erros de contagem)
  function net30(a, n, t0) { let L = n - 1; while (L >= 0 && !ok(a[L])) L--; const p = a.slice(Math.max(0, L - 2), L + 1).filter(ok), q = a.slice(Math.max(0, L - 32), Math.max(0, L - 29)).filter(ok); return p.length && q.length && L >= 32 && n - 1 - L <= STALE ? { total: med(p) - med(q), day: (med(p) - med(q)) / 30, asof: day(t0 + L * DAY) } : null; }
  function people30(B) { const f = B.fol.map(([, a]) => net30(a, B.n, B.t0)); return f.every(Boolean) ? { total: f.reduce((s, x) => s + x.total, 0), day: f.reduce((s, x) => s + x.day, 0), asof: f.map((x) => x.asof).sort()[0] } : null; }
  function stateOf(b, score) {
    if (!ok(b.pesquisa) || !ok(b.seguidores)) return 'sem_dados';
    if (b.pesquisa >= 80 && b.seguidores >= 80) return 'adocao';
    if (b.seguidores <= 20 && Math.max(b.pesquisa, ok(b.x) ? b.x : 0) >= 70) return 'barulho';
    if (Object.values(b).filter((v) => ok(v) && v >= 80).length >= 2) return 'alto';
    return score <= 30 ? 'adormecido' : 'normal';
  }
  // Novos entrantes: pessoas (seguidores) e dinheiro (stablecoins). Carteiras ficam só como contexto: uma pessoa pode ter várias.
  function entrants(B) {
    const { A, n, t0 } = B, people = people30(B), money = flow30(A.dstable, n, t0), wb = flow30(A.dwb, n, t0), we = flow30(A.dwe, n, t0);
    const pp = read(A.seg, n, t0), pm = read(A.dstable, n, t0);
    let v = 'sem_dados';
    if (people && money) {
      if (people.total <= 0 && money.total <= 0) v = 'saida';
      else if (people.total > 0 && money.total > 0) v = people.day >= WAVE.seg * .8 && money.day >= WAVE.stable * .8 ? 'forte' : 'entrada';
      else v = people.total > 0 ? 'so_pessoas' : 'so_dinheiro';
    }
    const add = (f, w, p) => f && { ...f, wave: w ? f.day / w * 100 : null, pos: p ? p.pos : null };
    return { verdict: v, people: add(people, WAVE.seg, pp), money: add(money, WAVE.stable, pm), wallets_btc: wb, wallets_eth: we };
  }
  function report(S, end) {
    const B = build(S, end); if (!B) return null;
    const { A, n, t0 } = B, met = {}, blocks = {};
    for (const b in BLOCKS) { const p = []; for (const k of BLOCKS[b]) { met[k] = read(A[k], n, t0); if (met[k] && !met[k].stale && ok(met[k].pos)) p.push(met[k].pos); } blocks[b] = p.length ? mean(p) : null; }
    const live = Object.values(blocks).filter(ok), score = live.length ? mean(live) : null;
    const btc = interp(A.btc || []), L = btc.reduce((q, v, i) => ok(v) ? i : q, -1), cut = day(ts(end) - 30 * DAY);
    return { day: end, state: stateOf(blocks, score), score, blocks, metrics: met, entrants: entrants(B),
      btc: L >= 28 ? { px: btc[L], chg28: (btc[L] / btc[L - 28] - 1) * 100 } : null,
      accounts: Object.fromEntries(B.fol.map(([k, a]) => [k, (net30(a, n, t0) || {}).total ?? null])),
      excluded: [...new Set([...B.bad.bitcoin, ...B.bad.crypto])].filter((d) => d > cut).sort() };
  }
  const LABEL = { adocao: 'Adoção', barulho: 'Barulho sem adoção', alto: 'Interesse alto', normal: 'Normal', adormecido: 'Adormecido', sem_dados: 'Sem dados' };
  const ENTR = { forte: 'Entrada forte', entrada: 'Há novos entrantes', so_pessoas: 'Entram pessoas, sai dinheiro', so_dinheiro: 'Entra dinheiro, saem pessoas', saida: 'Mais saídas do que entradas', sem_dados: 'Sem dados' };
  // Comentário por regra, só sobre o que está medido; a última frase é a única inferência
  function comment(r) {
    const a = { adocao: 'O público procura e fica: pesquisa e seguidores estão ambos em alta.', barulho: 'Fala-se muito, mas quase não chega gente nova.', alto: 'O interesse está alto em várias fontes, sem confirmar ainda público novo.', normal: 'Interesse dentro do habitual do último ano.', adormecido: 'O público geral está desligado do tema.', sem_dados: 'Faltam dados recentes para ler o estado.' }[r.state];
    const b = { forte: 'Entram pessoas e dinheiro a um ritmo próximo do da onda de 2024-25.', entrada: 'Entram pessoas e dinheiro, abaixo do ritmo da onda de 2024-25.', so_pessoas: 'Há seguidores novos, mas está a sair dinheiro em stablecoins.', so_dinheiro: 'Entra dinheiro, mas as contas do setor perdem seguidores: parece capital já presente, não público novo.', saida: 'Nos últimos 30 dias as contas do setor perderam seguidores e saiu dinheiro das stablecoins.', sem_dados: '' }[r.entrants.verdict];
    const up = ['pesquisa', 'seguidores'].filter((k) => BLOCKS[k].some((m) => r.metrics[m] && !r.metrics[m].stale && r.metrics[m].base != null && r.metrics[m].v > r.metrics[m].base));
    const slow = r.entrants.people && r.entrants.people.total <= 0;   // saldo de 30 dias negativo: a perda abranda, não há ganho
    const c = r.state === 'sem_dados' ? '' : up.includes('seguidores') && slow ? `Na última semana a perda de seguidores abrandou${up.length === 2 ? ' e a pesquisa subiu' : ', mas a pesquisa não acompanha'}; ainda não chega para falar de público novo.` : up.length === 2 ? 'Para já, pesquisa e seguidores melhoram ao mesmo tempo; se durar semanas, pode ser o início de uma nova vaga.' : up.length === 1 ? `Para já, só ${up[0] === 'pesquisa' ? 'a pesquisa melhora' : 'os seguidores melhoram'}; falta a outra metade.` : 'Para já, nada aponta para uma nova vaga de público.';
    return [a, b, c].filter(Boolean).join(' ');
  }
  const API = { report, comment, build, read, stateOf, LABEL, ENTR, BLOCKS, FOL, WAVE };
  root.AMI = API; if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
