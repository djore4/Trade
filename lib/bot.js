/*
 * bot.js — tab "Laboratório": apresentação PURA (sem DOM nem rede) do painel do CryptoScan devolvido pela função cs-dash.
 * Corre no browser (window.AMB) e em Node (require), por isso é testável com `node --test tests/*.test.js`.
 *
 * render(d, nowMs) → HTML. Regras de leitura:
 *  - o erro-padrão do R médio é aproximado por 1/√n (desvio de ~1 R observado em agosto). Assim fica visível quanto vale cada número;
 *  - com menos de 30 sinais fechados não se tira conclusão nenhuma (mostra-se "sem leitura").
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AMB = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MIN_READ = 30, TARGET = 100;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (v, d = 0) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('pt-PT', { minimumFractionDigits: d, maximumFractionDigits: d });
  const fR = v => v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '−') + nf(Math.abs(v), 2) + ' R';
  const fP = v => v == null || !isFinite(v) ? '—' : nf(v * 100, 0) + '%';
  const fM = v => v == null || !isFinite(v) ? '—' : nf(v / 1e6, 0) + ' M$';
  const cR = v => v == null ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '';
  const se = n => n > 0 ? 1 / Math.sqrt(n) : null;

  function rel(ts, now) {
    if (!ts) return '—';
    const m = Math.round((now - Date.parse(ts)) / 60000), a = Math.abs(m), fut = m < 0;
    const t = a < 1 ? 'agora' : a < 60 ? `${a} min` : a < 2880 ? `${Math.round(a / 60)} h` : `${Math.round(a / 1440)} d`;
    return t === 'agora' ? t : fut ? `daqui a ${t}` : `há ${t}`;
  }
  const hhmm = ts => { const d = new Date(ts); return d.toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };

  // Próxima corrida do cron '5-59/15 * * * *' (minutos 5, 20, 35, 50).
  function nextRun(now) {
    const d = new Date(now); d.setUTCSeconds(0, 0);
    for (let i = 1; i <= 16; i++) { const t = new Date(d.getTime() + i * 60000); if (t.getUTCMinutes() % 15 === 5) return t.getTime(); }
    return null;
  }

  // O que está a acontecer, em frases curtas e honestas.
  function headline(d, now) {
    const s = d.state || {}, st = d.sample?.all || {}, l = d.last24 || {}, run = (d.runs || [])[0];
    const out = [];
    if (!s.enabled) out.push({ c: 'neg', t: 'Bot desligado: não corre análises.' });
    else if (s.killswitch || s.dry_run) out.push({ c: 'amber', t: 'Modo observação: analisa e regista sinais, não abre ordens.' });
    else out.push({ c: 'pos', t: s.auto_confirm ? 'Modo automático: pode abrir ordens sozinho.' : 'Modo semi-automático: propõe ordens para confirmares.' });
    if (!run) out.push({ c: 'amber', t: 'Ainda não há corridas registadas.' });
    else if (now - Date.parse(run.ran_at) > 40 * 60000) out.push({ c: 'neg', t: `Última corrida ${rel(run.ran_at, now)}: o cron pode estar parado.` });
    if (l.error_rate != null && l.error_rate > 0.1) out.push({ c: 'amber', t: `${fP(l.error_rate)} dos pares falharam na Bybit nas últimas 24 h: esses ativos ficam por avaliar nessa corrida.` });
    if (!st.n) out.push({ c: 'mut', t: 'Amostra atual ainda sem sinais. Zero sinais também é um resultado: os filtros podem estar apertados demais.' });
    else if ((st.settled || 0) < MIN_READ) out.push({ c: 'mut', t: `${st.settled || 0} de ${MIN_READ} sinais fechados: ainda sem leitura estatística, é cedo para conclusões.` });
    else {
      const e = se(st.settled), lo = st.avg_r - 2 * e, hi = st.avg_r + 2 * e;
      out.push({ c: lo > 0 ? 'pos' : hi < 0 ? 'neg' : 'mut', t: lo > 0 ? `R médio ${fR(st.avg_r)} com intervalo acima de zero: indício de edge, ainda por confirmar fora da amostra.` : hi < 0 ? `R médio ${fR(st.avg_r)} com intervalo abaixo de zero: o sistema perde.` : `R médio ${fR(st.avg_r)} ± ${nf(2 * e, 2)}: não se distingue de zero.` });
    }
    return out;
  }

  const kpi = (l, v, sub = '', c = '') => `<div class="bk"><div class="lbl">${esc(l)}</div><div class="bv num ${c}">${v}</div>${sub ? `<div class="bs mut">${sub}</div>` : ''}</div>`;

  function sampleRow(name, x) {
    x = x || {};
    return `<tr><td>${esc(name)}</td><td class="num">${nf(x.n)}</td><td class="num">${nf(x.hours)}</td><td class="num">${nf(x.settled)}</td><td class="num ${cR(x.avg_r)}">${fR(x.avg_r)}</td><td class="num">${fP(x.win)}</td></tr>`;
  }

  function render(d, now = Date.now(), opt) {
    if (!d) return '<div class="card"><div class="empty">Sem dados.</div></div>';
    const s = d.state || {}, sm = d.sample || {}, all = sm.all || {}, l = d.last24 || {};
    const runs = d.runs || [], uni = d.universe || [], an = d.analyses || [];
    const nx = nextRun(now), elapsedH = (now - Date.parse(d.sample_start)) / 3600000;
    const pend = an.filter(a => a.status === 'agendada').sort((a, b) => String(a.due_at).localeCompare(String(b.due_at)));
    const done = an.filter(a => a.status !== 'agendada');
    const settled = all.settled || 0, prog = Math.min(1, settled / TARGET);

    let h = '';
    // 1. Agora
    const sAgora = `<section class="card"><h2>Agora <span class="mut" style="text-transform:none;letter-spacing:0">motor ${esc(d.engine_version)}</span></h2>
      <ul class="bhl">${headline(d, now).map(x => `<li class="${x.c}">${esc(x.t)}</li>`).join('')}</ul>
      <div class="bkg">
        ${kpi('Última corrida', runs[0] ? rel(runs[0].ran_at, now) : '—', runs[0] ? hhmm(runs[0].ran_at) : '')}
        ${kpi('Próxima corrida', nx ? rel(new Date(nx).toISOString(), now) : '—', 'a cada 15 min')}
        ${kpi('Amostra atual', nf(elapsedH, elapsedH < 10 ? 1 : 0) + ' h', 'desde ' + hhmm(d.sample_start))}
        ${kpi('Próxima revisão', pend[0] ? rel(pend[0].due_at, now) : '—', pend[0] ? hhmm(pend[0].due_at) : '')}
      </div></section>`;

    // 2. Amostra
    const sAmostra = `<section class="card"><h2>Amostra atual <span class="mut" style="text-transform:none;letter-spacing:0">sinais desde ${esc(hhmm(d.sample_start))}</span></h2>
      <div class="bkg">
        ${kpi('Sinais', nf(all.n), `${nf(all.open)} em aberto`)}
        ${kpi('Horas distintas', nf(all.hours), 'sinais na mesma hora estão correlacionados')}
        ${kpi('Fechados', nf(settled), `meta ${TARGET}`)}
        ${kpi('R médio', fR(all.avg_r), settled ? `± ${nf(2 * se(settled), 2)} R (95%)` : 'sem fechados', cR(all.avg_r))}
      </div>
      <div class="bprog" title="${settled} de ${TARGET} sinais fechados"><i style="width:${(prog * 100).toFixed(1)}%"></i><b style="left:${(MIN_READ / TARGET * 100)}%"></b></div>
      <div class="bs mut">Primeira leitura aos ${MIN_READ} fechados (erro ±${nf(2 * se(MIN_READ), 2)} R); leitura útil perto dos ${TARGET} (±${nf(2 * se(TARGET), 2)} R).</div>
      <div class="btw"><table class="bt"><thead><tr><th></th><th>Sinais</th><th>Horas</th><th>Fechados</th><th>R médio</th><th>Acerto</th></tr></thead><tbody>
        ${sampleRow('Lista core: regra', sm.rule)}${sampleRow('Lista core: manual', sm.manual)}${sampleRow('Fora da lista', sm.broad)}
      </tbody></table></div>
      ${(d.signals || []).length ? `<div class="lbl" style="margin:14px 0 6px">Últimos sinais</div><div class="btw"><table class="bt"><thead><tr><th>Quando</th><th>Ativo</th><th>Lado</th><th>Score</th><th>Stop</th><th>Estado</th><th>R</th></tr></thead><tbody>
        ${d.signals.map(x => `<tr><td>${esc(hhmm(x.created_at))}</td><td>${esc(x.symbol)}${x.universe ? '' : ' <span class="mut">·fora</span>'}</td><td class="${x.side === 'long' ? 'pos' : 'neg'}">${esc(x.side)}</td><td class="num">${nf(x.score)}</td><td class="num">${x.stop_pct == null ? '—' : nf(x.stop_pct, 1) + '%'}</td><td>${esc(x.status)}</td><td class="num ${cR(x.outcome_r)}">${fR(x.outcome_r)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
    </section>`;

    // 3. Corridas
    const sRuns = `<section class="card"><h2>Corridas <span class="mut" style="text-transform:none;letter-spacing:0">últimas 24 h</span></h2>
      <div class="bkg">
        ${kpi('Corridas', nf(l.runs), 'esperadas: 96')}
        ${kpi('Ativos analisados', nf(l.scanned), l.runs ? `~${nf(l.scanned / l.runs)} por corrida` : '')}
        ${kpi('Falhas Bybit', nf(l.fetch_errors), l.error_rate == null ? '' : `${fP(l.error_rate)} dos pares · ${nf(l.core_fetch_errors)} core · ${nf(l.retries)} novas tentativas`, l.error_rate > 0.1 ? 'amber' : '')}
        ${kpi('Candidatos', nf(l.candidates), `${nf(l.core_candidates)} na lista core · ${nf(l.logged)} registados`)}
      </div>
      ${runs.length ? `<div class="btw"><table class="bt"><thead><tr><th>Hora</th><th>Analisados</th><th>Falhas</th><th>Candidatos</th><th>Duração</th><th>Nota</th></tr></thead><tbody>
        ${runs.map(r => `<tr><td>${esc(hhmm(r.ran_at))}</td><td class="num">${nf(r.scanned)}<span class="mut"> (${nf(r.core_scanned)} core)</span></td><td class="num ${r.fetch_errors ? 'amber' : ''}">${nf(r.fetch_errors)}${r.core_fetch_errors ? `<span class="mut"> (${nf(r.core_fetch_errors)} core)</span>` : ''}${r.retries ? `<span class="mut"> · ${nf(r.retries)} repet.</span>` : ''}</td><td class="num">${nf(r.candidates)}</td><td class="num">${r.duration_ms == null ? '—' : nf(r.duration_ms / 1000, 1) + ' s'}</td><td class="mut">${esc(r.slot_note || '')}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Sem corridas registadas.</div>'}
      ${rejectsHtml(l, runs[0])}
    </section>`;

    // 4. Análises e decisões
    const sLog = `<section class="card"><h2>Análises e decisões</h2><div class="btl">
      ${pend.map(a => item(a, now, true)).join('')}${done.map(a => item(a, now, false)).join('')}
      ${an.length ? '' : '<div class="empty">Sem registos.</div>'}</div></section>`;

    // 5. Lista fixa
    const lists = [...new Set(uni.map(u => u.list_name))];
    const sUni = `<section class="card"><h2>Lista fixa <span class="mut" style="text-transform:none;letter-spacing:0">${esc(lists.join(', '))} · ${uni.length} ativos</span></h2>
      <div class="buni">${uni.map(u => `<span class="bchip ${u.origin === 'manual' ? 'man' : ''}" title="volume mediano 30 d: ${esc(fM(u.med_turnover_30d))}">${esc(u.coin)}<i>${esc(fM(u.med_turnover_30d))}</i></span>`).join('')}</div>
      <div class="bs mut">Laranja: pela regra (top por volume mediano a 30 dias). Contorno: escolha manual. ${uni[0]?.review_at ? 'Revisão da lista: ' + esc(hhmm(uni[0].review_at)) + '.' : ''}</div></section>`;

    // 6. Histórico por versão
    const sHist = `<section class="card"><h2>Histórico por versão do motor</h2><div class="btw"><table class="bt"><thead><tr><th>Versão</th><th>Origem</th><th>Período</th><th>Sinais</th><th>Fechados</th><th>R médio</th></tr></thead><tbody>
      ${(d.history || []).map(g => `<tr><td>${esc(g.version)}</td><td>${esc(g.source)}</td><td class="mut">${esc(hhmm(g.first).slice(0, 5))}–${esc(hhmm(g.last).slice(0, 5))}</td><td class="num">${nf(g.n)}</td><td class="num">${nf(g.settled)}</td><td class="num ${cR(g.avg_r)}">${fR(g.avg_r)}</td></tr>`).join('')}
    </tbody></table></div><div class="bs mut">Versões diferentes não se somam: cada uma é uma amostra própria.</div></section>`;

    // 7. Configuração
    const sCfg = `<section class="card"><h2>Configuração e limites</h2><div class="bkg">
      ${kpi('Modo', esc(s.sensitivity || '—'), s.recalibrate ? 'com recalibração' : 'sem recalibração')}
      ${kpi('Capital · alavanca', `${nf(s.capital)} $ · ${nf(s.leverage)}×`, `risco ${nf(s.risk_pct, 2)}% por trade`)}
      ${kpi('Limites diários', `${nf(s.max_daily_orders)} ordens`, `risco máx. ${nf(s.max_daily_risk_usd, 2)} $`)}
      ${kpi('Posições', `máx. ${nf(s.max_open_positions)}`, `nocional máx. ${nf(s.max_notional_usd)} $`)}
      ${kpi('Proteções', [s.killswitch && 'killswitch', s.dry_run && 'dry-run'].filter(Boolean).join(' · ') || 'nenhuma', s.auto_confirm ? 'confirmação automática' : 'confirmação manual', s.killswitch || s.dry_run ? 'amber' : 'pos')}
    </div></section>`;
    // Modo investigação (há hipóteses registadas): o topo mostra o estado da investigação; o f2c passa a referência congelada.
    if ((d.hypotheses || []).length) {
      // Laboratório: o essencial à vista (veredicto, mercado hoje, uma linha por estratégia testada); o resto fechado.
      const scanA = latestWith(an, 'scan'), portA = latestWith(an, 'portfolio');
      h += labCard(d, now) + zonesCard(an) + paperCard(d.paper, now) + strategiesCard(an, d.hypotheses) + nextCard(pend[0], now);
      h += det('Como funciona a investigação', 'hipóteses, passos até dinheiro real e onde há informação nos dados',
        pipelineCard(scanA, portA, d.hypotheses) + researchCard(d.hypotheses) + (scanA ? scanCard(scanA) : ''));
      h += det('Registo de análises e decisões', `${done.length} ${done.length === 1 ? 'registo' : 'registos'}`, sLog);
      h += det('Bot e infraestrutura', 'motor f2c congelado, universo de ativos, saúde técnica e limites',
        (d.universe_engine && d.universe_engine.snapshot_at ? universeCard(d.universe_engine) : '') + funnelCard(runs[0]) + sAmostra + sAgora + sRuns + sUni + sHist + sCfg);
      if (!opt || opt.foot !== false) h += foot(d);
      return h;
    }
    {
      // Nível 1: três perguntas · nível 2: o funil (porquê) e a próxima decisão · nível 3: detalhe, fechado por defeito.
      h += simpleCard(d, now) + funnelCard(runs[0]) + nextCard(pend[0], now);
      h += det('Resultados da amostra', 'sinais, R médio e margem de erro', sAmostra);
    }
    h += det('Saúde técnica', 'corridas, falhas da Bybit e motivos de rejeição', sAgora + sRuns);
    h += det('Registo de análises e decisões', `${done.length} ${done.length === 1 ? 'registo' : 'registos'}`, sLog);
    h += det('Lista, histórico e configuração', 'ativos, versões do motor e limites de risco', sUni + sHist + sCfg);
    if (!opt || opt.foot !== false) h += foot(d);
    return h;
  }
  const foot = d => `<div class="foot" style="text-align:center">Atualizado ${esc(hhmm(d.now))} · informação preliminar, não é recomendação.</div>`;

  // ── Simulador "e se…" ─────────────────────────────────────────────────────
  // sim = resposta de cs-dash?sim=1: { runs: [{ t, k: limites em vigor, p: [[símbolo, core, dir, score, conf, stop%, flags], …] }] }.
  // passes() é cópia de simPass() em supabase/functions/_shared/cs-engine.ts (o teste do motor garante que bate com o bot): manter iguais.
  function passes(r, k) {
    const dir = r[2], score = r[3], conf = r[4], stop = r[5], f = r[6];
    return dir !== 0 && score >= k.score && (f & 1) === 1 && (f & 6) === 0 && conf >= k.conf
      && stop != null && stop > 0 && stop <= k.stop && !(k.liq && (f & 8));
  }
  const simDefaults = sim => (sim && sim.runs && sim.runs[0] && sim.runs[0].k) || { score: 22, conf: 3.5, stop: 4, liq: true };
  // Conta como o bot regista: 1 sinal por moeda/lado/hora (as passagens repetidas na mesma hora não duplicam).
  // Filtros pela ordem do bot; cada etapa conta leituras (moeda/lado/hora) que passam essa e todas as anteriores.
  function simStages(k) {
    return [
      { id: 'dir', t: 'Têm padrão claro (subir ou descer)', f: r => r[2] !== 0 },
      { id: 'score', t: `Score ≥ ${nf(k.score)}`, f: r => r[3] >= k.score },
      { id: 'plano', t: 'Plano compensa custos e R:R', f: r => (r[6] & 7) === 1 },
      { id: 'conf', t: `Confiança ≥ ${nf(k.conf, 1)}`, f: r => r[4] >= k.conf },
      { id: 'stop', t: `Stop até ${nf(k.stop, 1)}%`, f: r => r[5] != null && r[5] > 0 && r[5] <= k.stop },
      { id: 'liq', t: k.liq ? 'Volume suficiente' : 'Volume (não exigido)', f: r => !(k.liq && (r[6] & 8)) },
    ];
  }
  // Conta como o bot regista: 1 sinal por moeda/lado/hora (as passagens repetidas na mesma hora não duplicam).
  function simulate(sim, k, scope) {
    const runs = (sim && sim.runs) || [], keys = new Set(), cur = new Set(), by = new Map(), all = new Set();
    const st = simStages(k), sets = st.map(() => new Set());
    let rows = 0, noDir = 0;
    for (const run of runs) {
      const hour = String(run.t).slice(0, 13);
      for (const r of run.p || []) {
        if (scope === 'core' && !r[1]) continue;
        rows++; if (!r[2]) noDir++;
        all.add(r[0] + '|' + hour);
        const key = r[0] + '|' + r[2] + '|' + hour;
        for (let i = 0; i < st.length && st[i].f(r); i++) sets[i].add(key);
        if (run.k && passes(r, run.k)) cur.add(key);
        if (!passes(r, k)) continue;
        if (keys.has(key)) continue;
        keys.add(key);
        const g = by.get(r[0]) || { s: r[0], core: !!r[1], n: 0, long: 0, score: 0, conf: 0, stop: 0, last: run.t };
        g.n++; if (r[2] > 0) g.long++; g.score += r[3]; g.conf += r[4]; g.stop += r[5];
        by.set(r[0], g);
      }
    }
    const list = [...by.values()].map(g => ({ ...g, score: g.score / g.n, conf: g.conf / g.n, stop: g.stop / g.n })).sort((a, b) => b.n - a.n || b.score - a.score);
    const stages = st.map((x, i) => ({ id: x.id, t: x.t, n: sets[i].size }));
    // Onde trava: a etapa que leva a contagem a zero; se nenhuma chega a zero, a de maior queda.
    let block = null, prev = all.size, drop = -1;
    for (const x of stages) {
      if (x.n === 0 && prev > 0) { block = x.id; break; }
      if (prev - x.n > drop) { drop = prev - x.n; block = x.id; }
      prev = x.n;
    }
    return { runs: runs.length, rows, noDir, readings: all.size, stages, block, signals: keys.size, current: cur.size, coins: list.length, list };
  }
  function simResult(sim, k, scope) {
    const r = simulate(sim, k, scope), d0 = simDefaults(sim);
    if (!r.runs) return '<div class="empty">Ainda não há análises com os valores por moeda. Aparecem a partir da próxima corrida do bot (de 15 em 15 min).</div>';
    const same = k.score === d0.score && k.conf === d0.conf && k.stop === d0.stop && k.liq === d0.liq;
    const hrs = r.runs > 1 ? Math.max(1, Math.round((Date.parse(sim.runs[0].t) - Date.parse(sim.runs[r.runs - 1].t)) / 3600000)) : 0;
    return `<div class="bsimr"><div class="bsimn"><b>${nf(r.signals)}</b><span>sinais ${same ? 'com os limites atuais' : 'com estes limites'}</span></div>
      <div class="bs">${same ? '' : `Com os limites atuais: <b>${nf(r.current)}</b>. `}Em ${nf(r.runs)} análise${r.runs === 1 ? '' : 's'}${hrs ? ` (~${nf(hrs)} h)` : ''}, ${scope === 'core' ? 'só a lista principal' : 'todas as moedas'}. ${r.coins ? nf(r.coins) + ' moeda' + (r.coins === 1 ? '' : 's') + ' diferente' + (r.coins === 1 ? '' : 's') + '.' : ''}</div>
      <div class="bsimf"><div class="bsimfr"><span>Leituras (moeda × hora)</span><b>${nf(r.readings)}</b></div>
      ${r.stages.map(x => `<div class="bsimfr${x.id === r.block ? ' blk' : ''}"><span>${esc(x.t)}${x.id === r.block ? ' <i>← trava aqui</i>' : ''}</span><b>${nf(x.n)}</b></div>`).join('')}</div>
      <div class="bs mut">${r.block === 'dir' ? 'Falta de padrão depende do mercado: nenhum limite muda isto.' : r.block === 'conf' ? `A confiança é quase o score ÷ 10 (com pequenos ajustes): pedir confiança ${nf(k.conf, 1)} equivale a pedir score perto de ${nf(k.conf * 10)}. Por isso baixar só o score não muda nada.` : r.block === 'score' ? 'O score mede a força dos sinais ativos. Baixá-lo deixa entrar leituras que o próprio motor considera fracas.' : ''}</div></div>
      ${r.list.length ? `<div class="btw"><table class="bt"><thead><tr><th>Moeda</th><th>Sinais</th><th>Lado</th><th>Score</th><th>Conf.</th><th>Stop</th></tr></thead><tbody>
      ${r.list.slice(0, 12).map(g => `<tr><td>${esc(g.s.replace(/USDT$/, ''))}${g.core ? '' : ' <span class="mut">·fora</span>'}</td><td class="num">${nf(g.n)}</td><td>${g.long === g.n ? 'long' : g.long ? 'misto' : 'short'}</td><td class="num">${nf(g.score, 1)}</td><td class="num">${nf(g.conf, 1)}</td><td class="num">${nf(g.stop, 1)}%</td></tr>`).join('')}
      </tbody></table></div>` : ''}
      <div class="bs mut">Diz quantos sinais teria havido, não se dariam lucro. Mudar um limite a meio da amostra recomeça a contagem: decide-se na revisão, com registo e nova versão do motor.</div>`;
  }
  function simControls(k, scope, hours) {
    const sl = (id, lbl, min, max, step, v, fmt) => `<label class="bsl"><span>${lbl}<b id="${id}V">${fmt(v)}</b></span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${v}"></label>`;
    return `<div class="bsimc">
      ${sl('simScore', 'Score mínimo', 10, 40, 1, k.score, v => nf(v))}
      ${sl('simConf', 'Confiança mínima', 1, 6, 0.1, k.conf, v => nf(v, 1))}
      ${sl('simStop', 'Stop máximo', 1, 10, 0.5, k.stop, v => nf(v, 1) + '%')}
      <label class="bchk"><input type="checkbox" id="simLiq" ${k.liq ? 'checked' : ''}> Exigir volume suficiente (fora da lista principal)</label>
      <div class="bseg"><button data-scope="core" class="${scope === 'core' ? 'on' : ''}">Lista principal</button><button data-scope="all" class="${scope === 'all' ? 'on' : ''}">Todas</button>
        <span style="flex:1"></span><button data-h="24" class="${hours === 24 ? 'on' : ''}">24 h</button><button data-h="48" class="${hours === 48 ? 'on' : ''}">48 h</button></div>
      <button class="bsimreset" id="simReset">Repor limites atuais</button></div>`;
  }

  const det = (t, sub, body) => `<details class="bdet"><summary><b>${esc(t)}</b><span class="mut">${esc(sub)}</span></summary>${body}</details>`;

  // Nível 1 — as três perguntas, em frases simples. c: pos (verde), amber, neg (vermelho), mut (cinzento).
  function answers(d, now) {
    const all = d.sample?.all || {}, core = d.sample?.core || {};
    const a1 = botAnswer(d, now);
    const a2 = !all.n
      ? { c: 'mut', a: `Ainda não. Nenhuma oportunidade desde ${hhmm(d.sample_start)}. Com o mercado parado isto é normal; o funil abaixo mostra onde as moedas param.` }
      : { c: 'pos', a: `Sim: ${nf(all.n)} ${all.n === 1 ? 'oportunidade' : 'oportunidades'}, ${nf(core.n)} nas 20 moedas principais, em ${nf(all.hours)} ${all.hours === 1 ? 'hora diferente' : 'horas diferentes'}.` };
    const st = all.settled || 0;
    let a3;
    if (st < MIN_READ) a3 = { c: 'mut', a: `Ainda não se sabe. ${st ? `Há ${nf(st)} trades fechados` : 'Não há trades fechados'}; são precisos pelo menos ${MIN_READ} para uma primeira leitura.` };
    else {
      const e = 2 * se(st), lo = all.avg_r - e, hi = all.avg_r + e;
      a3 = lo > 0 ? { c: 'pos', a: `Há indícios de que sim: ganha em média ${fR(all.avg_r)} por trade, e mesmo no pior cenário provável fica acima de zero.` }
        : hi < 0 ? { c: 'neg', a: `Não: perde em média ${fR(all.avg_r)} por trade, e mesmo no melhor cenário provável fica abaixo de zero.` }
        : { c: 'amber', a: `Ainda não dá para dizer: a média é ${fR(all.avg_r)} por trade, mas pode estar entre ${fR(lo)} e ${fR(hi)}.` };
    }
    return [
      { q: 'O bot está a funcionar?', ...a1 },
      { q: 'Encontrou oportunidades?', ...a2 },
      { q: 'Ganha dinheiro?', ...a3 },
    ];
  }
  function botAnswer(d, now) {
    const s = d.state || {}, l = d.last24 || {}, run = (d.runs || [])[0];
    let a1;
    if (!s.enabled) a1 = { c: 'neg', a: 'Não. O bot está desligado.' };
    else if (!run) a1 = { c: 'amber', a: 'Ainda não há corridas registadas.' };
    else if (now - Date.parse(run.ran_at) > 40 * 60000) a1 = { c: 'neg', a: `Parece parado: a última análise foi ${rel(run.ran_at, now)}. Devia ser a cada 15 minutos.` };
    else if (l.error_rate != null && l.error_rate > 0.1) a1 = { c: 'amber', a: `Sim, mas com falhas: a Bybit recusou ${fP(l.error_rate)} dos pedidos. Parte das moedas fica por analisar.` };
    else a1 = { c: 'pos', a: `Sim. Analisou o mercado ${nf(l.runs)} ${l.runs === 1 ? 'vez' : 'vezes'} nas últimas 24 h, a última ${rel(run.ran_at, now)}${run.fetch_errors ? `, com ${nf(run.fetch_errors)} moedas por ler` : ', sem falhas'}.` };
    return a1;
  }
  // Modo investigação: as três perguntas passam a ser sobre o edge, a investigação e a recolha de dados.
  const ACTIVE = h => h.status !== 'rejeitada' && h.status !== 'retirada';
  function researchAnswers(d, now) {
    const H = d.hypotheses || [], s = d.state || {};
    const val = H.filter(h => h.status === 'validada'), cand = H.filter(h => h.status === 'candidata' || h.status === 'paper');
    const ref = H.find(h => h.family === 'referencia');
    const avg = ref && ref.metrics && ref.metrics.avg_r;
    const tested = H.filter(h => h.status === 'rejeitada');
    const pa = latestWith(d.analyses || [], 'portfolio'), pm = pa && pa.metrics.portfolio;
    const lastPort = pm ? 'carteira long/short entre moedas' : null;
    const lastPortGross = pm && pm.configs && pm.configs[pm.main] ? pm.configs[pm.main].base.ann_gross : 0;
    const paperH = cand.filter(h => h.status === 'paper'), failedOos = paperH.filter(h => h.metrics && h.metrics.holdout_pass === false);
    const pStart = paperStart(d.paper);
    const q1 = val.length ? { c: 'pos', a: `Sim: ${val.map(h => h.name).join(', ')} passou todos os testes, incluindo o paper trading.` }
      : paperH.length ? { c: 'amber', a: `Ainda não. ${paperH.map(h => h.name).join(' e ')} ${paperH.length === 1 ? 'está' : 'estão'} em paper trading (sem dinheiro)${pStart ? ' desde ' + pStart : ''}.${failedOos.length ? ` ${failedOos.map(h => h.name).join(' e ')} falhou o teste nos 6 meses trancados: ganhou antes de custos, mas não chega para os pagar.` : ''} Dinheiro real só depois de 6 meses de paper com retorno positivo.` }
      : cand.some(h => (h.gate || 0) >= 2) ? { c: 'amber', a: `Ainda não confirmada: ${cand.filter(h => (h.gate || 0) >= 2).map(h => h.name).join(', ')} passou o teste fora da amostra e falta o paper trading.` }
      : cand.length ? { c: 'amber', a: `Ainda não, mas há ${cand.length === 1 ? 'uma candidata' : nf(cand.length) + ' candidatas'}: ${cand.map(h => h.name).join(' e ')} ${cand.length === 1 ? 'passou' : 'passaram'} no histórico desde 2020, depois de custos. Falta o teste nos 6 meses trancados e o paper trading.` }
      : tested.length > 1 ? { c: 'neg', a: `Ainda não. ${nf(tested.length)} estratégias testadas com custos reais, nenhuma passou.${lastPort ? ` A última (${lastPort}) ${lastPortGross > 0 ? 'ganha antes de custos e perde depois' : 'perde mesmo antes de custos'}.` : ''}` }
      : { c: 'neg', a: `Ainda não. ${avg != null ? `O motor que estava a correr (f2c) foi testado em 12 meses e perde ${fR(avg)} por trade depois de custos; ficou congelado como referência.` : 'Nenhuma hipótese passou os testes.'}` };
    const act = H.filter(ACTIVE), testing = act.filter(h => h.status === 'em teste');
    const nextH = act.filter(h => h.status === 'rascunho').sort((a, b) => a.ord - b.ord)[0];
    const rejNew = H.filter(h => h.status === 'rejeitada' && h.family !== 'referencia').length;
    const q2 = testing.length ? { c: 'amber', a: `A testar: ${testing.map(h => h.name).join(', ')}.${nextH ? ` Depois: ${nextH.name}.` : ''}` }
      : act.length && rejNew ? { c: 'mut', a: `${nf(act.length)} ${act.length === 1 ? 'hipótese por testar' : 'hipóteses por testar'}; ${nf(rejNew)} ${rejNew === 1 ? 'já foi rejeitada' : 'já foram rejeitadas'} nos testes.${nextH ? ` A próxima: ${nextH.name}.` : ''}` }
      : act.length ? { c: 'mut', a: `${nf(act.length)} ${act.length === 1 ? 'hipótese registada' : 'hipóteses registadas'}, ${act.some(h => h.gate > 0) ? 'em curso' : 'nenhuma testada ainda'}.${nextH ? ` A próxima: ${nextH.name}.` : ''}` }
      : { c: 'mut', a: 'Nenhuma hipótese registada.' };
    const b = botAnswer(d, now), off = s.killswitch || s.dry_run;
    const q3 = { c: b.c, a: b.a + (off ? ' Só recolhe dados: não abre ordens.' : '') };
    return [
      { q: 'Já temos uma estratégia com edge?', ...q1 },
      { q: 'O que estamos a investigar?', ...q2 },
      { q: 'O bot está a recolher dados?', ...q3 },
    ];
  }

  // Gates de promoção (docs/auditoria-2026-12.md). gate da hipótese = último gate passado.
  const GATES = [
    { n: 0, t: 'Medição correta', s: 'dados sem futuro, custos e funding' },
    { n: 1, t: 'Exploratório', s: 'positivo no período de descoberta' },
    { n: 2, t: 'Fora da amostra', s: 'positivo em dados nunca usados' },
    { n: 3, t: 'Paper trading', s: 'confirma ao vivo na Bybit, sem dinheiro' },
    { n: 4, t: 'Capital real', s: 'pouco capital, com limites de perda' },
  ];
  const ST = { rascunho: ['Por testar', 'mut'], 'em teste': ['Em teste', 'amber'], rejeitada: ['Rejeitada', 'neg'], candidata: ['Candidata', 'acc'], paper: ['Paper trading', 'acc'], validada: ['Validada', 'pos'], retirada: ['Retirada', 'mut'] };
  const ST_ORDER = ['validada', 'paper', 'candidata', 'em teste', 'rascunho', 'rejeitada', 'retirada'];
  const FAM = { referencia: 'referência', tendencia: 'tendência', reversao: 'reversão', momentum: 'momentum', carry: 'carry', volatilidade: 'volatilidade' };
  function researchCard(H) {
    const act = H.filter(ACTIVE);
    const at = n => act.filter(h => (h.gate || 0) === n).length;
    const list = [...H].sort((a, b) => ST_ORDER.indexOf(a.status) - ST_ORDER.indexOf(b.status) || a.ord - b.ord);
    return `<section class="card"><h2>Investigação</h2>
      <div class="bs mut" style="margin:-4px 0 12px">Cada hipótese é escrita antes de ser testada e só avança se passar o passo anterior. Os últimos 6 meses de dados estão trancados para o teste final.</div>
      <div class="bgates">${GATES.map(g => `<div class="bgate"><b class="num">${g.n}</b><div><div class="bgt">${esc(g.t)}</div><div class="bs mut">${esc(g.s)}</div></div>${g.n ? `<span class="bgn">${at(g.n - 1) ? nf(at(g.n - 1)) + ' à porta' : ''}</span>` : ''}</div>`).join('')}</div>
      <div class="bhyps">${list.map(hypItem).join('')}</div></section>`;
  }
  // ── Do scan ao backtest: o caminho de uma ideia até ser estratégia ─────────
  // Os dados vêm do registo de análises (cs_analyses.metrics.scan e .portfolio), escritos pelo laboratório.
  const latestWith = (an, key) => an.filter(a => a.metrics && a.metrics[key]).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
  const fPct = (v, d = 1) => v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '−') + nf(Math.abs(v * 100), d) + '%';
  const fSh = v => v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '−') + nf(Math.abs(v), 2);
  const fIC = v => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + nf(Math.abs(v), 1);
  const fBE = v => v == null || !isFinite(v) ? '—' : v <= 0 ? 'nenhum' : nf(v, 2) + '%';
  const PASSING = ['candidata', 'paper', 'validada'];

  // Leitura de uma feature a partir do IC a 24 h no universo dinâmico e do IC dos 2 últimos trimestres.
  function featureRead(f) {
    const a = Math.abs(f.dyn || 0);
    if (a < 1.5) return ['sem informação', 'mut'];
    if (f.recent != null && Math.sign(f.recent) !== Math.sign(f.dyn) && Math.abs(f.recent) >= 1) return ['virou de sinal', 'amber'];
    if (f.recent != null && Math.abs(f.recent) < a / 2) return ['a enfraquecer', 'amber'];
    return ['estável', 'pos'];
  }

  function pipelineCard(scanA, portA, H) {
    H = H || [];
    const sc = scanA && scanA.metrics.scan;
    const info = sc ? (sc.features || []).filter(f => featureRead(f)[0] !== 'sem informação').length : null;
    const tested = H.filter(h => h.status !== 'rascunho' && h.status !== 'retirada').length;
    const pass = H.filter(h => PASSING.includes(h.status)).length;
    const lesson = !tested ? 'Ainda nenhuma ideia foi testada com custos.'
      : pass && H.some(h => h.status === 'paper') ? `${nf(pass)} ${pass === 1 ? 'estratégia passou' : 'estratégias passaram'} na descoberta e ${pass === 1 ? 'está' : 'estão'} em paper trading. Nenhuma foi confirmada fora da amostra.`
      : pass ? `${nf(pass)} ${pass === 1 ? 'estratégia passou' : 'estratégias passaram'} na descoberta; falta o teste fora da amostra e o paper trading.`
      : info ? 'Há informação nos dados, mas até agora é mais pequena do que o custo de a explorar. É aqui que a investigação está.'
      : 'Nenhuma estratégia testada passou depois de custos.';
    return `<section class="card"><h2>Caminho da investigação</h2>
      <div class="bs mut" style="margin:-4px 0 12px">De uma variável medida até uma estratégia que paga os custos: cada passo filtra o anterior.</div>
      <div class="bkg">
        ${kpi('1 · Variáveis medidas', sc ? nf(sc.tested) : '—', sc ? `${esc(sc.period)}, entre moedas` : 'scan por correr')}
        ${kpi('2 · Com informação', info == null ? '—' : nf(info), 'IC a 24 h ≥ 1,5 entre as principais', info ? 'pos' : '')}
        ${kpi('3 · Testadas com custos', nf(tested), 'backtest com custos e funding')}
        ${kpi('4 · Passam os gates', nf(pass), pass ? 'falta fora da amostra' : 'nenhuma até agora', pass ? 'pos' : 'neg')}
      </div>
      <div class="bs" style="margin-top:10px">${esc(lesson)}</div></section>`;
  }

  const CFG = {
    'combo-d-ivol': 'Combinado, diário', 'lowvol-d-ivol': 'Baixa volatilidade, diário', 'reversal-d-ivol': 'Reversão, diário',
    'combo-w-ivol': 'Combinado, semanal', 'lowvol-w-ivol': 'Baixa volatilidade, semanal', 'combo-d-eq': 'Combinado, pesos iguais',
    'combo-d-ivol-buf': 'Combinado, com histerese', 'random-d-ivol': 'Aleatório (controlo)',
    'tsm-w': 'Tendência, semanal', 'tsm-3d': 'Tendência, 3 dias', 'tsm-w-long': 'Tendência, só long', 'xsm-w': 'Momentum entre moedas',
    'btc-tsm-w': 'Tendência, só BTC', 'hold-w': 'Comprar e segurar (top 50)', 'btc-hold': 'Comprar e segurar BTC', 'random-ts-w': 'Direção aleatória (controlo)',
  };
  // Curva de capital (vol-alvo 15%) de uma ou mais séries, em SVG simples.
  function curveSvg(series) {
    const pts = series.flatMap(s => s.curve.map(c => c[1]));
    if (!pts.length) return '';
    const lo = Math.min(1, ...pts), hi = Math.max(1, ...pts), W = 600, Hh = 140, pad = 4;
    const y = v => (pad + (hi - v) / ((hi - lo) || 1) * (Hh - 2 * pad)).toFixed(1);
    const line = s => { const n = s.curve.length; return s.curve.map((c, i) => `${(i / Math.max(1, n - 1) * W).toFixed(1)},${y(c[1])}`).join(' '); };
    const first = series[0].curve[0][0], last = series[0].curve[series[0].curve.length - 1][0];
    return `<svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" style="width:100%;height:140px;display:block" role="img" aria-label="curva de capital">
      <line x1="0" x2="${W}" y1="${y(1)}" y2="${y(1)}" stroke="var(--line)" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>
      ${series.map(s => `<polyline points="${line(s)}" fill="none" stroke="${s.color}" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join('')}
    </svg>
    <div class="bs mut" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><span>${esc(first)}</span>
      <span>${series.map(s => `<span style="color:${s.color}">━</span> ${esc(s.label)} (${nf(s.curve[s.curve.length - 1][1], 2)})`).join(' &nbsp; ')}</span><span>${esc(last)}</span></div>`;
  }

  // ── Laboratório: resumo ──────────────────────────────────────────────────
  // Estado de mercado de hoje (do último backtest de tendência): cada variável vira um chip; vermelho = ambiente defensivo.
  const RISK_OFF = { btc_ma200: 'abaixo', alts_btc: 'BTC a ganhar', dxy: 'a subir', liq: 'a encolher', juro2a: 'a subir', fng: 'medo extremo', vix: 'stress' };
  const RISK_ON = { btc_ma200: 'acima', alts_btc: 'alts a ganhar', dxy: 'a descer', liq: 'a crescer', juro2a: 'a descer', fng: 'ganância extrema', vix: 'calmo' };
  const SHORT = { btc_ma200: 'BTC vs média 200 d', alts_btc: 'Altcoins vs BTC (28 d)', dxy: 'Dólar (60 d)', liq: 'Liquidez Fed (13 sem.)', juro2a: 'Juro 2 anos (90 d)', fng: 'Fear & Greed', vix: 'VIX' };
  function marketChips(today) {
    if (!today || !today.length) return '';
    const off = today.filter(r => r.state && RISK_OFF[r.id] === r.state).length, known = today.filter(r => r.state).length;
    return `<div class="lbl" style="margin:14px 0 6px">Mercado hoje · ${nf(off)} de ${nf(known)} variáveis em modo defensivo</div>
      <div class="bchips">${today.map(r => { const c = !r.state ? 'mut' : RISK_OFF[r.id] === r.state ? 'neg' : RISK_ON[r.id] === r.state ? 'pos' : 'mut';
        return `<span class="bmc ${c}" title="${esc(r.note || '')}"><b>${esc(SHORT[r.id] || r.label)}</b> ${esc(r.state || 'sem dados')}${r.value && r.value !== '—' ? ` <i>${esc(r.value)}</i>` : ''}</span>`; }).join('')}</div>
      <div class="bs mut" style="margin-top:6px">Descreve o ambiente; não é sinal de compra ou venda. Se alguma destas variáveis previu alguma coisa no passado está em “Tendência e regime”, em baixo.</div>`;
  }
  // ── Paper trading (cs-paper): carteiras semanais marcadas todos os dias, sem dinheiro ─────────
  const PAPER_NAME = { 'xsm-w': 'Momentum entre moedas', 'tsm-w': 'Tendência semanal', 'tsm-3d': 'Tendência 3 dias' };
  const PAPER_COLOR = { 'xsm-w': 'var(--accent)', 'tsm-w': 'var(--blue)', 'tsm-3d': 'var(--amber)' };
  const dmy = iso => { const x = new Date(iso); return isNaN(x) ? '' : `${String(x.getUTCDate()).padStart(2, '0')}/${String(x.getUTCMonth() + 1).padStart(2, '0')}/${x.getUTCFullYear()}`; };
  function paperStart(p) {
    const M = (p && p.marks) || [];
    if (!M.length) return '';
    return dmy(M.reduce((a, m) => (m.t < a ? m.t : a), M[0].t));
  }
  function paperCard(p, now) {
    const M = (p && p.marks) || [], P = (p && p.positions) || [];
    if (!M.length) return '';
    const ORD = ['xsm-w', 'tsm-3d', 'tsm-w'], oi = id => (ORD.indexOf(id) + 1) || 9;
    const ids = [...new Set(M.map(m => m.strategy))].sort((a, b) => oi(a) - oi(b));
    const by = id => M.filter(m => m.strategy === id).sort((a, b) => String(a.t).localeCompare(String(b.t)));
    const rows = ids.map(id => {
      const ms = by(id), last = ms[ms.length - 1], pos = P.filter(x => x.strategy === id);
      const days = Math.round((Date.parse(last.t) - Date.parse(ms[0].t)) / 864e5);
      const ret = (+last.equity || 1) - 1, nL = pos.filter(x => x.weight > 0).length, nS = pos.filter(x => x.weight < 0).length;
      return { id, ms, last, days, ret, nL, nS, pos };
    });
    const series = rows.filter(r => r.ms.length > 1).map(r => ({ label: PAPER_NAME[r.id] || r.id, color: PAPER_COLOR[r.id] || 'var(--accent)', curve: r.ms.map(m => [String(m.t).slice(0, 10), +m.equity]) }));
    const top = (r, side) => r.pos.filter(x => side > 0 ? x.weight > 0 : x.weight < 0).sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
      .map(x => `<span class="bchip" title="${nf(Math.abs(x.weight) * 100, 1)}%">${esc(String(x.symbol).replace(/USDT$/, ''))}<i>${nf(Math.abs(x.weight) * 100, 1)}%</i></span>`).join('');
    const stale = rows.some(r => now - Date.parse(r.last.t) > 2 * 864e5);
    return `<section class="card"><h2>Paper trading <span class="mut" style="text-transform:none;letter-spacing:0">desde ${esc(paperStart(p))} · sem dinheiro</span></h2>
      <div class="bs mut" style="margin:-4px 0 10px">As carteiras que passaram no histórico, com a mesma regra do backtest: marcação todos os dias às 00:00 UTC com preços e funding da Bybit, rebalanceamento semanal (a tendência 3 dias, a cada 3 dias), custo de 0,17% por troca. Dinheiro real só depois de 6 meses com retorno positivo.</div>
      <div class="bkg">${rows.map(r => kpi(PAPER_NAME[r.id] || r.id, fPct(r.ret, 2), `${nf(r.days)} ${r.days === 1 ? 'dia' : 'dias'} · ${nf(r.nL)} long · ${nf(r.nS)} short`, r.ret > 0 ? 'pos' : r.ret < 0 ? 'neg' : '')).join('')}</div>
      ${series.length ? `<div class="lbl" style="margin:14px 0 6px">Capital (1 = início), depois de custos e funding</div>${curveSvg(series)}` : `<div class="bs mut" style="margin-top:10px">A curva aparece a partir da segunda marcação.</div>`}
      ${stale ? `<div class="bs neg" style="margin-top:6px">A última marcação tem mais de 2 dias: o cs-paper pode estar parado.</div>` : `<div class="bs mut" style="margin-top:6px">Última marcação: ${esc(dmy(rows[0].last.t))}.</div>`}
      <details class="bsub"><summary>Posições atuais</summary>${rows.map(r => `<div class="lbl" style="margin:10px 0 4px">${esc(PAPER_NAME[r.id] || r.id)}</div>
        <div class="bs">Long</div><div class="buni">${top(r, 1) || '<span class="mut">—</span>'}</div><div class="bs" style="margin-top:6px">Short</div><div class="buni">${top(r, -1) || '<span class="mut">—</span>'}</div>`).join('')}
        <div class="bs mut" style="margin-top:8px">Pesos em % do capital, exposição bruta 1× (sem alavancagem). Momentum: long nas 20% mais fortes e short nas 20% mais fracas. Tendência: cada moeda na direção da sua tendência.</div></details></section>`;
  }
  function labCard(d, now) {
    const H = d.hypotheses || [], qs = researchAnswers(d, now), q1 = qs[0];
    const tested = H.filter(h => h.status !== 'rascunho' && h.status !== 'retirada').length;
    const pass = H.filter(h => PASSING.includes(h.status)).length;
    // A seguir: a candidata mais avançada (o próximo teste dela); senão a hipótese em teste; senão a próxima por testar.
    const candH = H.filter(h => h.status === 'candidata' || h.status === 'paper').sort((a, b) => (b.gate || 0) - (a.gate || 0) || (b.metrics?.sharpe || 0) - (a.metrics?.sharpe || 0) || a.ord - b.ord);
    const nextH = H.filter(h => h.status === 'em teste' || h.status === 'rascunho').sort((a, b) => (a.status === 'em teste' ? -1 : 0) - (b.status === 'em teste' ? -1 : 0) || a.ord - b.ord)[0];
    const NEXT_STEP = ['período trancado', 'período trancado', 'paper trading', 'capital real'];
    const nx = candH.length ? { n: candH.find(h => h.id === 'xsmom') || candH[0], s: '' } : nextH ? { n: nextH, s: ST[nextH.status] ? ST[nextH.status][0] : '' } : null;
    if (nx && !nx.s) nx.s = nx.n.status === 'paper' ? 'paper trading, 6 meses' : NEXT_STEP[Math.min(3, nx.n.gate || 0)];
    const tr = latestWith(d.analyses || [], 'trend');
    return `<section class="card blab"><h2>Laboratório</h2>
      <div class="bq"><i class="bdot ${q1.c}"></i><div><div class="bqq">Já temos uma estratégia com edge?</div><div class="bqa" style="font-weight:650">${esc(q1.a)}</div></div></div>
      <div class="bkg" style="margin-top:12px">
        ${kpi('Testadas', nf(tested), 'com custos reais')}
        ${kpi('Passaram', nf(pass), H.some(h => h.status === 'paper') ? 'na descoberta; agora em paper' : pass ? 'falta confirmar' : 'nenhuma até agora', pass ? 'pos' : 'neg')}
        ${kpi('A seguir', nx ? esc(nx.n.name) : '—', nx ? esc(nx.s) : '')}
      </div>
      ${tr ? marketChips(tr.metrics.trend.today) : ''}
      <div class="bs mut" style="margin-top:10px">${esc(qs[2].a)}</div></section>`;
  }
  // Uma linha por estratégia testada; tocar abre a curva, os gates e as configurações.
  const backtestsOf = an => an.filter(a => a.metrics && (a.metrics.portfolio || a.metrics.trend || a.metrics.range)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  // Estado de um backtest: o melhor entre a principal e a melhor da descoberta.
  function btStatus(p) {
    const S = Object.values(p.series || {});
    if (S.some(x => /todos os gates/.test(x.verdict || '') || (x.gates && x.gates.length && x.gates.every(g => g.pass)))) return ['Candidata', 'acc'];
    if (S.some(x => /candidata a paper/.test(x.verdict || ''))) return ['Candidata a paper', 'amber'];
    return ['Rejeitada', 'neg'];
  }
  function strategiesCard(an, H) {
    const bts = backtestsOf(an), ref = (H || []).find(h => h.family === 'referencia'), studies = studyRows(an);
    if (!bts.length && !ref && !studies.length) return '';
    const rows = [...studies, ...bts.map(a => {
      if (a.metrics.range) return rangeRow(a);
      const p = a.metrics.portfolio || a.metrics.trend, C = p.configs || {};
      const best = C[p.best] || C[p.main], [st, c] = btStatus(p);
      return `<details class="bxs"><summary><span class="bxn"><b>${esc(p.title || a.title)}</b>
        <span class="bxm"><span class="bst ${c}">${esc(st)}</span><span class="mut">melhor Sharpe</span> <b class="num">${best ? fSh(best.base.sharpe) : '—'}</b><span class="mut">· ${esc(p.period || '')}</span></span></span></summary>
        <div class="bxb">${btBody(a)}</div></details>`;
    })];
    if (ref) rows.push(`<details class="bxs"><summary><span class="bxn"><b>${esc(ref.name)}</b>
      <span class="bxm"><span class="bst neg">Rejeitada</span><span class="mut">por trade</span> <b class="num">${ref.metrics && ref.metrics.avg_r != null ? fR(ref.metrics.avg_r) : '—'}</b><span class="mut">· sinais de 15 min</span></span></span></summary>
      <div class="bxb"><div class="bht">${esc(ref.thesis || '')}</div>${ref.result ? `<div class="btr">${esc(ref.result)}</div>` : ''}</div></details>`);
    return `<section class="card"><h2>Estratégias testadas</h2>
      <div class="bs mut" style="margin:-4px 0 10px">Carteiras: Sharpe = retorno por unidade de risco, depois de custos (acima de 1 é bom). Trades intradiários: R médio por trade, depois de custos (acima de 0 ganha). Toca numa linha para ver o detalhe.</div>
      ${rows.join('')}</section>`;
  }
  // Backtests de trades intradiários (range trading): medidos em R por trade, não em Sharpe.
  function rangeStatus(V) {
    if (V.some(v => /^candidata \(/.test(v.verdict || ''))) return ['Candidata', 'acc'];
    if (V.some(v => /candidata a paper/.test(v.verdict || ''))) return ['Candidata a paper', 'amber'];
    return ['Rejeitada', 'neg'];
  }
  function rangeRow(a) {
    const p = a.metrics.range, V = p.variants || [], best = V.find(v => v.id === p.best) || V[0], [st, c] = rangeStatus(V);
    return `<details class="bxs"><summary><span class="bxn"><b>${esc(p.title || a.title)}</b>
      <span class="bxm"><span class="bst ${c}">${esc(st)}</span><span class="mut">melhor por trade</span> <b class="num">${best ? fR(best.net) : '—'}</b><span class="mut">· ${esc(p.period || '')}</span></span></span></summary>
      <div class="bxb">${rangeBody(a)}</div></details>`;
  }
  function rangeBody(a) {
    const p = a.metrics.range, V = p.variants || [], main = V.find(v => v.id === p.main), g = (main && main.gates) || [];
    const sent = String(a.result || '').split(/(?<=\.)\s/), rest = [...sent];
    let lead = rest.shift() || ''; while (lead.length < 20 && rest.length) lead += ' ' + rest.shift();
    const ruinAt = (p.curve || []).find(c => c[1] <= 0.005), last = ruinAt, ruin = !!ruinAt;   // primeiro ponto em que a conta fica a ~0
    const curve = p.curve && p.curve.length > 1 ? curveSvg([{ label: main ? main.name : p.main, curve: p.curve, color: 'var(--accent)' }]) : '';
    // nome curto para a tabela (cabe no telemóvel): entrada · alvo · contexto
    const SHORTV = { A: 'Toque', B: 'Rejeição', C: 'Furo', brk: 'Rutura' };
    const isRange = V.every(v => /^(A|B|C|brk)-/.test(String(v.id)));
    const short = v => { if (!isRange) return String(v.name || v.id).replace(/^Principal: /, ''); const [e, t, c] = String(v.id).split('-'); return e === 'brk' ? `Rutura · ${t === 'b' ? 'a favor' : 'ambos'}` : `${SHORTV[e] || e} · ${t === 'mid' ? 'meio' : 'longe'} · ${c === 'b' ? 'a favor' : 'ambos'}`; };
    const fr3 = v => v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '−') + nf(Math.abs(v), 2);
    const row = v => `<tr><td title="${esc(v.name)}">${esc(short(v))}${v.id === p.main ? ' <span class="mut">· principal</span>' : ''}</td><td class="num ${cR(v.net)}"><b>${fr3(v.net)}</b></td><td class="num">${fr3(v.gross)}</td><td class="num neg">−${nf(v.cost, 2)}</td><td class="num mut">${fr3(v.rnd_mean)}</td><td class="num">${nf(v.per_week, 0)}</td><td class="num">${nf(v.win * 100, 0)}%</td><td class="num ${cR(v.cons)}">${fr3(v.cons)}</td><td class="num">${fPct(v.total, 0)}</td></tr>`;
    return `<div class="bqa" style="font-weight:650">${esc(lead)}</div>${rest.length ? `<div class="bs mut" style="margin-top:4px">${esc(rest.join(' '))}</div>` : ''}
      ${curve ? `<div class="lbl" style="margin:14px 0 6px">Conta de 1000 com risco de 1% por trade (principal, custos base)</div>${curve}${ruin ? `<div class="bs neg" style="margin-top:4px">A conta chega a zero em ${esc(last[0])}.</div>` : ''}` : ''}
      ${g.length ? `<div class="lbl" style="margin:14px 0 6px">Gates da variante principal (fixados antes de correr)</div>
      <div class="btw" style="margin-top:0"><table class="bt" style="white-space:normal"><tbody>${g.map(x => `<tr><td>${x.pass ? '✅' : '❌'} ${esc(x.text)}</td><td class="num ${x.pass ? 'pos' : 'neg'}" style="white-space:nowrap">${esc(x.value)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${a.decision ? `<div class="btd" style="margin-top:8px"><span class="lbl">Decisão</span> ${esc(a.decision)}</div>` : ''}
      <details class="bsub"><summary>Todas as variantes (${nf(V.length)})</summary>
      <div class="btw"><table class="bt"><thead><tr><th>Variante</th><th>Líquido (R)</th><th>Bruto</th><th>Custos</th><th>Ao calhas</th><th>Trades/sem.</th><th>Acerto</th><th>Custos altos</th><th>Conta</th></tr></thead><tbody>
        ${[...V].sort((x, y) => (y.id === p.main) - (x.id === p.main)).map(row).join('')}</tbody></table></div>
      <div class="bs mut" style="margin-top:8px">${esc(p.note || '')} <b>R</b>: ganho ou perda por trade em múltiplos do risco (1 R = distância do stop). ${isRange ? '<b>Toque / Rejeição / Furo / Rutura</b>: tipo de entrada; <b>meio / longe</b>: alvo no meio do intervalo ou no lado oposto; <b>a favor / ambos</b>: nunca contra a tendência de 1 h, ou os dois lados sempre. ' : ''}<b>Ao calhas</b>: as mesmas entradas com a direção sorteada. A taxa de acerto não decide nada: o que conta é o líquido.</div></details>
      <div class="bs mut" style="margin-top:6px">Pré-registo: ${esc(p.prereg || '—')} · relatório: ${esc(p.report || '—')}</div>`;
  }
  function portfolioCard(a) {
    const p = a.metrics.portfolio || a.metrics.trend;
    return `<section class="card"><h2>Último backtest · ${esc(p.title || 'carteira long/short')} <span class="mut" style="text-transform:none;letter-spacing:0">${esc(p.period || '')} · ${esc(hhmm(a.at).slice(0, 5))}</span></h2>${btBody(a)}</section>`;
  }
  function btBody(a) {
    const p = a.metrics.portfolio || a.metrics.trend, C = p.configs || {}, S = p.series || {};
    const ids = [p.main, p.best].filter((x, i, arr) => x && C[x] && arr.indexOf(x) === i);
    const colors = ['var(--accent)', 'var(--blue)'];
    const curves = ids.filter(id => S[id] && S[id].curve).map((id, i) => ({ label: CFG[id] || id, curve: S[id].curve, color: colors[i] }));
    // primeira frase em destaque (juntando a seguinte quando a primeira é só "Não." ou "Sim.")
    const sent = String(a.result || '').split(/(?<=\.)\s/), rest = [...sent];
    let lead = rest.shift() || ''; while (lead.length < 20 && rest.length) lead += ' ' + rest.shift();
    const g = (S[p.main] && S[p.main].gates) || [];
    const row = id => { const b = C[id].base, c = C[id].conservador || {};
      return `<tr><td>${esc(CFG[id] || id)}${id === p.main ? ' <span class="mut">· principal</span>' : ''}</td><td class="num">${fPct(b.ann_gross)}</td><td class="num neg">−${nf(b.ann_cost * 100, 1)}%</td><td class="num">${b.ann_fund > 0 ? '−' : '+'}${nf(Math.abs(b.ann_fund * 100), 1)}%</td><td class="num ${cR(b.ann_net)}"><b>${fPct(b.ann_net)}</b></td><td class="num">${fSh(b.sharpe)} <span class="mut">[${fSh(b.sharpe_lo)}; ${fSh(b.sharpe_hi)}]</span></td><td class="num">${nf(b.turnover_yr)}×</td><td class="num">${fBE(b.be_cost)}</td><td class="num ${cR(c.ann_net)}">${fPct(c.ann_net)}</td></tr>`; };
    const note = p.note || 'Long nas moedas de melhor score, short nas de pior, no top 50 por liquidez, sem alavancagem.';
    return `<div class="bqa" style="font-weight:650">${esc(lead)}</div>${rest.length ? `<div class="bs mut" style="margin-top:4px">${esc(rest.join(' '))}</div>` : ''}
      ${curves.length ? `<div class="lbl" style="margin:14px 0 6px">Capital com 15% de volatilidade anual, depois de custos (base 0,17%)</div>${curveSvg(curves)}` : ''}
      ${g.length ? `<div class="lbl" style="margin:14px 0 6px">Gates da configuração principal (fixados antes de correr)</div>
      <div class="btw" style="margin-top:0"><table class="bt" style="white-space:normal"><tbody>${g.map(x => `<tr><td>${x.pass ? '✅' : '❌'} ${esc(x.text)}</td><td class="num ${x.pass ? 'pos' : 'neg'}" style="white-space:nowrap">${esc(x.value)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${a.decision ? `<div class="btd" style="margin-top:8px"><span class="lbl">Decisão</span> ${esc(a.decision)}</div>` : ''}
      <details class="bsub"><summary>Todas as configurações (${nf(Object.keys(C).length)})</summary>
      <div class="btw"><table class="bt"><thead><tr><th>Configuração</th><th>Bruto/ano</th><th>Custos</th><th>Funding</th><th>Líquido/ano</th><th>Sharpe [IC 95%]</th><th>Rotação</th><th>Equilíbrio</th><th>Com 0,30%</th></tr></thead><tbody>
        ${[p.main, p.best, ...Object.keys(CFG), ...Object.keys(C)].filter((id, i, arr) => id && C[id] && arr.indexOf(id) === i).map(row).join('')}</tbody></table></div>
      <div class="bs mut" style="margin-top:8px">${esc(note)} <b>Rotação</b>: quantas vezes por ano se transaciona o valor da carteira. <b>Equilíbrio</b>: custo ida e volta a que daria zero; hoje pagamos 0,17% com ordens a mercado e ~0,08% com ordens limite.</div></details>
      ${p.regime ? regimeTable(p.regime) : ''}
      <div class="bs mut" style="margin-top:6px">Pré-registo: ${esc(p.prereg || '—')} · relatório: ${esc(p.report || '—')}</div>`;
  }

  // Regime: em cada estado, quanto rendeu o BTC e as altcoins na semana seguinte, e quantas vezes o estado aconteceu.
  const RLABEL = { btc_ma200: 'BTC vs média 200 d', alts_btc: 'Altcoins vs BTC', dxy: 'Dólar', liq: 'Liquidez Fed', juro2a: 'Juro 2 anos', fng: 'Fear & Greed', vix: 'VIX' };
  function regimeTable(R) {
    const fw = v => v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '−') + nf(Math.abs(v), 2) + '%';
    const sig = t => t != null && Math.abs(t) >= 2;
    return `<details class="bsub"><summary>O mercado em cada regime (BTC e altcoins na semana seguinte)</summary>
      <div class="btw"><table class="bt"><thead><tr><th>Variável</th><th>Estado</th><th>Episódios</th><th>BTC/sem.</th><th>Alts/sem.</th><th>Sharpe tendência</th></tr></thead><tbody>
      ${R.map(r => `<tr><td>${esc(RLABEL[r.id] || r.id)}</td><td>${esc(r.state)}</td><td class="num">${nf(r.ep)}</td><td class="num ${sig(r.btc_t) ? cR(r.btc_w) : 'mut'}">${fw(r.btc_w)}</td><td class="num ${sig(r.alt_t) ? cR(r.alt_w) : 'mut'}">${fw(r.alt_w)}</td><td class="num">${fSh(r.main_sh)}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="bs mut" style="margin-top:8px">Episódios = vezes independentes (≥ 14 dias seguidos) que o regime aconteceu desde 2020. A cor só aparece quando a diferença para as outras semanas é maior do que o ruído (|t| ≥ 2). Com poucos episódios, nenhuma diferença é prova.</div></details>`;
  }

  function scanCard(a) {
    const sc = a.metrics.scan, F = sc.features || [];
    const bar = v => { const w = Math.min(100, Math.abs(v || 0) / 6 * 100); return `<span style="display:inline-block;width:52px;height:6px;border-radius:3px;background:var(--card2);vertical-align:middle;margin-left:6px;position:relative;overflow:hidden"><i style="position:absolute;left:0;top:0;bottom:0;width:${w.toFixed(0)}%;background:${(v || 0) < 0 ? 'var(--red)' : 'var(--green)'}"></i></span>`; };
    return `<section class="card"><h2>Onde há informação <span class="mut" style="text-transform:none;letter-spacing:0">scan de ${nf(sc.tested)} variáveis · ${esc(sc.period || '')}</span></h2>
      <div class="bs mut" style="margin:-4px 0 4px">IC = correlação de ranks ×100 entre a variável e o retorno das 24 h seguintes, entre moedas. Negativo: valor alto prevê desempenho pior. Em ações, 2 a 5 estável já é útil; abaixo de 1 é ruído. Informação não é lucro: falta pagar os custos.</div>
      <div class="btw"><table class="bt"><thead><tr><th>Variável</th><th>20 moedas</th><th>Top 50</th><th>Trimestres</th><th>Recente</th><th>Leitura</th></tr></thead><tbody>
        ${F.map(f => { const [r, c] = featureRead(f); return `<tr><td${f.note ? ` title="${esc(f.note)}"` : ''}>${esc(f.label)}${f.note ? ' <span class="mut">ⓘ</span>' : ''}</td><td class="num mut">${fIC(f.core)}</td><td class="num">${fIC(f.dyn)}${bar(f.dyn)}</td><td class="num">${f.stable == null ? '—' : nf(f.stable * 100) + '%'}</td><td class="num">${fIC(f.recent)}</td><td class="${c}">${esc(r)}</td></tr>`; }).join('')}
      </tbody></table></div>
      <div class="bs mut" style="margin-top:8px">Trimestres: % de trimestres com o mesmo sinal da média. Recente: média dos 2 últimos trimestres. Uma variável que perde força é o sinal de que o mercado já a está a arbitrar.${sc.report ? ' Relatório: ' + esc(sc.report) + '.' : ''}</div></section>`;
  }

  // Asset Universe Engine: catálogo e distribuição de liquidez/custo (Bybit, 6/6 h). Os limites ainda não estão fixados.
  function universeCard(u) {
    const st = u.states || {}, B = u.bands || [], nl = u.new_listings || [];
    const fBps = x => x == null ? '—' : nf(x, 1) + ' pb';
    const fK = x => x == null ? '—' : x >= 1e6 ? nf(x / 1e6, 1) + ' M$' : nf(x / 1e3) + ' k$';
    return `<section class="card"><h2>Universo de ativos <span class="mut" style="text-transform:none;letter-spacing:0">Bybit · fotografia ${esc(hhmm(u.snapshot_at))}</span></h2>
      <div class="bs" style="margin-bottom:10px">${nf(st.ativo || 0)} contratos cripto a negociar${st.observacao ? `, ${nf(st.observacao)} em observação (novos, menos de 60 dias)` : ''}${st.retirado ? `, ${nf(st.retirado)} retirados` : ''}. ${nf(u.non_crypto || 0)} não-cripto (ações, metais) ficam de fora.</div>
      <table class="tbl"><thead><tr><th>Posição por volume</th><th class="num">contratos</th><th class="num">volume 24 h</th><th class="num">spread</th><th class="num">profund. ±0,5%</th></tr></thead><tbody>
      ${B.map(b => `<tr><td>${esc(b.label)}</td><td class="num">${nf(b.n)}</td><td class="num">${fK(b.med_turnover)}<span class="mut"> (mín. ${fK(b.min_turnover)})</span></td><td class="num">${fBps(b.med_spread_bps)}</td><td class="num">${fK(b.med_depth05)}</td></tr>`).join('')}
      </tbody></table>
      <div class="bs mut" style="margin-top:8px">Medianas de cada faixa. O spread paga-se à entrada e à saída, por cima dos 0,17% de comissões: fora do top 50 o custo sobe depressa. Profundidade = dólares no livro até 0,5% do preço, no lado mais fino (só os 60 mais negociados).</div>
      <div class="bs mut" style="margin-top:6px">Os limites de entrada no universo ainda não estão fixados: saem desta distribuição ao fim de duas semanas de recolha (${nf(u.snapshots || 0)} ${u.snapshots === 1 ? 'fotografia' : 'fotografias'} até agora). No histórico, a investigação usa o top 50 da Binance revisto à semana; a lista de 20 fica como referência.</div>
      ${nl.length ? `<div class="bs" style="margin-top:10px"><span class="lbl">Novos nos últimos 30 dias</span></div><div class="buni">${nl.slice(0, 24).map(x => `<span class="bchip man" title="${esc(x.state)}">${esc(String(x.symbol).replace(/USDT$/, ''))}<i>${esc(hhmm(x.launch_at).slice(0, 5))}</i></span>`).join('')}</div>` : ''}
    </section>`;
  }
  function hypItem(h) {
    const [lbl, c] = ST[h.status] || [h.status, 'mut'];
    return `<div class="bhyp ${ACTIVE(h) ? '' : 'off'}"><div class="bhh"><b>${esc(h.name)}</b><span class="bst ${c}">${esc(lbl)}</span></div>
      <div class="bs mut">${esc(FAM[h.family] || h.family)}${ACTIVE(h) ? ` · passo ${nf(h.gate || 0)} de 4` : ''}</div>
      <div class="bht">${esc(h.thesis)}</div>
      ${h.result ? `<div class="btr">${esc(h.result)}</div>` : ''}
      ${h.discovery || h.holdout ? `<div class="bs mut">${h.discovery ? 'Descoberta: ' + esc(h.discovery) : ''}${h.discovery && h.holdout ? ' · ' : ''}${h.holdout ? 'Fora da amostra: ' + esc(h.holdout) : ''}</div>` : ''}
      ${h.next_step ? `<div class="btd"><span class="lbl">Próximo passo</span> ${esc(h.next_step)}</div>` : ''}</div>`;
  }

  function simpleCard(d, now, qs) {
    return `<section class="card bsimple"><h2>Em resumo</h2>${(qs || answers(d, now)).map(x => `<div class="bq"><i class="bdot ${x.c}"></i><div><div class="bqq">${esc(x.q)}</div><div class="bqa">${esc(x.a)}</div></div></div>`).join('')}</section>`;
  }

  // Nível 2 — o funil da última análise, só nas moedas da lista principal: quantas passam cada filtro.
  const STAGES = [
    { t: 'Há um padrão claro (subir ou descer)', g: ['direcao'] },
    { t: 'O padrão é forte o suficiente', g: ['score'] },
    { t: 'O plano de trade compensa os custos', g: ['plano', 'custos', 'rr'] },
    { t: 'O bot confia no sinal', g: ['confianca'] },
    { t: 'Stop até 4% e volume suficiente', g: ['stop', 'liquidez'] },
  ];
  function funnel(run) {
    const R = run && run.rejects && run.rejects.core_first;
    if (!R) return null;
    const total = (run.core_scanned || 0) - (run.core_fetch_errors || 0);
    let left = total;
    const rows = STAGES.map(st => { const out = st.g.reduce((a, g) => a + (R[g] || 0), 0); left -= out; return { t: st.t, out, left }; });
    return { total, rows, signals: left };
  }
  function funnelCard(run) {
    const f = funnel(run);
    if (!f || !f.total) return '';
    const w = n => (f.total ? Math.max(0, n) / f.total * 100 : 0).toFixed(1);
    return `<section class="card"><h2>Onde as moedas param <span class="mut" style="text-transform:none;letter-spacing:0">última análise · ${esc(hhmm(run.ran_at))}</span></h2>
      <div class="bs mut" style="margin:-4px 0 12px">Cada moeda da lista principal passa por estes filtros, por ordem. Só vira sinal se passar todos.</div>
      <div class="bfun"><div class="bfr"><span>Moedas analisadas</span><b class="num">${nf(f.total)}</b></div><div class="bfb"><i style="width:100%"></i></div>
      ${f.rows.map(r => `<div class="bfr"><span>${esc(r.t)}</span><b class="num">${nf(r.left)}</b></div><div class="bfb"><i style="width:${w(r.left)}%"></i></div>${r.out ? `<div class="bfo mut">${nf(r.out)} ${r.out === 1 ? 'para' : 'param'} aqui</div>` : ''}`).join('')}
      <div class="bfr bfend"><span>Sinais</span><b class="num ${f.signals > 0 ? 'pos' : ''}">${nf(f.signals)}</b></div></div></section>`;
  }

  // Nível 2 — a próxima decisão marcada e as regras já combinadas.
  function nextCard(a, now) {
    if (!a) return '';
    return `<section class="card bnext"><h2>Próxima decisão <span class="amber" style="text-transform:none;letter-spacing:0">${esc(hhmm(a.due_at))} · ${esc(rel(a.due_at, now))}</span></h2>
      <div class="btt">${esc(a.title)}</div>${a.question ? `<div class="btq mut">${esc(a.question)}</div>` : ''}${a.decision ? `<div class="btd" style="margin-top:6px">${esc(a.decision)}</div>` : ''}</section>`;
  }

  // Porque não há sinais: filtros que chumbam os pares (24 h) e os pares mais perto de passar (última corrida).
  const GATE_PT = { direcao: 'Sem direção', score: 'Score baixo', plano: 'Sem plano', custos: 'Custos > alvo', rr: 'R:R baixo', confianca: 'Confiança baixa', stop: 'Stop > máximo', liquidez: 'Liquidez baixa' };
  function rejectsHtml(l, run) {
    const R = l.rejects, nRuns = l.rejects_runs || 0;
    if (!R || !nRuns) return '';
    const keys = Object.keys(GATE_PT).filter(k => R.any[k]);
    if (!keys.length) return '';
    keys.sort((a, b) => (R.only[b] || 0) - (R.only[a] || 0) || (R.any[b] || 0) - (R.any[a] || 0));
    const near = (run && run.near) || [];
    return `<div class="lbl" style="margin:16px 0 4px">Porque não há sinais · ${nf(nRuns)} corrida${nRuns === 1 ? '' : 's'}</div>
      <div class="bs mut">“Único motivo”: pares que passavam se só esse filtro fosse aliviado. É aí que um ajuste teria efeito.</div>
      <div class="btw"><table class="bt"><thead><tr><th>Filtro</th><th>Único motivo</th><th>Chumba</th><th>1.º motivo</th><th>1.º na core</th></tr></thead><tbody>
      ${keys.map(k => `<tr><td>${esc(GATE_PT[k])}</td><td class="num">${nf(R.only[k] || 0)}</td><td class="num">${nf(R.any[k] || 0)}</td><td class="num">${nf(R.first[k] || 0)}</td><td class="num">${nf(R.core_first[k] || 0)}</td></tr>`).join('')}
      </tbody></table></div>
      ${near.length ? `<div class="lbl" style="margin:14px 0 4px">Mais perto de passar · última corrida</div><div class="btw"><table class="bt"><thead><tr><th>Par</th><th>Score</th><th>Conf.</th><th>Stop</th><th>R:R</th><th>Falha em</th></tr></thead><tbody>
      ${near.map(x => `<tr><td>${esc(x.s)}${x.core ? '' : ' <span class="mut">·fora</span>'}</td><td class="num">${nf(x.score, 1)}</td><td class="num">${nf(x.conf, 1)}</td><td class="num">${x.stop == null ? '—' : nf(x.stop, 1) + '%'}</td><td class="num">${x.rr == null ? '—' : nf(x.rr, 2)}</td><td>${x.why.length ? esc(x.why.map(g => GATE_PT[g] || g).join(', ')) : '<span class="pos">passa</span>'}</td></tr>`).join('')}
      </tbody></table></div>` : ''}`;
  }

  function item(a, now, pending) {
    const k = { analise: 'Análise', decisao: 'Decisão', checkpoint: 'Revisão' }[a.kind] || a.kind;
    return `<div class="bti ${pending ? 'pend' : ''} k-${esc(a.kind)}"><div class="btm"><b>${esc(k)}</b> · ${esc(hhmm(pending ? a.due_at : a.at))}${pending ? ` · <span class="amber">${esc(rel(a.due_at, now))}</span>` : ''}</div>
      <div class="btt">${esc(a.title)}</div>
      ${a.question ? `<div class="btq mut">${esc(a.question)}</div>` : ''}
      ${a.result ? `<div class="btr">${esc(a.result)}</div>` : ''}
      ${a.decision ? `<div class="btd"><span class="lbl">${pending ? 'Regras' : 'Decisão'}</span> ${esc(a.decision)}</div>` : ''}</div>`;
  }

  // ── Gestor de risco e disciplina (am-risk) ───────────────────────────────
  // d.risk = { checks: [últimas verificações, mais recente primeiro], rules, trades: [am_trades dos últimos 30 dias] }.
  const RISK_DEFAULT = { capital: 1000, risk_usd: 20, max_daily_loss_r: 3, max_weekly_loss_r: 6, max_trades_day: 6, max_open: 2, max_lev: 25, cooldown_losses: 2, cooldown_min: 60, min_stop_pct: 0.15 };
  const riskRules = r => ({ ...RISK_DEFAULT, ...((r && r.rules) || {}) });
  const fRs = (v, d = 1) => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + nf(Math.abs(v), d) + ' R';
  const fUsd = v => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + nf(Math.abs(v), 0) + ' USDT';
  // Resumo dos trades reais (R = PnL ÷ risco por trade da regra; os fechos parciais do mesmo ativo/lado no mesmo minuto juntam-se).
  function riskHistory(trades, rules) {
    const R = rules.risk_usd, m = new Map();
    for (const t of trades || []) {
      const k = `${t.symbol}|${t.side}|${String(t.closed_at).slice(0, 16)}`;
      const g = m.get(k) || { symbol: t.symbol, side: t.side, pnl: 0, t: t.closed_at, tag: t.tag };
      g.pnl += +t.pnl || 0; m.set(k, g);
    }
    const L = [...m.values()].map(g => ({ ...g, r: g.pnl / R }));
    const worst = L.reduce((a, g) => (!a || g.r < a.r ? g : a), null);
    return { n: L.length, pnl: L.reduce((a, g) => a + g.pnl, 0), r: L.reduce((a, g) => a + g.r, 0), win: L.length ? L.filter(g => g.pnl > 0).length / L.length : null,
      over: L.filter(g => g.r < -1.5).length, worst, list: L };
  }
  function riskCard(r, now = Date.now()) {
    const rules = riskRules(r), C = (r && r.checks) || [];
    const last = C.find(c => c.status !== 'erro'), err = C[0] && C[0].status === 'erro' ? C[0] : null;
    const age = last ? (now - Date.parse(last.at)) / 60000 : Infinity;
    const hist = riskHistory(r && r.trades, rules);
    let dot = 'mut', head;
    if (!last) head = err ? `Ainda sem leitura da Bybit: ${err.error}` : 'Ainda sem verificações. A primeira corre nos próximos 5 minutos.';
    else if (age > 15) { dot = 'amber'; head = `A última verificação foi ${rel(last.at, now)}: pode estar parada. Não confies no estado abaixo.`; }
    else if (last.status === 'bloqueio') { dot = 'neg'; head = 'Parar: ' + (last.violations.find(v => v.level === 'bloqueio') || {}).text; }
    else if (last.status === 'aviso') { dot = 'amber'; head = last.violations[0].text; }
    else { dot = 'pos'; head = `Dentro das regras. Hoje ainda podes perder ${nf(last.day.left_r, 1)} R (${nf(last.day.left_r * rules.risk_usd, 0)} USDT) e fazer ${nf(last.day.left_trades)} ${last.day.left_trades === 1 ? 'trade' : 'trades'}.`; }
    const O = (last && last.open) || [];
    const openRisk = O.reduce((a, p) => a + (p.risk_r || 0), 0), noStop = O.filter(p => p.risk == null).length;
    const pos = O.length ? `<div class="btw"><table class="bt"><thead><tr><th>Posição</th><th>Lado</th><th>Risco até ao stop</th><th>Alavanc.</th><th>Resultado</th></tr></thead><tbody>
      ${O.map(p => `<tr><td>${esc(String(p.symbol).replace(/USDT$/, ''))}</td><td class="${p.side === 'long' ? 'pos' : 'neg'}">${esc(p.side)}</td><td class="num ${p.risk == null ? 'neg' : p.risk_r > 1.1 ? 'amber' : ''}">${p.risk == null ? '<b>SEM STOP</b>' : `${fRs(-p.risk_r, 2).replace('−', '')} · ${nf(p.risk, 0)} USDT`}</td><td class="num">${nf(p.lev, 1)}×</td><td class="num ${cR(p.upnl)}">${fUsd(p.upnl)}</td></tr>`).join('')}
      </tbody></table></div>` : '';
    const V = (last && last.violations) || [];
    const worst = hist.worst && hist.worst.r < 0 ? `${esc(String(hist.worst.symbol).replace(/USDT$/, ''))} ${fRs(hist.worst.r)}` : '—';
    return `<section class="card brisk"><h2>Gestor de risco <span class="mut" style="text-transform:none;letter-spacing:0">Bybit · só lê, não abre nem fecha ordens</span></h2>
      <div class="bq"><i class="bdot ${dot}"></i><div><div class="bqa" style="font-weight:650">${esc(head)}</div>${last ? `<div class="bs mut">Verificado ${esc(rel(last.at, now))} · a cada 5 min · alerta no telemóvel quando aparece uma violação nova.</div>` : ''}</div></div>
      ${last ? `<div class="bkg" style="margin-top:12px">
        ${kpi('Hoje', fRs(last.day.r), `${fUsd(last.day.pnl)} · limite −${nf(rules.max_daily_loss_r)} R`, cR(last.day.r))}
        ${kpi('Trades hoje', `${nf(last.day.trades)} / ${nf(rules.max_trades_day)}`, last.streak ? `${nf(last.streak)} ${last.streak === 1 ? 'perda seguida' : 'perdas seguidas'}` : 'sem perdas seguidas', last.day.trades >= rules.max_trades_day ? 'neg' : '')}
        ${kpi('Semana', fRs(last.week.r), `${nf(last.week.trades)} trades · limite −${nf(rules.max_weekly_loss_r)} R`, cR(last.week.r))}
        ${kpi('Em aberto', `${nf(O.length)} / ${nf(rules.max_open)}`, O.length ? (noStop ? `${nf(noStop)} sem stop` : `risco ${fRs(-openRisk, 2).replace('−', '')}`) : 'sem posições', noStop ? 'neg' : '')}
      </div>` : ''}
      ${V.length > 1 ? `<ul class="bhl" style="margin:12px 0 0">${V.slice(1).map(v => `<li class="${v.level === 'bloqueio' ? 'neg' : 'amber'}">${esc(v.text)}</li>`).join('')}</ul>` : ''}
      ${pos}
      <div class="lbl" style="margin:14px 0 6px">Os teus trades reais · últimos 30 dias</div>
      ${hist.n ? `<div class="bkg">
        ${kpi('Trades', nf(hist.n), hist.win == null ? '' : `${fP(hist.win)} a ganhar`)}
        ${kpi('Resultado', fRs(hist.r), fUsd(hist.pnl), cR(hist.r))}
        ${kpi('Pior trade', worst, 'a regra limita a −1 R', hist.worst && hist.worst.r < -1.5 ? 'neg' : '')}
        ${kpi('Perdas acima de 1,5 R', nf(hist.over), hist.over ? 'stop ausente, longe demais ou movido' : 'nenhuma: stops respeitados', hist.over ? 'neg' : 'pos')}
      </div>` : '<div class="bs mut">Sem trades fechados nos últimos 30 dias.</div>'}
      <details class="bsub"><summary>As regras</summary>
        <div class="btw"><table class="bt" style="white-space:normal"><tbody>
          <tr><td>Risco por trade (1 R)</td><td class="num">${nf(rules.risk_usd)} USDT · ${nf(rules.risk_usd / rules.capital * 100, 1)}% de ${nf(rules.capital)}</td></tr>
          <tr><td>Stop obrigatório, no ponto de invalidação</td><td class="num">sempre</td></tr>
          <tr><td>Perda máxima por dia · por semana</td><td class="num">${nf(rules.max_daily_loss_r)} R · ${nf(rules.max_weekly_loss_r)} R</td></tr>
          <tr><td>Trades por dia</td><td class="num">até ${nf(rules.max_trades_day)}</td></tr>
          <tr><td>Pausa depois de perdas seguidas</td><td class="num">${nf(rules.cooldown_losses)} perdas → ${nf(rules.cooldown_min)} min</td></tr>
          <tr><td>Posições abertas · exposição</td><td class="num">até ${nf(rules.max_open)} · ${nf(rules.max_lev)}× o capital</td></tr>
        </tbody></table></div>
        <div class="bs mut" style="margin-top:6px">R = resultado do trade ÷ ${nf(rules.risk_usd)} USDT. A Bybit não guarda o stop de um trade já fechado, por isso o R dos trades fechados usa o risco da regra. As regras mudam-se a pedido, com registo.</div></details>
    </section>`;
  }
  // Calculadora de tamanho de posição: o tamanho sai do stop, não da alavancagem.
  // Custos conservadores (entrada e stop a mercado): comissão 0,055% em cada lado + 0,02% de derrapagem no stop.
  const FEE_T = 0.00055, SLIP = 0.0002;
  function sizeTrade(rules, x) {
    rules = { ...RISK_DEFAULT, ...(rules || {}) };
    const side = x.side === 'short' ? -1 : 1, e = +x.entry, s = +x.stop, t = x.target ? +x.target : null;
    if (!(e > 0) || !(s > 0)) return { ok: false, err: 'Indica a entrada e o stop.' };
    if (side * (e - s) <= 0) return { ok: false, err: side > 0 ? 'Num long o stop fica abaixo da entrada.' : 'Num short o stop fica acima da entrada.' };
    if (t != null && side * (t - e) <= 0) return { ok: false, err: 'O alvo tem de ficar do lado do lucro.' };
    const dist = Math.abs(e - s), perUnit = dist + e * FEE_T + s * (FEE_T + SLIP);
    let qty = rules.risk_usd / perUnit, notional = qty * e, lev = notional / rules.capital, capped = false;
    if (lev > rules.max_lev) { capped = true; notional = rules.max_lev * rules.capital; qty = notional / e; lev = rules.max_lev; }
    const loss = qty * perUnit, fees = qty * (e * FEE_T + s * (FEE_T + SLIP));
    const gain = t != null ? qty * (Math.abs(t - e) - e * FEE_T - t * FEE_T) : null;
    const distPct = dist / e * 100, warn = [];
    if (distPct < rules.min_stop_pct) warn.push(`Stop a ${nf(distPct, 2)}% da entrada: dentro do ruído normal (uma vela de 1 min do BTC já mexe ~0,05%). No estudo de hoje, stops colados ao nível foram apanhados em 80–90% dos trades.`);
    if (capped) warn.push(`Para arriscar ${nf(rules.risk_usd)} USDT com este stop era preciso mais de ${nf(rules.max_lev)}× o capital: o tamanho foi cortado ao máximo e o risco fica em ${nf(loss, 1)} USDT.`);
    if (fees / loss > 0.4) warn.push(`Os custos são ${fP(fees / loss)} da perda no stop: com um stop tão curto pagas sobretudo comissões.`);
    if (gain != null && gain / loss < 1.5) warn.push(`Ganho no alvo de só ${nf(gain / loss, 1)}× a perda: precisas de acertar mais de ${fP(1 / (1 + gain / loss))} das vezes só para empatar.`);
    return { ok: true, qty, notional, lev, loss, fees, gain, rr: gain != null ? gain / loss : null, distPct, capped, warn };
  }
  function calcResult(rules, x, status) {
    const z = sizeTrade(rules, x);
    if (!z.ok) return `<div class="bs mut">${esc(z.err)}</div>`;
    const q = z.qty >= 100 ? nf(z.qty, 0) : z.qty >= 1 ? nf(z.qty, 2) : nf(z.qty, 4);
    return `${status === 'bloqueio' ? '<div class="bs neg" style="margin-bottom:8px"><b>Hoje está bloqueado pelas regras: este trade não é para abrir.</b></div>' : ''}
      <div class="bkg">${kpi('Quantidade', q, `${nf(z.notional, 0)} USDT de posição`)}${kpi('Alavancagem', nf(z.lev, 1) + '×', `sobre ${nf(riskRules({ rules }).capital)} USDT`, z.capped ? 'amber' : '')}
      ${kpi('Perda no stop', '−' + nf(z.loss, 1) + ' USDT', `stop a ${nf(z.distPct, 2)}% · ${nf(z.fees, 1)} de custos`)}${z.gain != null ? kpi('Ganho no alvo', '+' + nf(z.gain, 1) + ' USDT', `${nf(z.rr, 1)}× a perda`, z.rr >= 2 ? 'pos' : '') : ''}</div>
      ${z.warn.length ? `<ul class="bhl" style="margin:10px 0 0">${z.warn.map(w => `<li class="amber">${esc(w)}</li>`).join('')}</ul>` : ''}`;
  }
  function calcControls(x) {
    const inp = (id, lbl, v) => `<label class="bcin"><span>${lbl}</span><input id="${id}" type="text" inputmode="decimal" autocomplete="off" value="${esc(v || '')}" placeholder="—"></label>`;
    return `<div class="bseg" style="margin-bottom:10px"><button data-cside="long" class="${x.side !== 'short' ? 'on' : ''}">Long</button><button data-cside="short" class="${x.side === 'short' ? 'on' : ''}">Short</button></div>
      <div class="bcgrid">${inp('calcE', 'Entrada', x.entry)}${inp('calcS', 'Stop (invalidação)', x.stop)}${inp('calcT', 'Alvo (opcional)', x.target)}</div>
      <div id="calcOut" style="margin-top:12px"></div>
      <div class="bs mut" style="margin-top:8px">O tamanho sai do stop: perder no stop custa sempre 1 R, já com comissões. A alavancagem é só o que a Bybit precisa para abrir esse tamanho.</div>`;
  }
  // Estratégia em curso (zonas e liquidez, v6): o processo à vista — regras, cada iteração, o que se aprendeu e o veredicto.
  function zonesCard(an) {
    const a = (an || []).filter(x => x.metrics && x.metrics.version === 'zonas-v6').sort((x, y) => String(y.at).localeCompare(String(x.at)))[0];
    if (!a) return '';
    const m = a.metrics, I = m.iterations || [], last = I[I.length - 1];
    const fr3 = v => v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '−') + nf(Math.abs(v), 2);
    const ci = c => c && c.length === 2 ? `[${fr3(c[0])}; ${fr3(c[1])}]` : '—';
    const pass = it => it.best_ci && it.best_ci[0] > 0;
    const st = I.some(pass) ? ['Candidata', 'acc'] : m.status === 'em iteração' ? ['Em iteração · sem edge', 'amber'] : ['Rejeitada', 'neg'];
    const rows = I.map(it => `<tr><td><b>${esc(it.v)}</b></td><td style="white-space:normal;min-width:180px">${esc(it.change)}</td>
      <td class="num ${cR(it.best_net)}"><b>${fr3(it.best_net)}</b><div class="mut">${ci(it.best_ci)}</div></td><td class="num">${esc(it.best_q || '—')}</td>
      <td class="num ${cR(it.main_net)}">${fr3(it.main_net)}</td>
      <td class="num ${it.vs_rnd ? cR(it.vs_rnd[0]) : ''}">${it.vs_rnd ? `${fr3(it.vs_rnd[0])}<div class="mut">± ${nf(it.vs_rnd[1], 2)}</div>` : '—'}</td></tr>`).join('');
    return `<section class="card"><h2>${m.status === 'em iteração' ? 'Estratégia em curso' : 'Última estratégia'} · ${esc(m.title || 'zonas')} <span class="mut" style="text-transform:none;letter-spacing:0">${esc(m.period || '')}</span></h2>
      <div class="bxm" style="margin-bottom:8px"><span class="bst ${st[1]}">${esc(st[0])}</span><span class="mut">${nf(I.length)} ${I.length === 1 ? 'teste' : 'testes'} · último ${esc(last ? last.v : '—')}</span></div>
      ${m.verdict ? `<div class="bqa" style="font-weight:650">${esc(m.verdict)}</div>` : ''}
      <div class="lbl" style="margin:14px 0 6px">Testes: simular, analisar trade a trade, corrigir</div>
      <div class="btw" style="margin-top:0"><table class="bt"><thead><tr><th>Versão</th><th>O que mudou</th><th>Melhor (R) [IC 99%]</th><th>Trim. +</th><th>Principal</th><th>Face ao acaso</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${I.map(it => `<div class="bs" style="margin-top:8px"><b>${esc(it.v)}</b> · ${esc(it.lesson)}</div>`).join('')}
      ${m.next ? `<div class="btd" style="margin-top:10px"><span class="lbl">A seguir</span> ${esc(m.next)}</div>` : ''}
      <details class="bsub"><summary>Regras da estratégia e critério para passar</summary>
        <ol class="bs" style="margin:8px 0 0 18px;padding:0">${(m.flow || []).map(x => `<li>${esc(x)}</li>`).join('')}</ol>
        <div class="lbl" style="margin:12px 0 4px">Passa para o período trancado (jun–nov 2026) se</div>
        <ul class="bs" style="margin:0 0 0 18px;padding:0">${(m.gates || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
        <div class="bs mut" style="margin-top:8px"><b>R</b>: ganho ou perda por trade em múltiplos do risco, depois de custos (comissões, derrapagem e funding). <b>Melhor</b>: a melhor de todas as variantes testadas nessa iteração (escolhida depois de ver, por isso otimista). <b>Principal</b>: a variante fixada antes de correr. <b>Face ao acaso</b>: o mesmo trade (lado, stop e alvo) numa hora ao acaso da mesma moeda; tira o efeito de o mercado estar a subir ou a cair. Acima de 0 = as zonas escolhem melhor momento do que o acaso. Cada iteração conta como mais um teste: o critério fica mais exigente.</div>
        <div class="bs mut" style="margin-top:6px">Pré-registo e diário: ${esc(m.prereg || '—')}</div></details></section>`;
  }
  // Estudos intradiários (cs_analyses com metrics.version): uma linha cada na lista de estratégias testadas.
  const STUDY = {
    'ml-v1': ['Modelo que descobre sozinho (20 moedas)', m => `previsão ${nf(m.ic && m.ic['1h'], 2)} de correlação; não paga custos`],
    'niveis-btc-v2': ['Níveis no BTC, stop colado ao nível', m => `${fR(m.base_r_range && m.base_r_range[1])} a ${fR(m.base_r_range && m.base_r_range[0])} por trade`],
    'confirmacao-btc-v3': ['Níveis no BTC, entrada com confirmação', m => `bruto ${fR(m.gross_r)} por trade, antes de custos`],
  };
  function studyRows(an) {
    return an.filter(a => a.metrics && STUDY[a.metrics.version]).sort((a, b) => String(b.at).localeCompare(String(a.at))).map(a => {
      const [name, f] = STUDY[a.metrics.version];
      return `<details class="bxs"><summary><span class="bxn"><b>${esc(name)}</b><span class="bxm"><span class="bst neg">Rejeitada</span><span class="mut">${esc(f(a.metrics))}</span></span></span></summary>
        <div class="bxb"><div class="bqa" style="font-weight:650">${esc(a.result || '')}</div>${a.decision ? `<div class="btd" style="margin-top:8px"><span class="lbl">Decisão</span> ${esc(a.decision)}</div>` : ''}</div></details>`;
    });
  }

  return { render, foot, zonesCard, riskCard, riskHistory, sizeTrade, calcResult, calcControls, studyRows, labCard, paperCard, strategiesCard, rangeRow, marketChips, regimeTable, simulate, simStages, simResult, simControls, simDefaults, passes, headline, answers, researchAnswers, researchCard, universeCard, pipelineCard, portfolioCard, scanCard, featureRead, funnel, nextRun, rel, se, MIN_READ, TARGET };
});
