# Acesso e segurança

Uso pessoal. Todas as Edge Functions do Asset Manager exigem o header `x-am-secret`
(= secret `AM_SECRET`). **Sem `AM_SECRET` configurado, recusam tudo (503).** A publishable key
está no JS público e não autentica nada. Código em `supabase/functions/_shared/auth.ts`.

O projeto Supabase é partilhado com outras apps (demos/viaturas, prospec, sf-*, admin-users…).
Essas funções e tabelas **não foram tocadas** — rever à parte.

## Ordem de ativação (segura — nada deixa de funcionar a meio)
1. Gerar o segredo: `openssl rand -base64 32`.
2. Supabase → Edge Functions → Secrets: `AM_SECRET=<segredo>`.
3. SQL editor: `select vault.create_secret('<segredo>', 'am_secret');`
4. Aplicar `migrations/20261115_am_secret_cron.sql` (os crons passam a enviar o header).
5. Deploy das funções (todas as de `supabase/functions/*`, incl. `trade-advisor`, que agora vive no repo).
   Manter as flags de JWT atuais (`--no-verify-jwt` nas que já o têm).
6. Publicar o front-end; no 1.º acesso a app pede o código (fica em localStorage do dispositivo).

## Rotação
Mudar `AM_SECRET` (secret + vault: `select vault.update_secret(id, '<novo>', 'am_secret')`) e voltar a
introduzir o código nos dispositivos (a app pede-o sozinha ao receber 401).

## Limitações conhecidas
- Segredo único e estático: sem expiração nem revogação por dispositivo. Aceitável para uso pessoal.
- CORS continua `*` (o controlo é o segredo, não a origem).
- "Modo demonstração" é só visual; os dados chegam em claro ao dispositivo autenticado.

---

# Análise (desempenho real, diário, risco, briefing)

Código novo: `lib/perf.js` (cálculo puro, testado: `node --test tests/perf.test.js`),
migração `supabase/migrations/20261116_am_analytics.sql`, funções `am-data`, `am-journal`,
`am-brief`, `get-etf-holdings` e o separador **Análise** na app.

## Ativação (depois da segurança acima)
1. Aplicar `20261116_am_analytics.sql` (cria tabelas e 4 crons: snapshot 4/4h, fluxos diário, diário horário, briefing 07:30 UTC).
2. Deploy: `am-data`, `am-journal`, `am-brief`, `get-etf-holdings` (e o resto, que mudou por causa do `AM_SECRET`).
3. Secrets opcionais: `BRIEF_MODEL` (por defeito `claude-sonnet-5-5`). `ANTHROPIC_API_KEY` já é usada pela `trade-advisor`.
4. Na app → Análise → Desempenho: **Registar agora**, depois **Importar depósitos/levantamentos**; em Diário: **Importar 1 ano**.

## O que NÃO está validado contra dados reais (ninguém testou com as tuas contas)
- Formato das respostas da Bybit (`closed-pnl`, registos de depósito/levantamento) e da T212 (`transactions`, `dividends`): escrito pela documentação; se algum campo diferir, a importação devolve avisos em vez de gravar lixo.
- `closedPnl` da Bybit: confirmar se já desconta comissões (a app mostra as comissões à parte, sem as subtrair de novo).
- Look-through de ETFs: depende de um endpoint não oficial do Yahoo; pode falhar (a app mostra "indisponível").
- Depósitos feitos com cartão/P2P não aparecem nos registos da Bybit: adiciona-os como fluxo manual, senão contam como lucro.

## Decisões deliberadas
- Sem histórico reconstruído: a curva real começa no 1.º snapshot. Um passado inventado seria pior do que nenhum.
- O snapshot **recusa gravar** se uma fonte falhar (evita quedas falsas no gráfico).
- Retorno por Modified Dietz encadeado, não TWR "puro" (precisaria do valor exato no instante de cada fluxo).

