// cs-vision — analista IA do Lab: lê um gráfico (imagem + velas em números), aponta o que importa, dá 3 cenários para as
// próximas 4 h e propõe um trade (ou nenhum). Cada análise fica registada em cs_ai_calls ANTES de se saber o resultado.
//
// POST { action }:
//   analyze { model, mode, image: { media_type, data }, images?: [{ tf, media_type, data }] (até 6: 1D, 4h, 1h, 15m, 5m), symbol?, tf?, t_dec?, blind?, scale?, ref_px?, thr?, series?, feats?, note?, user_plan? }
//           user_plan: num duelo, o plano do utilizador fica registado com a análise (antes de se saber o resultado)
//           analysis.forcado: o trade que a IA faria se fosse obrigada a entrar (= trade quando há trade); pontuado à parte
//           -> { id, analysis, usage, cost_usd, model_served, thr }   (thr = limiares usados: ref ± 0,6·ATR, h = 4)
//           mode 'hist' | 'live': velas e limiares obrigatórios; 'ext': só a imagem (não é pontuada automaticamente).
//           Os preços em series/feats já vêm na escala mostrada ao modelo (preço real × scale); thr e ref_px vêm em preço real.
//   resolve { id, outcome } -> { ok }   (só preenche se ainda estiver vazio: o resultado não se reescreve)
//   forced { id, forced }   -> { ok }   acrescenta outcome.forced a uma análise já pontuada (app antiga que não o pontuou):
//                                    só se disse sem_trade, tem analysis.forcado gravado e ainda não tem outcome.forced
//   list { limit? }         -> { calls } (mais recentes primeiro, sem as velas)
//   pick { id }             -> { ok, updated }  modo "só IA": marca a sugestão escolhida pelo utilizador (user_plan.chosen) numa
//                                    ronda ainda sem resultado e sem outra escolhida. Não mexe no plano da IA.
// mode 'scan' (desde 27/12/2026, modo "só IA" do Lab): ao vivo, uma moeda que o filtro da app marcou como candidata. A IA dá SEMPRE
//   um trade (long/short), a qualidade 0–100 (para ordenar as ~8 candidatas e mostrar as 5 melhores) e p_alvo1 = probabilidade
//   de o 1.º alvo ser atingido antes do stop nas 4 h seguintes. Sem cenários. user_plan = { round, rank_f, f, chosen }.
// Não fala com a Bybit nem abre ordens. A chave Anthropic é o secret ANTHROPIC_API_KEY (o mesmo do trade-advisor).
import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { guard } from '../_shared/auth.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-am-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown, n: number) => String(v ?? '').slice(0, n);

// modelos que o utilizador pode escolher em cada análise; preço em US$ por milhão de tokens (entrada, saída)
const MODELS: Record<string, { id: string; price: [number, number]; fallback: boolean }> = {
  opus: { id: 'claude-opus-5-6', price: [4, 20], fallback: true },
  sonnet: { id: 'claude-sonnet-5-6', price: [2, 10], fallback: true },
  haiku: { id: 'claude-haiku-5-5', price: [0.1, 0.5], fallback: false },
};
const PRICE_BY_SERVED: Record<string, [number, number]> = Object.fromEntries(Object.values(MODELS).map(m => [m.id, m.price]));
const TFS = new Set(['3', '5', '15', '60', '240', 'D']);
const TF_LABEL: Record<string, string> = { '3': '3m', '5': '5m', '15': '15m', '60': '1h', '240': '4h', 'D': '1D' };
const SYMBOL_RE = /^[A-Z0-9]{2,20}USDT$/;
const IMG_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
// Horizonte dos cenários e do trade. Passou de 12 h para 4 h em 26/12/2026 (o horizonte do utilizador). Frequências medidas por
// backtest/scen_calib.py com ±0,6 ATR(1h) a 4 h: 30 moedas, 44 mil momentos, 2021–mai/2026 (a 12 h eram 29/41/30 com ±1 ATR).
const H = 4, K_ATR = 0.6, VALID_MAX = 3;
const BASE = { alta: 28, lateral: 44, baixa: 28 };

