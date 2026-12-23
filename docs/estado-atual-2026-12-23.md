# CryptoScan / Asset Manager: estado da arte (23/12/2026)

Documento autónomo para pedir a outra ferramenta (ou pessoa) que analise e acrescente a sua perspetiva.
Não precisa do histórico da conversa. Os números vêm dos relatórios do repositório `djore4/Trade` (branch `main`).

**O que se pede ao leitor:** questionar as conclusões, apontar erros de método e propor um caminho que os dados
suportem. As perguntas concretas estão na secção 8.

## 1. Em quatro linhas

- **Investigação:** 11 hipóteses testadas com custos reais, com mais de 2 milhões de decisões simuladas. **Nenhuma tem edge confirmado.**
- **Intradiário:** todos os estudos intradiários dão **bruto ≈ 0** por trade, antes de custos. Os custos só decidem quanto se perde.
- **Trades reais do utilizador** (Bybit, dezembro): 17 trades, 1 ganho. As perdas vêm da gestão da posição (stop, tamanho, reentradas, lucro devolvido), não da direção.
- **Em produção:** duas carteiras semanais em paper trading e um gestor de risco que vigia a conta real. A execução automática está desligada.

## 2. Objetivo, perfil e restrições

**Objetivo final:** uma máquina automática com edge provado, que corra sozinha. Por agora, a ferramenta mostra
sinal, probabilidade e mapa de níveis; o utilizador decide à mão e o sistema acompanha cada indicação em teoria.

Respostas do utilizador às perguntas-chave (22/12):

| Tema | Resposta |
|---|---|
| Saída da ferramenta | Mistura de sinal, probabilidade e mapa de níveis; decisão manual agora, automática no futuro |
| Execução | Ninguém por agora; trades teóricos comparados com o desfecho |
| Frequência | Muitos trades; 50 por semana podem ser poucos |
| Horizonte | Livre: ir onde houver edge |
| Histórico do utilizador | Irrelevante como modelo a copiar |
| Variáveis | Todas, desde que não sejam ruído; as sem edge podem servir só de apoio à decisão |
| Caixa negra | Aceite |
| Meta | 1500–2500 €/mês (direção, não ponto de partida) |
| Âmbito e capital | **Só BTC**, 1000 € de margem |

**Desenho de trade pedido pelo utilizador** (a ideia central, dita por ele):
- **Entrada e stop:** a vantagem tem de vir de entrar junto ao ponto de invalidação, de modo que perder custe pouco e ganhar pague muito. A ferramenta lê suportes e resistências e põe um stop apertado mas que faça sentido face a esses níveis, sem valores fixos.
- **Saída:**
  - 2 take-profits parciais e saída total em sinais de exaustão;
  - stop para a entrada, ou para lucro depois de uma rutura decente;
  - sem reentrada depois de um stop.
- **Ordens:** limite de preferência; a mercado só se o valor esperado o justificar.
- **Alavancagem:** o utilizador pensa em 20× com stops de ~0,1% (perder ~2% da margem, ganhar ~20% com 1% de movimento). Os dados contrariam isto (secção 5).

**Restrições técnicas:**
- **Exchange:** Bybit (perpétuos USDT).
- **Dados de investigação:** arquivo público da Binance (velas de 1 min, fluxo agressor, OI e rácios). As APIs da Bybit e da Binance estão bloqueadas geograficamente no ambiente de desenvolvimento.
- **Execução:** desligada (killswitch, dry-run, sem auto-confirmação).
- **Período trancado:** jun–nov/2026 para o BTC ainda não foi usado.

## 3. Arquitetura (resumo)

| Peça | Função |
|---|---|
| App PWA "Asset Manager" (`index.html`, `lib/*.js`) | Carteira Trading 212 + Bybit. O separador **Lab** mostra a investigação, o paper trading e o gestor de risco. |
| Supabase (Postgres + edge functions Deno) | Backend, protegido por segredo partilhado. Crons por `pg_cron`. |
| `cs-paper` (diário) | Paper trading das carteiras `xsm-w` e `tsm-w`. |
| **`am-risk`** (a cada 5 min) | Gestor de risco e disciplina sobre a conta real (secção 6). Só lê. |
| `cs-bot` | Motor antigo f2c, congelado como referência rejeitada. |
| `backtest/` (Deno + Python/LightGBM) | Laboratório: universo point-in-time, features, motores, relatórios em `backtest/out/`. |

