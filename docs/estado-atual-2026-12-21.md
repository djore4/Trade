# CryptoScan / Asset Manager: estado do desenvolvimento (21/12/2026)

Resumo para continuar o trabalho noutra ferramenta. É autónomo: não precisa do histórico da conversa.

## 1. Em duas linhas

Ao fim de 7 hipóteses testadas com custos reais, **nenhuma estratégia tem edge confirmado**. Duas carteiras
semanais (momentum entre moedas e tendência) estão em **paper trading desde 21/12/2026**. A rota
intradiária está **fechada** por uma regra de paragem escrita antes do último teste, e a execução real está
desligada.

## 2. Objetivo e restrições

- **Objetivo:** uma máquina automática com edge provado, que corra sozinha, com ganhos pequenos e recorrentes
  e capitalização composta. Não é uma ferramenta de sinais discricionários.
- **Caminho obrigatório:**
  1. hipótese escrita (pré-registo);
  2. backtest com custos e funding;
  3. teste fora da amostra;
  4. paper trading;
  5. capital real pequeno, com limites de perda.
- **Perfil pedido pelo utilizador (21/12):**
  - trades maioritariamente intradiários em futuros perpétuos das 20 moedas do núcleo;
  - long e short, com alavancagem 5–25×;
  - registo manual dele: range trading (suporte/resistência em 15 min–1 h, entrada em 3 min, stop curto).
  - **Os dados não suportam este perfil** (secção 5).
- **Exchange:** Bybit (perpétuos USDT). Histórico de investigação: arquivo público da Binance
  (data.binance.vision), porque as APIs da Bybit e da Binance estão bloqueadas geograficamente no ambiente de
  desenvolvimento.
- **Segurança:**
  - execução desligada (`killswitch=true`, `dry_run=true`, `auto_confirm=false`);
  - nada de segredos em código ou docs;
  - o período trancado já foi gasto (secção 4).

## 3. Arquitetura

| Peça | O que faz |
|---|---|
| App PWA "Asset Manager" (`index.html`, `lib/*.js`) | Trading 212 + Bybit. O separador **Lab** (`lib/bot.js`) mostra a investigação, o paper trading e a saúde do bot. |
| Supabase (Postgres + edge functions Deno) | Backend. Todas as funções exigem o segredo partilhado `x-am-secret` (`_shared/auth.ts`, falha fechada). |
| `cs-bot` (cron de 15 em 15 min) | Motor antigo **f2c**, congelado como referência rejeitada. Só regista sinais em `cs_suggestions`; não abre ordens. |
| `cs-order`, `cs-exec`, `cs-settle` | Execução e liquidação de sinais. Desligados por killswitch/dry_run. |
| `cs-universe` (cron de 6 em 6 h) | Catálogo da Bybit: liquidez, spread, profundidade (`cs_instrument_catalog`, `cs_universe_snapshots`). |
| **`cs-paper`** (cron diário às 00:07 UTC) | Paper trading de `xsm-w` e `tsm-w` (`cs_paper_marks`, `cs_paper_positions`). |
| `cs-dash` | Leitura única para o Lab: estado, corridas, hipóteses, análises, paper. |
| `backtest/` (Deno) | Laboratório: universo point-in-time, feature engine, motores de carteira, de range e de cascata, relatórios. |
| Tabelas de investigação | `cs_hypotheses` (estado de cada hipótese) e `cs_analyses` (registo de análises, decisões e revisões agendadas). |

Regras do laboratório:
- entrada na abertura da vela seguinte à decisão;
- três cenários de custo:

  | Cenário | Maker | Taker | Slippage |
  |---|---:|---:|---:|
  | Otimista | 0 | 0,04% | 0,01% |
  | Base | 0,02% | 0,055% | 0,03% |
  | Conservador | 0,02% | 0,055% | 0,08% |

  Valores por lado. Nas carteiras, o custo base usado é 0,17% por ida e volta.
- funding liquidado;
- IC por bootstrap de blocos semanais;
- gates fixados antes de correr;
- commit registado em cada relatório.