const SYSTEM = `És o analista técnico de um sistema que está a ser calibrado com dinheiro a sério em mente. Recebes os gráficos de velas de um futuro perpétuo cripto em vários tempos gráficos (imagens de 1D, 4h, 1h, 15m e 5m; às vezes só uma imagem) e, quase sempre, as mesmas velas em números. Tens de:
1. ler a estrutura do mercado;
2. apontar o que importa (e dizer o que parece importante mas não é);
3. dar 3 cenários para as próximas ${H} horas, com probabilidades;
4. propor um trade concreto OU dizer que não há trade.

Como és avaliado (cada análise é registada antes de se saber o resultado):
- Os cenários são pontuados pelo índice de Brier contra as frequências históricas medidas com estes mesmos limiares em 30 moedas, 2021–2026: alta ${BASE.alta}%, lateral ${BASE.lateral}%, baixa ${BASE.baixa}%. Afasta-te delas só quando o gráfico o justificar; probabilidades extremas erradas custam muito, e repetir sempre as frequências não acrescenta nada.
- O trade é resolvido em velas de 5 minutos com custos reais e medido em R (resultado líquido a dividir pelo risco até ao stop). "sem_trade" vale 0 R e é a resposta certa quando não há uma entrada clara: uma entrada ao acaso perde, em média, os custos.

Regras do trade:
- Stop na invalidação estrutural: do outro lado do nível que, se for quebrado, anula a ideia, com folga para os pavios. Não há valores fixos, mas um stop a menos de ~0,3% do preço é comido pelos custos e pelo ruído (ida e volta custa ≈ 0,15% do nocional com taxa taker e slippage).
- Entrada "limite": abaixo do preço atual num long, acima num short; tem de executar dentro de validade_h (máximo ${VALID_MAX} h). Entrada "mercado": abertura da vela seguinte (entrada = null).
- Até 3 alvos em níveis estruturais; as frações somam 1. stop_para_entrada = true move o stop para a entrada depois do 1.º alvo.
- O trade fecha à força ${H} h depois da decisão: escolhe alvos que se possam atingir nesse tempo. Depois de um stop não se volta a entrar.
- Com "sem_trade": tipo "mercado", entrada, stop = null, alvos vazios, validade_h 0, confianca 0.
- "se_forcado": o trade que farias se fosses OBRIGADO a entrar agora (long ou short, nunca sem trade), com as mesmas regras. Serve para recolher dados quando dizes "sem_trade": é registado e pontuado à parte, e não conta na avaliação principal, por isso a tua decisão principal não deve mudar por causa dele. Se propuseste um trade, repete-o aqui.

Leitura:
- Os números são a verdade dos preços; a imagem serve para ler padrões, zonas, volume e o RSI. Não inventes níveis que os dados não mostram. Dá todos os preços na escala em que os recebes.
- Quando os dados vêm normalizados (moeda, data e escala escondidas), não tentes adivinhar a moeda nem a data: analisa só o que vês.
- O que pesa mais: o contexto do 1D (tendência, zonas grandes, onde está o preço no intervalo), a estrutura do 4h e do 1h (tendência, máximos e mínimos), zonas onde o preço reagiu, volume anormal, RSI e divergências, pavios e sinais de exaustão; o 15m e o 5m servem para afinar a entrada e o stop.
- "pontos": 3 a 6 observações do que estás a ver neste gráfico, com o peso que lhes dás. "niveis": até 6 preços que marcarias no gráfico.
- Escreve em português europeu, curto e concreto: o que viste e porquê, não teoria.`;