**Regras do laboratório:**
- pré-registo antes de correr;
- entrada na vela seguinte à decisão;
- dentro de cada vela, o stop conta antes do alvo;
- custos sobre o valor total da posição:
  - maker 0,02%;
  - taker 0,055%;
  - derrapagem de 0,01–0,08% conforme o cenário;
- funding incluído;
- intervalos por bootstrap de blocos semanais;
- comparação com o acaso (níveis falsos ou entradas aleatórias);
- validação progressiva (treino só com o passado).

## 4. Tudo o que foi testado

| # | Hipótese | Dados | Resultado | Estado |
|---|---|---|---|---|
| 1 | Motor f2c (6 sinais + regime, 15 min) | 20 moedas, dez/25–nov/26 | −0,081 R/trade [−0,128; −0,033], 3186 sinais | Rejeitada |
| 2 | Carteira L/S baixa volatilidade + reversão (8 configs) | 2023–mai/26 | Bruto até +24%/ano, que os custos e o funding absorvem | Rejeitada |
| 3 | Momentum entre moedas, semanal (`xsm-w`) | 2020–mai/26 | Sharpe +1,09 [+0,32; +1,82]. **Período trancado (jun–nov/26): falha**, líquido −1,6 a +2,9%/ano; bruto de +34% para +6%/ano | Paper |
| 4 | Tendência por moeda, semanal (`tsm-w`) | 2020–mai/26 | Sharpe +0,56 [−0,18; +1,33]; não bate comprar e segurar BTC | Paper |
| 5 | Range trading 15 min / 3 min (14 variantes) | 20 moedas, 2023–mai/26 | Bruto ~0 R; líquido −0,24 a −0,38 R | Rejeitada |
| 6 | Cascade Fade (liquidações + OI, entrada maker) | 2022–nov/25 | Bruto 0; −0,149 R [−0,178; −0,123]; 0 de 16 trimestres positivos | Rejeitada |
| 7 | Estudo de eventos (25 gatilhos × 13 cenários × 30 saídas) | 20 moedas, 1,6 M eventos | Nenhuma combinação passa o controlo de falsas descobertas em nenhum mês | Rejeitada |
| 8 | ML v1 (LightGBM, 55 variáveis, 1/4/24 h) | 2,2 M linhas, 2024–mai/26 | Há sinal estatístico (IC 0,05, t 7–11), mas o melhor líquido é −0,04 a −0,23 R; 0–71% dos trimestres positivos | Rejeitada |
| 9 | Níveis no BTC v2 (limite no nível, stop colado, 2 parciais) | BTC 1 min, 2024–mai/26 | −0,36 a −0,65 R; **níveis reais piores do que falsos** | Rejeitada |
| 10 | Confirmação no BTC v3 (varridela + fecho de 5 min de volta, stop atrás do pavio) | BTC 1 min | Bruto −0,07 R, igual com níveis falsos; líquido −0,29 a −0,36 R; política com modelo: 173 trades, −0,33 R | Rejeitada |
| 11 | Regime macro (Fed, dólar, VIX, Fear & Greed) | 2020–26 | Só o medo extremo se distingue (8 episódios); serve no máximo de filtro de risco | Sem uso |

**Medições de contexto:**
- **Custo face ao movimento:** o custo taker de ida e volta (~0,11–0,17%) come 46% do movimento mediano de 1 h e 90% do de 15 min.
- **Ruído junto aos níveis:** a penetração mediana além de um nível no BTC é 0,54% (0,42% em níveis falsos). Um nível é uma zona com ~0,5% de largura, não uma linha.
- **Probabilidades de base** (BTC 1 min, mar–mai/26): +1% antes de −0,1% acontece em ~9,5% dos casos; antes de −0,2%, em ~16%; antes de −0,3%, em ~22%.
- **Teste de sanidade do pipeline:** variáveis falsas com IC conhecido são recuperadas (0,044 → 0,036; 0,093 → 0,090; 0,181 → 0,184). O pipeline não está partido.

**Regra de paragem (pré-registada e aplicada a 22/12):** fecha-se a pesquisa intradiária no BTC com velas, níveis,
fluxo e OI. Reabrir exige informação nova, por exemplo o livro de ordens, e novo pré-registo.

## 5. Os trades reais do utilizador (3–22 dez, Bybit)

Análise completa em `docs/analise-trades-2026-12-22.md` (com gráfico). 1 R = 20 USDT.

**Números:**
- **Resultado:** 17 trades, 1 ganho (+8 USDT).
  - Um APT long de 4/12 sem stop perdeu −4216 USDT (−40%).
  - Os outros 16 somam −284 USDT, dos quais 95 são comissões (tudo a mercado, 0,11% de ida e volta).