## Regra de ouro ao ativar a guarda função a função
O front-end só envia `x-am-secret` às funções listadas em `GUARDED` (`index.html`). As versões antigas não o têm
nos headers CORS permitidos, por isso o browser **bloqueia o pedido real** se o header for enviado.
Ao redeployar uma função com a guarda, acrescenta o nome dela a `GUARDED` **no mesmo PR/merge**.
(Bug real de 15/11/2026: o front-end enviou o header a todas as funções antes de estas serem redeployadas e a app
deixou de carregar dados. Os testes com `page.route` não o apanham — o Playwright responde sozinho ao preflight.)

---

# Estado real da ativação (15/11/2026) e lições dos dados reais

- O código de acesso vive no **Vault** (`am_secret`); as funções leem-no via `public.am_secret()` (só `service_role`).
  O secret `AM_SECRET` do painel passou a opcional (tem prioridade se existir). Rotação: `select vault.update_secret(id, '<novo>', 'am_secret')`
  (cache de 60 s nas funções) e voltar a escrever o código na app.
- Funções novas em produção: `am-data`, `am-journal`, `am-brief`, `get-etf-holdings`. As funções antigas continuam SEM guarda
  (ver "Regra de ouro" acima: só se ativa função a função, no mesmo merge que a põe em `GUARDED`).
- **Bybit bloqueia por país** (CloudFront 403 "block access from your country"). As funções correm na região mais próxima de
  quem invoca; de fora da UE o teste falha com `{ error:The Amazon CloudFront ... }` (que parece um erro de JSON). Para testar à mão:
  `curl -H "x-region: eu-west-3" ...`.
- **`closed-pnl` da Bybit**: `closedPnl` já vem líquido de comissões. `createdTime` é a criação da ORDEM DE FECHO (41% das
  operações reais têm <1 s entre "abertura" e fecho): NÃO é a abertura da posição. Por isso não há métricas de duração nem
  "revanche"; hora/dia no diário são do fecho. Para a hora real de abertura seria preciso reconstruir pelas execuções (`/v5/execution/list`).
- **Crédito Anthropic**: sem saldo na conta da API, `am-brief` e `trade-advisor` (chat) falham com "credit balance is too low".

## Migração sem avaria (16/11/2026)
O código segue em TODAS as chamadas no header `x-client-info: am:<código>` (já permitido no CORS de qualquer versão de função);
as funções novas aceitam também `x-am-secret`. Assim a interface pode ser publicada ANTES de fechar as funções antigas, e cada
função pode ser fechada em separado sem janela de avaria: sem código guardado a app recebe 401, pede-o uma vez e repete.

---

# Estado das guardas em produção (16/11/2026)

**Fechadas e verificadas com chamadas reais** (sem código → 401, código errado → 401, com código → resposta igual à de antes):
`get-bybit-wallet`, `get-bybit-positions`, `get-bybit-earn`, `get-t212-portfolio`, `am-ppr`, `am-alerts`, `am-alerts-check`, `trade-advisor`,
`cs-state`, `cs-confirm`, `cs-exec`, `cs-order`, `cs-log`, `cs-stats`, `cs-subscribe`, `cs-settle`, `cs-vol-settle`, `cs-vol-scan`,
`get-candles`, `get-news`, `get-stock-history`, `get-liq-map`, mais as 4 novas (`am-data`, `am-journal`, `am-brief`, `get-etf-holdings`).
Os crons (`am-alerts-check`, `cs-settle`, `cs-vol-settle`, `cs-vol-scan`) enviam o código do Vault e continuam a responder 200.
`get-t212-portfolio` continua acessível por dentro (snapshot) via service role.

**Ainda SEM guarda em produção** (o código do repo já a tem; falta só o deploy, que precisa dos ficheiros `_shared/cs-engine.ts` / `engine.ts`):
`cs-bot` (parado: killswitch ligado, sem cron) e `validate-signal` (a app não o usa; só gasta quota).