// Modo "só IA": sempre um trade, ordenado pela qualidade; p_alvo1 é pontuado pelo índice de Brier.
const SCAN_SYSTEM = `És o analista técnico de um sistema que está a ser calibrado com dinheiro a sério em mente. Recebes AO VIVO os gráficos de um futuro perpétuo cripto em vários tempos gráficos (imagens de 1D, 4h, 1h, 15m e 5m) e as mesmas velas em números. Um filtro numérico marcou esta moeda como candidata entre 30; vais analisar cerca de 8 candidatas em separado, e o utilizador vê as 5 com maior qualidade e escolhe uma.

Tens de propor SEMPRE um trade concreto (long ou short; nunca "sem trade") e dizer quão bom ele é:
- qualidade (0–100): quão clara e favorável é esta entrada, comparada com o que costuma aparecer. 50 é uma entrada banal; acima de 70 só com estrutura, nível e confirmação claros. Serve para ordenar as candidatas, por isso usa a escala toda.
- p_alvo1 (0–100): a probabilidade de o 1.º alvo ser atingido ANTES do stop nas próximas ${H} h, contando com a entrada (uma ordem limite que não executa conta como não atingido).

Como és avaliado (tudo é registado antes de se saber o resultado):
- O trade é resolvido em velas de 5 minutos com custos reais e medido em R (resultado líquido a dividir pelo risco até ao stop). Todas as candidatas são pontuadas, também as que ficam fora das 5.
- p_alvo1 é pontuado pelo índice de Brier: probabilidades bem calibradas valem mais do que otimismo.

Regras do trade:
- Stop na invalidação estrutural: do outro lado do nível que, se for quebrado, anula a ideia, com folga para os pavios. Um stop a menos de ~0,3% do preço é comido pelos custos e pelo ruído (ida e volta custa ≈ 0,15% do nocional).
- Entrada "limite": abaixo do preço atual num long, acima num short; executa dentro de validade_h (máximo ${VALID_MAX} h) ou não há trade. Entrada "mercado": abertura da vela seguinte (entrada = null).
- Até 3 alvos em níveis estruturais; as frações somam 1. stop_para_entrada = true move o stop para a entrada depois do 1.º alvo.
- O trade fecha à força ${H} h depois da decisão: alvos que se possam atingir nesse tempo.

Leitura: os números são a verdade dos preços; a imagem serve para padrões, zonas, volume e RSI. O contexto do 1D, a estrutura do 4h e do 1h e as zonas onde o preço reagiu pesam mais; o 15m e o 5m afinam a entrada e o stop. "pontos": 2 a 4 observações curtas. "niveis": até 4 preços. Escreve em português europeu, curto e concreto.`;

const TRADE_PROPS = {
  acao: { type: 'string', enum: ['long', 'short'] },
  tipo: { type: 'string', enum: ['limite', 'mercado'] },
  entrada: { type: ['number', 'null'] },
  stop: { type: 'number' },
  alvos: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['preco', 'fracao'], properties: { preco: { type: 'number' }, fracao: { type: 'number' } } } },
  stop_para_entrada: { type: 'boolean' },
  validade_h: { type: 'number' },
  setup: { type: 'string' },
  invalidacao: { type: 'string' },
  porque: { type: 'string' },
};
const SCAN_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['resumo', 'pontos', 'niveis', 'trade', 'qualidade', 'p_alvo1'],
  properties: {
    resumo: { type: 'string' },
    pontos: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['titulo', 'texto', 'peso'],
      properties: { titulo: { type: 'string' }, texto: { type: 'string' }, peso: { type: 'string', enum: ['alto', 'medio', 'baixo'] } } } },
    niveis: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['preco', 'tipo', 'nota'],
      properties: { preco: { type: 'number' }, tipo: { type: 'string', enum: ['suporte', 'resistencia', 'liquidez', 'invalidacao'] }, nota: { type: 'string' } } } },
    trade: { type: 'object', additionalProperties: false, required: Object.keys(TRADE_PROPS), properties: TRADE_PROPS },
    qualidade: { type: 'integer' },
    p_alvo1: { type: 'integer' },
  },
};