- **Lado:** todos long, em APT e BTC.

**As quatro falhas, por ordem de custo:**
1. **Lucro devolvido.** Três posições estiveram em pelo menos +9,8%, +8,7% e +4,0% (≈ +835 USDT em aberto). O stop foi para a entrada sem parcial, e fecharam em −10, −6 e +8.
2. **Reentradas no mesmo preço.** Três grupos juntam 12 dos 16 trades perdedores e −247 USDT.
3. **Stop dentro do ruído e do lado errado do nível.**
   - Distância de 0,3–0,8%, ou seja 0,2–0,9× o ATR de 1 h (mediana ~0,5×).
   - Em várias entradas junto ao mínimo de 24 h, o stop ficou **acima** desse mínimo; quando ficou abaixo, só 0,1% abaixo. Foi varrido e o preço voltou.
   - Em 12 de 13 perdas o preço voltou à entrada depois do stop, 11 delas em menos de 5 h.
4. **Tamanho que não sai do stop.** Perdas de 0,5 R a 2,2 R; um scalp a 71× pagou 42,6 USDT de comissões sobre +14 de bruto.

**Contrafactual** (as mesmas 14 entradas com hora conhecida, 20 USDT de risco cada):

| Regra | Total | Alavancagem mediana |
|---|---|---|
| Real | −12,7 R | 3,5–5× |
| Stop 1× ATR de 1 h, alvo 2 R | −5,7 R | 1,7× |
| Stop 2× ATR de 1 h, alvo 2 R | +3,0 R | 0,9× |
| Stop 3× ATR de 1 h, alvo 2 R | +1,3 R | 0,6× |

- **Controlo:** entradas aleatórias com as mesmas regras perdem −0,06 a −0,18 R por trade. +0,2 R/trade em 14 trades não se distingue do acaso (erro padrão ~0,4 R).
- **Conclusão:** a mecânica (tamanho pelo stop, parcial, sem reentrada) corta as perdas com certeza. Não há prova de que as entradas tenham edge.

**Alavancagem:**
- Um stop que sobreviva ao ruído atual (1–2× ATR de 1 h ≈ 1–2%), com 20 USDT de risco, dá uma posição de 1000–2000 USDT, isto é, 1–2× sobre 1000.
- 20× só cabe num stop de ~0,1%, que é ~0,1× ATR: ruído puro.

**Estado a 23/12, 11:50 UTC (gestor de risco):**
- A semana está em bloqueio (−7,9 R; o limite é −6 R).
- O APT long continua **sem stop** e aumentou de ~4800 para ~6500 USDT de posição.
- A posição esteve +184 USDT a 22/12 às 22 h e agora está −20 USDT. O lucro em aberto foi devolvido outra vez.

## 6. Gestor de risco e disciplina (em produção desde 22/12)

- **O que é:** função `am-risk`, a correr a cada 5 min sobre a conta principal da Bybit. Só lê; não abre nem fecha ordens.
- **Regras por defeito** (`am_settings.risk_rules`):

  | Regra | Valor |
  |---|---|
  | Risco por trade | 20 USDT (1 R) |
  | Perda máxima no dia | −3 R |
  | Perda máxima na semana | −6 R |
  | Trades por dia | ≤ 6 |
  | Posições abertas | ≤ 2 |
  | Pausa | 60 min depois de 2 perdas seguidas |
  | Avisos | posição sem stop; risco até ao stop acima de 1,1 R |

- **Lab:**
  - cartão com o estado, as posições e os trades reais dos últimos 30 dias em R;
  - calculadora de posição: o tamanho sai do stop, com comissões.
- **Limitações:**
  - avisa, mas não impede;
  - o R de um trade fechado é aproximado (PnL ÷ 20), porque a Bybit não guarda o stop original;
  - as notificações no telemóvel ainda não estão ativas (nenhum dispositivo subscrito).

## 7. O que eu (Claude) concluo, e onde posso estar errado

**Conclusões:**
1. **Com o que testámos, não há edge intradiário no BTC** (nem nas 20 moedas): velas, níveis, fluxo agressor de 1 min, OI, funding, rácios long/short e macro. Quatro métodos independentes dão bruto ≈ 0.
2. **O ganho mais certo e imediato é comportamental:**
   - limitar cada perda a 1 R;
   - tirar parciais;
   - não reentrar;
   - usar ordens limite.
   Isto transforma −284 USDT/mês em algo próximo de zero. Não cria lucro.