## 4. Resultados: tudo o que foi testado

| Hipótese | Período | Resultado | Estado |
|---|---|---|---|
| Motor f2c (6 sinais + regime, 15 min) | dez/2025 → nov/2026 | −0,081 R/trade, IC 95% [−0,128; −0,033], 3186 sinais | Rejeitada |
| Carteira L/S baixa volatilidade + reversão (8 configs) | 2023 → mai/2026 | Bruto até +24%/ano, mas os custos e o funding levam tudo; a melhor dá +1%/ano | Rejeitada |
| **Momentum entre moedas, semanal (`xsm-w`)** | jul/2020 → mai/2026 | Sharpe +1,09 [+0,32; +1,82], +34%/ano sem alavancagem. Era a melhor de 8 configs. | **Paper** |
| ↳ período trancado (corrida única) | jun → nov/2026 | Falha no critério T2: líquido +2,9%/ano com custos base, −1,6%/ano conservador, Sharpe +0,13. Bruto caiu de +34% para +6%/ano. | — |
| **Tendência de cada moeda, semanal (`tsm-w`)** | jul/2020 → mai/2026 | Sharpe +0,56 [−0,18; +1,33]; não bate comprar e segurar BTC (+0,69) | **Paper** (nível intermédio) |
| Range trading 15 min / 3 min (14 variantes) | 2023 → mai/2026 | Bruto ~0 R; líquido −0,24 a −0,38 R; conta a zero | Rejeitada |
| Cascade Fade (liquidações + OI, entrada maker; 7 variantes) | 2022 → nov/2025 | Bruto zero; principal −0,149 R [−0,178; −0,123], 0/16 trimestres positivos | Rejeitada |
| Funding extremo, carry, tradfi ao fim de semana | — | Rascunhos, não testados | Por testar |

Outras conclusões:
- **Scan de features (IC entre moedas, 24 h):** baixa volatilidade (IC ≈ −5) e reversão a 4–24 h (≈ −3) têm
  informação. Funding, ADX e momentum de 7 dias não têm. A informação existe, mas é menor do que o custo de
  a explorar com rotação diária.
- **Regime macro** (Fed, dólar, juros, VIX, Fear & Greed): só o medo extremo se distingue do ruído, em apenas
  8 episódios. Serve no máximo como filtro de risco, não como sinal.
- **Custos face ao movimento:**
  - o custo taker (~0,17% ida e volta) come 46% do movimento mediano de 1 h e 90% do de 15 min;
  - é a razão principal pela qual o intradiário falha.

**Regra de paragem aplicada (21/12):** f2c, range e Cascade somam mais de 300 mil trades simulados, e nenhuma
regra ficou positiva antes de custos. Não se testam mais hipóteses intradiárias com preço, volume e OI.
Reabrir exige uma decisão explícita e uma fonte de informação nova (por exemplo, o livro de ordens), com
novo pré-registo.

## 5. Estado atual (21/12/2026)

- **Paper trading (`cs-paper`, versão `paper-2026.12.21-v2`):**
  - marcação diária às 00:00 UTC (preço de abertura da vela de 1 h) com funding da Bybit;
  - rebalanceamento semanal, custo de 0,17% por troca, exposição bruta 1×, sem alavancagem.
  - **Universo:** top 50 cripto da Bybit com mediana de volume ≥ 10 M$/dia (≈ 20–25 M$ na Binance). No 1.º dia
    passaram 41 moedas.
  - **`xsm-w`:** long nos 20% mais fortes e short nos 20% mais fracos, pesos inversos à volatilidade, pernas com
    o mesmo risco (8 long + 8 short no 1.º dia).
  - **`tsm-w`:** cada moeda na direção da sua própria tendência (média das variações a 7, 14 e 28 dias em
    desvios-padrão), pesos inversos à volatilidade (22 long + 19 short no 1.º dia).
  - **Regra:** dinheiro real só depois de 6 meses de paper com retorno positivo; revisão a 21/06/2027.