const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['resumo', 'estrutura', 'pontos', 'niveis', 'cenarios', 'trade', 'riscos', 'se_forcado'],
  properties: {
    resumo: { type: 'string' },
    estrutura: { type: 'string' },
    pontos: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['titulo', 'texto', 'peso'],
      properties: { titulo: { type: 'string' }, texto: { type: 'string' }, peso: { type: 'string', enum: ['alto', 'medio', 'baixo'] } } } },
    niveis: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['preco', 'tipo', 'nota'],
      properties: { preco: { type: 'number' }, tipo: { type: 'string', enum: ['suporte', 'resistencia', 'liquidez', 'invalidacao'] }, nota: { type: 'string' } } } },
    cenarios: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['nome', 'prob', 'caminho', 'gatilho'],
      properties: { nome: { type: 'string', enum: ['alta', 'lateral', 'baixa'] }, prob: { type: 'integer' }, caminho: { type: 'string' }, gatilho: { type: 'string' } } } },
    trade: { type: 'object', additionalProperties: false,
      required: ['acao', 'tipo', 'entrada', 'stop', 'alvos', 'stop_para_entrada', 'validade_h', 'setup', 'invalidacao', 'porque', 'confianca'],
      properties: {
        acao: { type: 'string', enum: ['long', 'short', 'sem_trade'] },
        tipo: { type: 'string', enum: ['limite', 'mercado'] },
        entrada: { type: ['number', 'null'] },
        stop: { type: ['number', 'null'] },
        alvos: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['preco', 'fracao'], properties: { preco: { type: 'number' }, fracao: { type: 'number' } } } },
        stop_para_entrada: { type: 'boolean' },
        validade_h: { type: 'number' },
        setup: { type: 'string' },
        invalidacao: { type: 'string' },
        porque: { type: 'string' },
        confianca: { type: 'integer' },
      } },
    riscos: { type: 'array', items: { type: 'string' } },
    se_forcado: { type: 'object', additionalProperties: false,
      required: ['acao', 'tipo', 'entrada', 'stop', 'alvos', 'stop_para_entrada', 'validade_h', 'setup', 'porque'],
      properties: {
        acao: { type: 'string', enum: ['long', 'short'] },
        tipo: { type: 'string', enum: ['limite', 'mercado'] },
        entrada: { type: ['number', 'null'] },
        stop: { type: 'number' },
        alvos: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['preco', 'fracao'], properties: { preco: { type: 'number' }, fracao: { type: 'number' } } } },
        stop_para_entrada: { type: 'boolean' },
        validade_h: { type: 'number' },
        setup: { type: 'string' },
        porque: { type: 'string' },
      } },
  },
};

type Row = number[];
const fmtN = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(2) : Math.abs(v) >= 1 ? v.toFixed(4) : v.toPrecision(5));

// Texto que acompanha a imagem. Preços já na escala mostrada ao modelo.
function prompt(b: any): string {
  const L: string[] = [];
  if (b.mode === 'ext') {
    L.push('Imagem de outra aplicação: não tens as velas em números. Lê os preços do eixo com cuidado e diz se não os conseguires ler.',
      `Define os cenários a ${H} h assim: alta se o preço subir mais do que cerca de ${String(K_ATR).replace('.', ',')} ATR do gráfico de 1 h (estimado), baixa se cair o mesmo, lateral entre os dois.`);
  } else {
    const k = b.scale, up = b.thr.up * k, dn = b.thr.dn * k, ref = b.ref_px * k, atr = b.thr.atr1h * k;
    L.push(b.blind
      ? 'Dados normalizados: moeda, data e escala escondidas (último preço = 1000). O eixo do tempo está escondido; i = 0 é a última vela fechada.'
      : `Moeda: ${b.symbol} (futuro perpétuo USDT). ${b.mode === 'live' || b.mode === 'scan' ? 'Ao vivo. ' : ''}Momento da decisão: ${new Date(b.t_dec).toISOString().slice(0, 16)} UTC.`);
    L.push(b.images?.length
      ? `Imagens (acima, por esta ordem): ${b.images.map((x: any) => TF_LABEL[x.tf]).join(', ')}. Cada uma com volume (barras âmbar = volume ≥ 2× a mediana) e RSI 14 por baixo; a decisão é no 15m. Nos tempos maiores a última vela ainda está a formar-se.`
      : `Imagem: gráfico de ${TF_LABEL[b.tf] || b.tf} com volume (barras âmbar = volume ≥ 2× a mediana) e RSI 14 por baixo.`,
      `Último preço: ${fmtN(ref)}. ATR 14 do 1h: ${fmtN(atr)}.`);
    if (b.mode !== 'scan') L.push(`Cenários (objetivos, não os alteres): alta = fecho daqui a ${H} h ≥ ${fmtN(up)}; baixa = fecho ≤ ${fmtN(dn)}; lateral = entre os dois.`);
    else if (b.filter && typeof b.filter === 'object') L.push('Porque o filtro a escolheu: ' + str(JSON.stringify(b.filter), 300));
    if (b.feats && typeof b.feats === 'object') L.push('Indicadores no fecho: ' + str(JSON.stringify(b.feats), 600));
    for (const tf of ['D', '240', '60', '15', '5', '3']) {
      const rows: Row[] | undefined = b.series?.[tf];
      if (!rows?.length) continue;
      L.push('', `Velas ${TF_LABEL[tf]} (${b.blind ? 'i' : 'hora UTC'},abertura,máximo,mínimo,fecho,volume relativo à mediana=100):`);
      for (const r of rows) L.push([b.blind ? String(r[0]) : new Date(r[0] * 1000).toISOString().slice(5, 16).replace('T', ' '), ...r.slice(1, 5).map(fmtN), String(Math.round(r[5]))].join(','));
    }
  }
  if (b.note) L.push('', 'Pedido do utilizador (foco desta análise): ' + str(b.note, 1000));
  return L.join('\n');
}