3. **A meta de 1500–2500 €/mês com 1000 € de margem** exige ~75–125 R/mês a 20 USDT por R, ou seja +150–250% ao mês. Nenhuma estratégia testada se aproxima disto. Com edge realista (+0,1–0,2 R/trade), seriam precisos centenas de trades por mês sem perder disciplina, ou muito mais capital.
4. **As carteiras semanais (momentum, tendência)** são o único sítio onde houve bruto positivo consistente. Mas o momentum falhou o período trancado, e 6 meses de paper não chegam para distinguir edge de sorte.

**Pontos cegos possíveis:**
- **Dados:** só testámos com velas e agregados da Binance como substituto da Bybit. Livro de ordens, liquidações tick a tick, opções (gamma, skew) e fluxo on-chain nunca entraram.
- **Simulação conservadora:** stop antes do alvo dentro da vela e execução só quando o preço passa o limite. Pode subestimar um pouco as estratégias com ordem limite, mas não explica um bruto de zero.
- **Desenho do utilizador:** os níveis foram definidos por regras (pivôs, máximos e mínimos de dia e semana). Um humano pode ler níveis de outra forma (volume profile, VWAP ancorado, liquidez visível no livro), e isso não foi testado.
- **Saída por exaustão:** o utilizador pediu-a e nunca foi testada. Talvez o edge esteja na saída e não na entrada. Os trades reais sugerem que as maiores perdas de oportunidade foram saídas.
- **Horizonte:** não foram testados horizontes de 1–5 dias no BTC sozinho, com níveis diários e semanais e stops largos.

## 8. Perguntas concretas para quem ler isto

1. **Método:** há algum erro nos testes da secção 4 que possa esconder edge? Por exemplo: custos, ordem dentro da vela, níveis mal definidos, validação demasiado exigente, ou poucos dados para o ML.
2. **Literatura:** que evidência publicada e replicada existe de edge intradiário no BTC depois de custos de retalho (0,04–0,11% ida e volta)? Com que fonte de informação: livro de ordens, liquidações, funding, opções, on-chain?
3. **Stops estruturais:** dado que um nível no BTC tem ~0,5% de largura e o ATR de 1 h anda em ~0,9%, qual é a forma defensável de pôr um stop "apertado mas fora do ruído"? Há trabalho sobre stops baseados em volatilidade face a stops estruturais?
4. **Saída:** que regras de saída (parciais, trailing, exaustão por volume, divergência ou fluxo) têm evidência de melhorar o resultado de entradas sem edge? Ou isso é ilusão estatística?
5. **Meta e capital:** com 1000 € e risco de 2% por trade, que rendimento mensal é realista para um sistema com edge provado? Como deve o utilizador recalibrar a expectativa?
6. **Paper trading:** que critério estatístico usar em junho de 2027 para decidir entre edge e sorte nas carteiras semanais (deflated Sharpe, teste contra a distribuição do backtest, outro)?
7. **Disciplina:** um gestor que só avisa chega? Deve passar a impedir, por exemplo retirando a permissão de abrir ordens à chave durante o bloqueio? Que evidência há sobre limites rígidos em traders de retalho?
8. **O que farias a seguir, por ordem,** com 1000 € de margem, só BTC, e a regra de que nada vai a dinheiro real sem pré-registo, backtest, período trancado e paper?

## 9. Onde está tudo (repositório `djore4/Trade`, branch `main`)

| Assunto | Ficheiro |
|---|---|
| Conhecimento acumulado e registo de decisões | `docs/cryptoscan-conhecimento.md` |
| Estado anterior (21/12) | `docs/estado-atual-2026-12-21.md` |
| Pré-registos | `docs/preregisto-*.md`, `docs/estudo-eventos-catalogo.md`, `docs/estudo-niveis-btc.md`, `docs/estudo-confirmacao-btc.md` |
| Relatórios | `docs/backtest-*.md`, `backtest/out/*.md` (eventos, ML v1, níveis v2, confirmação v3) |
| Análise dos trades reais | `docs/analise-trades-2026-12-22.md` e `.png` |
| Gestor de risco | `supabase/functions/am-risk/`, `supabase/functions/_shared/risk.ts` (+ testes) |
| Lab (interface) | `lib/bot.js`, testes em `tests/bot.test.js` |
| Laboratório Python (ML e BTC) | `backtest/ml/`, `backtest/levels/` |

Testes: `node --test tests/*.test.js` (71), `deno test -A supabase/functions/_shared/` (31) e
`python3 -I backtest/levels/test_engine.py` (11). Todos passam.