Funções só existentes em produção e nunca auditadas (não são do Asset Manager): `btc-*`, `cs-diag`, `foto-preview`, `super-service`,
`ficha-extrair`, `importar-extrair`, `sync-matriculas`, `admin-users`, `sf-*`, `prospec-*`.

**Como fechar mais uma função** (zero avaria): o front-end já envia o código a todas; basta redeployar a função com `guard()` e
`'x-client-info'` no CORS, e confirmar com `curl -H "x-region: eu-west-3"` (sem código/errado = 401, com código = 200).

---

# Início da análise (16/11/2026)
`am_settings.analysis_start` (hoje 10/12/2024, criação da posição APTUSDT aberta) define o primeiro instante que a Análise conta.
`am-data` (list, flows_sync, income) e `am-journal` (sync, list) cortam aí, também nos crons; `settings_set` apaga o anterior
(fluxos, operações, snapshots; continua na Bybit/T212 e volta com "Importar" se a data recuar). Alterável na app (Análise → "Alterar início").
Nota: `createdTime` da posição (Bybit) é a criação da posição atual, que já foi aumentada/reduzida muitas vezes desde então.

---

# Trade atual (16/11/2026)
`am-trade` descobre o início do trade atual (último instante em que a posição esteve a zero, percorrendo as execuções do fim para o princípio) e
reconstrói resultado, comissões, funding, risco e a curva hora a hora. O `createdTime` da posição (Bybit) NÃO serve: o registo mantém-se mesmo
quando a posição vai a zero (APTUSDT: 10/12/2024, mas o trade atual começou a 29/10/2026 07:44). `am_settings.analysis_start` segue o início do
trade; se o trade mudar, a app mostra um aviso com o botão "Usar o início deste trade" (que apaga o anterior). A Análise passa a ser: Trade atual
(resultado, evolução, risco, fluxos), Diário (operações fechadas desde o início) e Exposição.

---

# Diário de bordo APT (28/11/2026)
`am-diary` (com `guard()`, em `GUARDED` no front-end) reconstrói o trade atual com a mesma regra do `am-trade` e devolve um resumo por dia
(dia civil de Lisboa): OHLC do APT, BTC do dia, execuções agrupadas por ordem, posição/preço médio no fim do dia, funding e resultado
(acumulado e do dia) com as velas horárias. Cada dia completo é narrado uma vez pelo Claude (`ANTHROPIC_API_KEY`; modelo `DIARY_MODEL` →
`BRIEF_MODEL` → `claude-sonnet-5-5`) e fica em `am_diary` (chave símbolo + início do trade + dia; RLS fechado). O dia em curso não é narrado
(o browser escreve um texto automático). Notícias → "Diário APT".
Início do trade (`am-trade` e `am-diary`): procura até 2 anos para trás (limite do histórico de execuções da Bybit); se a Bybit
falhar a meio da procura, para e avisa em vez de assumir um início errado. A curva horária do `am-trade` é paginada (antes cortava aos ~41 dias).

---

# Limpeza de código (08/12/2026)
Removido do repositório por não ter nenhum chamador (nem a app, nem crons, nem outras funções):
`am-trade` (era do antigo separador Análise; o `am-diary` tem a sua própria reconstrução do trade), `get-etf-holdings`
(look-through da Análise), `get-bybit-earn`, `validate-signal` e `diag_bybit.html`. **Continuam implementadas na Supabase**:
apagá-las no painel (Edge Functions) para deixarem de estar expostas e de gastar quota.
O separador **Análise** descrito acima já não existe na app; do seu backend continuam vivos `am-data` (fluxos/capital,
`funding`, snapshot 4/4 h) e o cron `am-journal-hourly` (alimenta `am_trades`, que o `am-brief` lê). As ações
`flow_add`, `flow_del`, `income`, `settings_get`/`settings_set` (am-data) e `list`/`tag`/`thesis_*` (am-journal) já não têm chamador.