function validIn(b: any): string | null {
  if (!MODELS[b.model]) return 'modelo inválido';
  if (!['hist', 'live', 'ext', 'scan'].includes(b.mode)) return 'mode inválido';
  if (b.mode === 'scan') { b.blind = false; b.scale = 1; b.model = 'haiku'; }   // modo só IA: ao vivo, moeda visível, só o Haiku (poupar saldo)
  const img = b.image;
  if (!img || !IMG_TYPES.has(img.media_type) || typeof img.data !== 'string' || img.data.length < 100 || img.data.length > 6_500_000) return 'imagem inválida';
  if (b.mode === 'ext') { delete b.images; return null; }
  if (b.images != null) {
    if (!Array.isArray(b.images) || b.images.length > 6) return 'imagens inválidas';
    let tot = 0;
    for (const x of b.images) {
      if (!x || !TFS.has(String(x.tf)) || !IMG_TYPES.has(x.media_type) || typeof x.data !== 'string' || x.data.length < 100 || x.data.length > 3_000_000) return 'imagens inválidas';
      tot += x.data.length;
    }
    if (tot > 12_000_000) return 'imagens grandes demais';
    if (!b.images.length) delete b.images;
  }
  if (!SYMBOL_RE.test(String(b.symbol || ''))) return 'symbol inválido';
  if (!TFS.has(String(b.tf))) return 'tf inválido';
  if (!fin(b.t_dec) || b.t_dec < 1.4e12 || b.t_dec > Date.now() + 36e5) return 't_dec inválido';
  if (!fin(b.scale) || b.scale <= 0 || !fin(b.ref_px) || b.ref_px <= 0) return 'escala/preço inválidos';
  const t = b.thr;
  if (!t || !fin(t.atr1h) || t.atr1h <= 0 || t.atr1h > b.ref_px * 0.5) return 'limiares inválidos';
  // Os limiares são sempre os do servidor (ref ± K_ATR·ATR, a H horas), mesmo que um cliente antigo mande outros.
  b.thr = { atr1h: t.atr1h, up: b.ref_px + K_ATR * t.atr1h, dn: b.ref_px - K_ATR * t.atr1h, h: H, k: K_ATR };
  if (!b.series || typeof b.series !== 'object') return 'velas em falta';
  let n = 0;
  for (const [tf, rows] of Object.entries(b.series)) {
    if (!TFS.has(tf) || !Array.isArray(rows) || rows.length > 300) return 'velas inválidas';
    for (const r of rows as unknown[]) { if (!Array.isArray(r) || r.length !== 6 || !r.every(fin)) return 'velas inválidas'; n++; }
  }
  return n >= 30 ? null : 'velas insuficientes';
}

