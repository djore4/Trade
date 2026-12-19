/*
 * bot.js — tab "Análise": apresentação PURA (sem DOM nem rede) do painel do CryptoScan devolvido pela função cs-dash.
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

  function render(d, now = Date.now()) {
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
    // Nível 1: três perguntas · nível 2: o funil (porquê) e a próxima decisão · nível 3: detalhe, fechado por defeito.
    h += simpleCard(d, now) + funnelCard(runs[0]) + nextCard(pend[0], now);
    h += det('Resultados da amostra', 'sinais, R médio e margem de erro', sAmostra);
    h += det('Saúde técnica', 'corridas, falhas da Bybit e motivos de rejeição', sAgora + sRuns);
    h += det('Registo de análises e decisões', `${done.length} ${done.length === 1 ? 'registo' : 'registos'}`, sLog);
    h += det('Lista, histórico e configuração', 'ativos, versões do motor e limites de risco', sUni + sHist + sCfg);
    h += `<div class="foot" style="text-align:center">Atualizado ${esc(hhmm(d.now))} · informação preliminar, não é recomendação.</div>`;
    return h;
  }

  const det = (t, sub, body) => `<details class="bdet"><summary><b>${esc(t)}</b><span class="mut">${esc(sub)}</span></summary>${body}</details>`;

  // Nível 1 — as três perguntas, em frases simples. c: pos (verde), amber, neg (vermelho), mut (cinzento).
  function answers(d, now) {
    const s = d.state || {}, all = d.sample?.all || {}, core = d.sample?.core || {}, l = d.last24 || {}, run = (d.runs || [])[0];
    let a1;
    if (!s.enabled) a1 = { c: 'neg', a: 'Não. O bot está desligado.' };
    else if (!run) a1 = { c: 'amber', a: 'Ainda não há corridas registadas.' };
    else if (now - Date.parse(run.ran_at) > 40 * 60000) a1 = { c: 'neg', a: `Parece parado: a última análise foi ${rel(run.ran_at, now)}. Devia ser a cada 15 minutos.` };
    else if (l.error_rate != null && l.error_rate > 0.1) a1 = { c: 'amber', a: `Sim, mas com falhas: a Bybit recusou ${fP(l.error_rate)} dos pedidos. Parte das moedas fica por analisar.` };
    else a1 = { c: 'pos', a: `Sim. Analisou o mercado ${nf(l.runs)} ${l.runs === 1 ? 'vez' : 'vezes'} nas últimas 24 h, a última ${rel(run.ran_at, now)}${run.fetch_errors ? `, com ${nf(run.fetch_errors)} moedas por ler` : ', sem falhas'}.` };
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
  function simpleCard(d, now) {
    return `<section class="card bsimple"><h2>Em resumo</h2>${answers(d, now).map(x => `<div class="bq"><i class="bdot ${x.c}"></i><div><div class="bqq">${esc(x.q)}</div><div class="bqa">${esc(x.a)}</div></div></div>`).join('')}</section>`;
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

  return { render, headline, answers, funnel, nextRun, rel, se, MIN_READ, TARGET };
});