- **Motor f2c:** congelado. Continua a registar sinais só para verificar funcionamento e paridade.
  - Revisão de 48 h (21/12): 8 sinais na lista fixa, mas em 3 horas distintas, todos short e do mesmo setup;
    média −0,38 R.
  - O cron correu 191/191 vezes, sem falhas desde 19/12.
  - Teste de paridade backtest vs. ao vivo agendado para 05/01/2027.
- **Execução:** desligada. Nenhuma ordem real.

## 6. Questões em aberto e onde vejo oportunidade

1. **Seis meses de paper positivos não chegam como prova.** Uma estratégia sem edge tem ~50% de probabilidade
   de dar 6 meses positivos. Falta fixar já um critério mais exigente para junho de 2027, antes de ver os
   dados: Sharpe mínimo, comparação com o backtest, pior queda.
2. **Custo de execução é a alavanca mais concreta.** No período trancado, o `xsm-w` empatava com um custo de
   ~0,25% por ida e volta. Com ordens limite (~0,08%) ficaria claramente positivo. Proposta: uma segunda linha
   de paper com execução maker simulada, pré-registada, ao lado da atual.
3. **O perfil intradiário com alavancagem** não tem suporte nos dados com os sinais testados. Reabrir só com
   informação nova (livro de ordens, fluxo agressor) e uma hipótese que explique porque o edge sobreviveria a
   custos de ~0,1–0,2% por trade.
4. **Hipóteses por testar:** carry de funding (prémio estrutural, pouca rotação) e funding extremo. Tradfi ao
   fim de semana precisa de histórico que ainda não existe.
5. **Pendentes técnicos:**
   - mínimos de quantidade da Bybit para ordens pequenas;
   - exceção depois de ordem enviada (`cs-order`);
   - TP2/TP3 não usados;
   - circuit breaker por P&L realizado;
   - decidir se o `cs-exec` se apaga.
   - Só importam quando houver uma estratégia validada.

## 7. Perguntas úteis para outra ferramenta

- Que evidência publicada há de momentum entre moedas em cripto **depois de 2024**? A queda do bruto de +34%
  para +6%/ano é compatível com arbitragem do fator?
- Com custos de ~0,08% (maker) e rotação de ~64× por ano, que Sharpe é realista para momentum ou tendência
  semanal no top 50?
- Que critério estatístico usar para decidir, ao fim de 6 meses de paper, entre "edge" e "sorte" (deflated
  Sharpe, teste contra a distribuição do backtest, outro)?
- Carry de funding em perpétuos (long nos de funding negativo, short nos de positivo, neutro ao mercado): o que
  se sabe sobre o prémio líquido e os riscos de cauda?
- Há alguma fonte de informação intradiária (livro de ordens, liquidações, fluxo) com evidência de edge depois de
  custos acessível a retalho?

## 8. Onde está tudo (repositório `djore4/Trade`, branch `main`)

| Assunto | Ficheiro |
|---|---|
| Conhecimento acumulado e registo de decisões | `docs/cryptoscan-conhecimento.md` |
| Estratégia intradiária, gates I1–I6, rota fechada | `docs/estrategia-intradiaria.md` |
| Pré-registos | `docs/preregisto-*.md` (carteira-ls, tendencia-regime, range-3m, cascade-fade) |
| Relatórios dos backtests | `docs/backtest-*.md` |
| Auditoria do sistema | `docs/auditoria-2026-12.md` |
| Como correr o laboratório | `backtest/README.md` |
| Paper trading | `supabase/functions/cs-paper/index.ts`, `supabase/functions/_shared/paper.ts`, `supabase/functions/_shared/portfolio.ts` |
| Lab (interface) | `lib/bot.js`, testes em `tests/bot.test.js` |
| Migrações da base de dados | `supabase/migrations/` |

Testes: `node --test tests/*.test.js` (65) e `deno test -A supabase/functions/_shared/ backtest/` (66), todos a passar.