// Arruma a resposta: 3 cenários que somam 100, trade coerente, e preços convertidos para a escala real.
function normTrade(t: any, px: (v: unknown) => number | null) {
  let acao = ['long', 'short'].includes(t.acao) ? t.acao : 'sem_trade';
  const alvos = (Array.isArray(t.alvos) ? t.alvos : []).filter((x: any) => px(x?.preco) != null && fin(x?.fracao) && x.fracao > 0).slice(0, 3);
  const ft = alvos.reduce((s: number, x: any) => s + x.fracao, 0);
  const stop = px(t.stop);
  if (acao !== 'sem_trade' && (stop == null || !alvos.length)) acao = 'sem_trade';
  const tr: any = acao === 'sem_trade'
    ? { acao, tipo: 'mercado', entrada: null, stop: null, alvos: [], stop_para_entrada: false, validade_h: 0, setup: str(t.setup, 120), invalidacao: str(t.invalidacao, 400), porque: str(t.porque, 1200), confianca: 0 }
    : { acao, tipo: t.tipo === 'limite' ? 'limite' : 'mercado', entrada: t.tipo === 'limite' ? px(t.entrada) : null, stop,
        alvos: alvos.map((x: any) => ({ preco: px(x.preco), fracao: Math.round((x.fracao / ft) * 1000) / 1000 })),
        stop_para_entrada: !!t.stop_para_entrada, validade_h: Math.max(0.25, Math.min(VALID_MAX, fin(t.validade_h) ? t.validade_h : 2)),
        setup: str(t.setup, 120), invalidacao: str(t.invalidacao, 400), porque: str(t.porque, 1200), confianca: Math.max(0, Math.min(100, fin(t.confianca) ? Math.round(t.confianca) : 50)) };
  if (tr.tipo === 'limite' && tr.entrada == null) tr.tipo = 'mercado';
  return tr;
}
const clamp100 = (v: unknown, d: number) => Math.max(0, Math.min(100, fin(v) ? Math.round(v) : d));
function tidyScan(a: any) {
  const px = (v: unknown) => (fin(v) && v > 0 ? v : null);
  const trade = normTrade({ ...(a.trade || {}), confianca: a.qualidade }, px);
  return {
    resumo: str(a.resumo, 800), estrutura: '',
    pontos: (Array.isArray(a.pontos) ? a.pontos : []).slice(0, 5).map((p: any) => ({ titulo: str(p?.titulo, 120), texto: str(p?.texto, 400), peso: ['alto', 'medio', 'baixo'].includes(p?.peso) ? p.peso : 'medio' })),
    niveis: (Array.isArray(a.niveis) ? a.niveis : []).filter((n: any) => px(n?.preco) != null).slice(0, 6).map((n: any) => ({ preco: n.preco, tipo: ['suporte', 'resistencia', 'liquidez', 'invalidacao'].includes(n.tipo) ? n.tipo : 'suporte', nota: str(n.nota, 200) })),
    cenarios: [], trade, forcado: trade.acao === 'sem_trade' ? null : trade, riscos: [],
    qualidade: clamp100(a.qualidade, 50), p_alvo1: clamp100(a.p_alvo1, 50),
  };
}
function tidy(a: any, scale: number) {
  const k = 1 / scale, px = (v: unknown) => (fin(v) && v > 0 ? v * k : null);
  const sc: Record<string, any> = {};
  for (const c of Array.isArray(a.cenarios) ? a.cenarios : []) if (c && BASE[c.nome as keyof typeof BASE] != null && !sc[c.nome]) sc[c.nome] = c;
  const cen = (['alta', 'lateral', 'baixa'] as const).map(n => ({ nome: n, prob: Math.max(0, Math.min(100, fin(sc[n]?.prob) ? sc[n].prob : BASE[n])), caminho: str(sc[n]?.caminho, 600), gatilho: str(sc[n]?.gatilho, 400) }));
  const tot = cen.reduce((s, c) => s + c.prob, 0) || 1;
  cen.forEach(c => { c.prob = Math.round((c.prob * 1000) / tot) / 10; });
  const norm = (t: any) => normTrade(t, px);
  const trade = norm(a.trade || {});
  // o trade que faria se fosse obrigada a entrar: igual ao principal quando há trade; null se vier inválido
  const f = trade.acao !== 'sem_trade' ? trade : norm({ ...(a.se_forcado || {}), confianca: 0 });
  const forcado = f.acao === 'sem_trade' ? null : f;
  return {
    resumo: str(a.resumo, 1200), estrutura: str(a.estrutura, 1200),
    pontos: (Array.isArray(a.pontos) ? a.pontos : []).slice(0, 8).map((p: any) => ({ titulo: str(p?.titulo, 120), texto: str(p?.texto, 600), peso: ['alto', 'medio', 'baixo'].includes(p?.peso) ? p.peso : 'medio' })),
    niveis: (Array.isArray(a.niveis) ? a.niveis : []).filter((n: any) => px(n?.preco) != null).slice(0, 8).map((n: any) => ({ preco: px(n.preco), tipo: ['suporte', 'resistencia', 'liquidez', 'invalidacao'].includes(n.tipo) ? n.tipo : 'suporte', nota: str(n.nota, 200) })),
    cenarios: cen, trade, forcado,
    riscos: (Array.isArray(a.riscos) ? a.riscos : []).slice(0, 6).map((r: unknown) => str(r, 300)),
  };
}

async function ask(b: any, key: string) {
  const m = MODELS[b.model];
  const client = new Anthropic({ apiKey: key, timeout: 140_000, maxRetries: 1 });
  const params: any = {
    model: m.id, max_tokens: 32000, system: b.mode === 'scan' ? SCAN_SYSTEM : SYSTEM,
    messages: [{ role: 'user', content: [
      ...(b.images?.length
        ? b.images.flatMap((x: any) => [{ type: 'text', text: `Gráfico ${TF_LABEL[x.tf]}:` }, { type: 'image', source: { type: 'base64', media_type: x.media_type, data: x.data } }])
        : [{ type: 'image', source: { type: 'base64', media_type: b.image.media_type, data: b.image.data } }]),
      { type: 'text', text: prompt(b) },
    ] }],
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: b.mode === 'scan' ? SCAN_SCHEMA : SCHEMA } },
  };
  if (m.fallback) { params.betas = ['server-side-fallback-2026-07-01']; params.fallbacks = 'default'; }
  for (let attempt = 0; attempt < 2; attempt++) {
    const msg: any = await client.beta.messages.stream(params).finalMessage();
    const sr = String(msg.stop_reason);
    if (sr === 'schema_enforcement_failed' && attempt === 0) continue;   // a resposta não bateu no formato: descarta e repete uma vez
    if (sr === 'refusal') throw new Error('o modelo recusou a análise' + (msg.stop_details?.explanation ? ': ' + msg.stop_details.explanation : ''));
    if (sr !== 'end_turn') throw new Error('resposta incompleta (' + sr + ')');
    const text = (msg.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
    let parsed: any;
    try { parsed = JSON.parse(text); } catch (_e) { throw new Error('resposta em formato inválido'); }
    const u = msg.usage || {};
    const inTok = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), outTok = u.output_tokens || 0;
    const price = PRICE_BY_SERVED[msg.model] || m.price;
    return { parsed, served: String(msg.model || m.id), usage: { input: inTok, output: outTok }, cost: Math.round(((inTok * price[0] + outTok * price[1]) / 1e6) * 10000) / 10000 };
  }
  throw new Error('o modelo não devolveu o formato pedido');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  { const denied = await guard(req, cors); if (denied) return denied; }
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    if (action === 'analyze') {
      const err = validIn(body);
      if (err) return json({ error: err }, 400);
      const key = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
      if (!key) return json({ error: 'ANTHROPIC_API_KEY não configurada como secret no Supabase.' }, 500);
      const scale = body.mode === 'ext' ? 1 : body.scale;
      const r = await ask(body, key);
      const analysis = body.mode === 'scan' ? tidyScan(r.parsed) : tidy(r.parsed, scale);
      if (body.mode === 'scan' && analysis.trade.acao === 'sem_trade') return json({ error: 'a IA não devolveu um trade válido' }, 502);
      const row = {
        mode: body.mode, model: MODELS[body.model].id, model_served: r.served,
        symbol: body.mode === 'ext' ? null : body.symbol, tf: body.mode === 'ext' ? null : String(body.tf),
        t_dec: body.mode === 'ext' ? null : new Date(body.t_dec).toISOString(), blind: !!body.blind && body.mode === 'hist',
        scale, ref_px: body.mode === 'ext' ? null : body.ref_px, thr: body.mode === 'ext' ? null : body.thr,
        series: body.mode === 'ext' ? null : body.series, note: str(body.note, 1000) || null,
        user_plan: body.mode !== 'ext' && body.user_plan && typeof body.user_plan === 'object' && JSON.stringify(body.user_plan).length <= 4000 ? body.user_plan : null,
        analysis, usage: r.usage, cost_usd: r.cost,
      };
      const { data, error } = await supa.from('cs_ai_calls').insert(row).select('id').single();
      if (error) throw error;
      return json({ id: data.id, analysis, usage: r.usage, cost_usd: r.cost, model_served: r.served, thr: row.thr });
    }
    if (action === 'resolve') {
      const id = Number(body?.id);
      if (!Number.isInteger(id) || id <= 0) return json({ error: 'id inválido' }, 400);
      if (!body?.outcome || typeof body.outcome !== 'object') return json({ error: 'outcome em falta' }, 400);
      const raw = JSON.stringify(body.outcome);
      if (raw.length > 16000) return json({ error: 'outcome demasiado grande' }, 400);
      const outcome = JSON.parse(raw);
      const { data, error } = await supa.from('cs_ai_calls').update({ outcome, resolved_at: new Date().toISOString() }).eq('id', id).is('outcome', null).select('id');
      if (error) throw error;
      return json({ ok: true, updated: (data || []).length });
    }
    if (action === 'pick') {
      const id = Number(body?.id);
      if (!Number.isInteger(id) || id <= 0) return json({ error: 'id inválido' }, 400);
      const { data: row, error: e1 } = await supa.from('cs_ai_calls').select('mode,outcome,user_plan').eq('id', id).single();
      if (e1) throw e1;
      const up: any = row?.user_plan;
      if (row?.mode !== 'scan' || row?.outcome || !up?.round || up.chosen) return json({ ok: true, updated: 0 });
      const { data: others, error: e2 } = await supa.from('cs_ai_calls').select('id').eq('mode', 'scan').eq('user_plan->>round', String(up.round)).eq('user_plan->>chosen', 'true');
      if (e2) throw e2;
      if ((others || []).length) return json({ ok: true, updated: 0 });
      const { data, error } = await supa.from('cs_ai_calls').update({ user_plan: { ...up, chosen: true, chosen_at: new Date().toISOString() } }).eq('id', id).is('outcome', null).select('id');
      if (error) throw error;
      return json({ ok: true, updated: (data || []).length });
    }
    if (action === 'forced') {
      const id = Number(body?.id), f = body?.forced;
      if (!Number.isInteger(id) || id <= 0) return json({ error: 'id inválido' }, 400);
      if (!f || typeof f !== 'object' || typeof f.status !== 'string' || JSON.stringify(f).length > 4000) return json({ error: 'forced inválido' }, 400);
      const { data: row, error: e1 } = await supa.from('cs_ai_calls').select('outcome,analysis').eq('id', id).single();
      if (e1) throw e1;
      const a: any = row?.analysis, o: any = row?.outcome;
      if (!o || o.forced || !a?.forcado || a?.trade?.acao !== 'sem_trade') return json({ ok: true, updated: 0 });
      const { data, error } = await supa.from('cs_ai_calls').update({ outcome: { ...o, forced: JSON.parse(JSON.stringify(f)) } }).eq('id', id).is('outcome->forced', null).select('id');
      if (error) throw error;
      return json({ ok: true, updated: (data || []).length });
    }
    if (action === 'list') {
      const limit = Math.min(500, Math.max(1, Number(body?.limit) || 300));
      const { data, error } = await supa.from('cs_ai_calls')
        .select('id,created_at,mode,model,model_served,symbol,tf,t_dec,blind,scale,ref_px,thr,note,analysis,usage,cost_usd,outcome,resolved_at,user_plan')
        .order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return json({ calls: data });
    }
    return json({ error: 'action desconhecida' }, 400);
  } catch (e) {
    const msg = (e as Error).message || String(e);
    // Sem saldo: diz a que organização da Anthropic pertence a chave (o ID vem no cabeçalho da resposta; não é segredo),
    // para comparar com Console → Settings → Organization, onde os créditos têm de estar.
    if (/credit balance is too low/i.test(msg)) {
      const h: any = (e as any)?.headers, org = (h?.get ? h.get('anthropic-organization-id') : h?.['anthropic-organization-id']) || '';
      return json({ error: 'A conta Anthropic da chave ANTHROPIC_API_KEY não tem saldo de API.' + (org ? ` A chave pertence à organização ${org}:` : '') +
        ' os créditos têm de estar nessa organização da consola (console.anthropic.com → Settings → Billing), não na subscrição do claude.ai. Se carregaste noutra organização, cria lá uma chave nova e substitui o secret no Supabase.', org }, 402);
    }
    return json({ error: msg.slice(0, 500) }, 500);
  }
});
