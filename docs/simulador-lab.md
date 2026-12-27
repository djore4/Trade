# Simulador de entradas do Lab — 2.ª fase

O separador Lab tem agora só o simulador de entradas, com o analista IA. O analista está descrito em `docs/analista-ia.md`.
Esta fase acrescenta seis ferramentas. Antes de revelar, todas usam só dados até ao momento da decisão.

## O ecrã em 3 passos

A primeira versão punha todas as ferramentas à vista ao mesmo tempo, e o ecrã ficava difícil de usar. Agora é um fluxo guiado:

1. **Ler.** Aparecem o gráfico, os níveis automáticos e uma linha com a taxa de base dos momentos parecidos. Podes esperar velas ou pedir a leitura da IA. A leitura é opcional porque custa dinheiro e porque, se a vires, o duelo deixa de fazer sentido.
2. **Marcar.** Marcas a entrada (uma ordem limite, por defeito), o stop e o alvo, por esta ordem, com toques no gráfico. Também podes usar a ferramenta de posição (**↗ Long** / **↘ Short**) e arrastar as linhas. O lado sai do stop: abaixo da entrada é long, acima é short. Os detalhes estão em "Entrada definida por ti, linhas arrastáveis e desenho", no fim. A alavancagem está à vista por baixo do gráfico.
3. **Simular** (antes "Jogar"). Escolhes entre vela a vela, resultado já e contra a IA.

Pormenores:
- O resto (níveis desenhados, perfil de volume, OI e funding, zona de entrada, ao vivo, imagem externa, às cegas) está em "Mais ferramentas", fechado por defeito.
- Quando o trade acaba, o resultado **fica guardado sozinho**. Se só se guardassem os trades bons, as estatísticas ficavam enviesadas. Um exemplo errado apaga-se na lista.
- Corrigido: na gestão vela a vela, o exemplo guardava como momento da decisão o fim da gestão, e não o início.

## 1. Gestão vela a vela

O botão é **Entrar e gerir vela a vela**. O trade abre com o plano marcado e tu avanças as velas. O gráfico é sempre o de 15m.

O que podes fazer durante o trade:
- **Mover stop**: tocas no botão e depois no gráfico. O stop não pode passar para o outro lado do preço atual.
- **Stop à entrada**.
- **Fechar 50%**.
- **Fechar tudo**.
- **Cancelar a ordem**, se for uma limite ainda por executar.

Antes de cada decisão escolhes o porquê: exaustão, volume, rejeição, divergência, nível atingido, proteger lucro ou outro.

Regras:
- Cada decisão vale a partir da abertura da vela de 5 min seguinte . Não há decisões com o preço já visto.
- Ao fim de 5 dias o trade fecha por tempo.
- O resultado é calculado por `AMX.resolve(..., { actions })` em `lib/sim.js`. Na mesma vela, o stop conta primeiro; os custos são os de sempre e uma saída manual é a mercado.
- No fim aparece o contrafactual: o mesmo plano sem gestão. Também aparece quanto a gestão valeu ou custou, em R.
- Guarda-se em `cs_examples.extra.mgmt`: as decisões com hora e porquê, e o resultado do plano sem gestão.

## 2. Zona de entrada

Marcas uma zona no gráfico de contexto (4h ou 1h) com **Limite 1** e **Limite 2**. Depois carregas em **⏩ Avançar até à zona**.

O que acontece:
- O simulador percorre as velas de 3 min até ao primeiro toque na zona, até cerca de 8 dias.
- O gráfico de 15m avança até ao fecho da vela em que o preço tocou na zona (o toque procura-se em velas de 3 min), com o futuro ainda escondido. Até 27 dez 2026 passava para 3m.
- Se o preço não chegar à zona, aparece uma mensagem. Isso revela um pouco do futuro (que uma limite ali não executava).
- Guarda-se em `extra.zoom`: o tempo gráfico de origem, o momento da marcação, a zona, o momento do toque e as horas de espera.

Os momentos ao acaso ficam agora até 10 de maio de 2026. Assim, o zoom (até 8 dias) mais a resolução (até 10 dias) acabam antes de 1 de junho. O período de junho a novembro de 2026 continua limpo.

## 3. Níveis

- **+ Nível**: tocas e depois tocas no gráfico. O nível fica marcado como S ou R conforme está abaixo ou acima do último fecho.
- **Níveis auto**: máximos e mínimos locais com 3 velas de cada lado, nas últimas 300 velas. São agrupados a 0,5 ATR da média do grupo. Ficam os 6 com mais toques. A função é `AMX.autoLevels`.
- O Lab diz quantos dos teus níveis coincidem com um automático, a menos de 0,3 ATR (`AMX.matchLevels`).
- **Perfil de volume**: o volume por preço da parte visível do gráfico (`AMX.volProfile`), com o POC e a zona de valor de 70%.
- Guarda-se em `extra.levels`, `extra.auto_levels` e `extra.vp`.

## 4. Open interest, funding e liquidações

**OI e funding** abre um painel por baixo do RSI. Os dados vêm de `get-candles`:
- `kind=oi`: `/v5/market/open-interest` da Bybit, com páginas de 200 e até 1000 pontos.
- `kind=funding`: `/v5/market/funding/history`.

Detalhes:
- Só são pedidos dados até ao momento da decisão.
- Às cegas, o OI aparece em índice (último valor = 100), para a escala não denunciar a moeda.
- **Rasto de liquidações** (`AMX.liqProxy`): marca as velas com corpo de pelo menos 1 ATR e queda do OI de pelo menos 2,5 desvios-padrão das variações recentes. Vela vermelha marca longs liquidados; verde marca shorts. Não é o dado real de liquidações: é o rasto que elas deixam no OI.
- **Não foi testado com dados reais.** A API da Bybit está bloqueada a partir do ambiente de desenvolvimento, e a regra é não a contornar. O código segue o mesmo endpoint que o `get-liq-map` já usa em produção.
- Ainda não se sabe até onde vai o histórico de OI de 5 min na Bybit. Se não houver dados, o painel diz isso.

## 5. Duelo: tu, a IA e o acaso

O botão é **⚔️ Duelo com a IA**. Com o teu plano marcado, a IA analisa o mesmo gráfico às cegas.

O que acontece:
- O teu plano fica registado em `cs_ai_calls.user_plan` antes de se saber o resultado. O modelo não o vê.
- O acaso usa o teu stop e os teus alvos, em múltiplos de R, entrando a mercado. A referência é a média do long e do short (`AMX.randomBench`).
- Os três são resolvidos nas mesmas 12 h, em velas de 5 min, com fecho a mercado às 12 h (era o horizonte até 26/12/2026; o duelo saiu nesse dia).
- Guarda-se em `extra.duel`, que inclui o id da análise da IA.
- Precisa de créditos na API da Anthropic. Hoje a conta não tem créditos, por isso o duelo falha até serem carregados.

## 6. Situações parecidas

**🔎 Situações parecidas** calcula 8 características do gráfico no momento da decisão (`AMX.features`):
- RSI do 1h e do 4h;
- retorno a 24 h e a 7 dias, em ATR;
- posição no intervalo das últimas 20 velas de 4h;
- volume da última vela de 4h face à mediana;
- volatilidade face aos últimos 30 dias;
- divergência no 4h.

Depois procura os 200 momentos mais parecidos numa base de cerca de 120 mil. A base cobre 30 moedas, em cada fecho de 4h às 00, 08 e 16 UTC, de dez/2021 a mai/2026 (mais o aquecimento dos indicadores).

Como funciona:
- A base é `data/similar.bin.gz`, com 3 MB. É gerada por `backtest/similar_build.py` a partir das velas de 1 min da Binance (data.binance.vision).
- A conta em Python é a mesma do browser. A diferença foi verificada em 4 momentos ao acaso e é menor do que 0,01.
- Ficam de fora os momentos a menos de 48 h da decisão (em todas as moedas) e os da mesma moeda a menos de 10 dias.
- Mostra a distribuição alta, lateral e baixa a 4 h (±0,6 ATR do 1h) face às frequências gerais (28 / 44 / 28). Até 26/12/2026 era a 12 h (±1 ATR, 29 / 41 / 30); a base foi refeita a 4 h (cabeçalho `h: 4`).
- Mostra também o teu plano aplicado aos 200 momentos: stop e alvo 1 em ATR, arredondados à grelha 0,5 / 1 / 1,5 / 2 / 3 / 4 ATR, com custos (`AMX.simPlanStats`). Ao lado aparece a mesma geometria com o sentido ao calhas.

**Leitura honesta** (`backtest/similar_check.py`, 3000 momentos de teste):

| Exclusão | Skill de Brier | Direção dos vizinhos (ATR) |
|---|---|---|
| só a mesma moeda, ±10 dias | +2,1% ± 0,7% | +0,22 ± 0,09 |
| também todas as moedas, ±48 h | +0,07% ± 0,7% | +0,03 ± 0,09 |

Refeito a 4 h (26/12/2026): só a mesma moeda +1,1% ± 0,6% e +0,13 ± 0,05 ATR; também todas as moedas ±48 h **−0,6% ± 0,6%** (1 erro-padrão) e +0,02 ± 0,05 ATR.

O primeiro número parecia edge, mas era contaminação: as moedas mexem juntas, por isso um vizinho de outra moeda no mesmo dia já "sabe" o resultado. Sem essa sobreposição, estas 8 características não preveem a direção, nem a 12 h nem a 4 h.

A ferramenta serve como taxa de base: o que costuma acontecer a esta geometria neste tipo de mercado. Não é um sinal.

## O que fica registado (desde 26 dez 2026)

Os primeiros 12 trades tinham zero etiquetas, zero notas e zero decisões de gestão, e só ficava registado quando havia trade. Isso dava dois problemas: não se sabia porquê cada entrada foi escolhida, e não se sabia se "não entrar" foi boa decisão. Mudou o seguinte:

- **O porquê era obrigatório** (de 26 a 27 dez 2026): "Jogar →" só ficava ativo depois de escolheres uma razão. Saiu: a ferramenta passou a lê-lo do plano (ver "O porquê deixa de ser perguntado"). As notas livres continuam opcionais, em "Detalhes", e "Usar este plano" da IA continua a marcar "plano da IA".
- **Os gráficos que deixas sem trade ficam gravados** na tabela `cs_skips`, com a fase em que saíste (`ler`, `marcar` ou `pronto`), o que já tinhas marcado, as velas que esperaste, o tempo que lá estiveste e a análise da IA, se a pediste. Dá para ver mais tarde o que aconteceu a seguir e se passar à frente foi boa decisão.
- **Um trade abandonado a meio da gestão vela a vela conta.** Fica em `cs_examples` com `extra.mode = 'abandonado'`: as decisões que tomaste valem e o resto do plano corre sozinho até ao fim. Sem isto, sair dos trades que corriam mal limpava as estatísticas.
- **A leitura da IA é pontuada mesmo que jogues o teu trade.** Antes só era pontuada quando revelavas a IA ou quando voltavas ao Lab. Agora é pontuada logo, e o teu exemplo guarda `extra.ai_id` para se comparar o teu trade com o dela no mesmo gráfico.
- Reabrir uma análise antiga da IA não conta como gráfico passado à frente (é uma revisita, não uma decisão nova).

## Horizonte de 4 h (desde 26 dez 2026)

O analista IA e a comparação passaram de 12 h para **4 h**, o horizonte dos trades intradiários do utilizador:

- **Cenários:** alta se o fecho às 4 h ≥ preço + 0,6 × ATR14(1h), baixa se ≤ preço − 0,6 × ATR, lateral entre os dois. Frequências históricas **28 / 44 / 28**, medidas por `backtest/scen_calib.py`: 30 moedas, 44 mil momentos, 2021–mai/2026, estáveis entre as duas metades do período. O k de 0,6 foi escolhido para manter uma divisão parecida à de 12 h (com ±1 ATR a 4 h, a lateral seria 64%, e a IA ganharia pontos só por dizer "lateral").
- **Trade da IA:** fecha à força às 4 h; uma entrada limite vale no máximo 3 h.
- **O servidor (`cs-vision`) fixa os limiares** a partir do ATR (`thr = { up, dn, atr1h, h: 4, k: 0.6 }`), mesmo que um cliente antigo mande outros.
- **As análises antigas** (sem `thr.h`) continuam a ser pontuadas e mostradas a 12 h, com a base de 12 h, numa linha à parte ("Antigas, a 12 h"). Não se misturam com as de 4 h.

## Tu contra as IAs (desde 26 dez 2026)

Cada trade que jogas (resultado já ou vela a vela) manda o mesmo gráfico ao Sonnet 5.6 e ao Haiku 5.5, em paralelo. **O Opus 5.6 só entra quando o pedes** no passo 3 ("+ Opus neste trade"), antes de veres o resultado. A caixa volta a desligado em cada gráfico novo. Escolher antes do resultado evita o enviesamento de só pedir o Opus nos gráficos que correram mal.

- **O que recebem:** a imagem do gráfico e as velas de 4h, 1h, 15m e 5m no momento da tua decisão, às cegas (moeda, data e escala escondidas). A imagem é tirada antes de o futuro aparecer. Os modelos **não veem o teu plano**; ele fica registado com cada análise (`user_plan`, com `trio_key`) antes de se saber o resultado.
- **Mesmo horizonte:** cada IA é avaliada nas 4 h seguintes (fecho a mercado às 4 h). O teu plano também é resolvido nessas mesmas 4 h (`outcome.user_h`; `user12` nas antigas), e o acaso com a tua geometria serve de base. Se a app fechar antes de a comparação pontuar, a lista pontua-a depois, também com o teu plano. O teu resultado real (até 5 dias, com a tua gestão) aparece à parte.
- **O trade só abre depois de as IAs responderem** (desde 27 dez 2026). Com a comparação ligada, "Ver o resultado já" e "Vela a vela" ficam à espera das leituras (30 a 90 s; o Opus pode levar até 2 min), com o estado de cada modelo e os segundos. Se um modelo falhar, o trade abre na mesma. Antes, se avançasses depressa, o pedido podia não chegar e o gráfico ficava sem comparação.
- **Sem influência na gestão:** as respostas só aparecem quando o teu trade acaba. Durante o vela a vela vês só o estado ("a ler", ✓, falhou).
- **Comparação limpa:** se pediste a leitura de uma IA no passo 1, o gráfico é comparado na mesma, mas fica fora do resumo (`seen_ai`), porque já não decidiste sozinho.
- **"Se fosse obrigada a entrar"** (desde 27 dez 2026). Quando uma IA diz "sem trade", o registo oficial continua a ser esse (0 R). Mas o `cs-vision` pede também o trade que faria se tivesse de entrar (`se_forcado` no esquema, `analysis.forcado` gravado; é o próprio trade quando há trade). É pontuado à parte (`outcome.forced`) e aparece no cartão e no resumo ("obrigada a entrar"). Serve para ter dados quando a IA se abstém, sem contaminar a métrica principal. Limite: um trade forçado mede a leitura da IA num gráfico que ela própria achou mau. Não é a mesma coisa que um trade escolhido, e não se mistura com ele.
- **Resumo** (em "Os teus exemplos", desde 27 dez 2026): o teu resultado real, o teu plano fechado às 4 h e, por modelo, o R médio, a diferença emparelhada **IA − tu** nos mesmos gráficos (± 2 erros-padrão; `*` quando a diferença é maior do que o erro) e o skill dos cenários. "Sem trade" conta 0 R. A conta está em `AMX.trioSummary` (lib/sim.js), com teste.
- **Custo:** ≈ 0,07 $ por trade com o Sonnet e o Haiku (≈ 0,06 + 0,004), mais ≈ 0,13 $ quando pedes o Opus. Desliga-se no passo 3, com "comparar com as IAs"; a escolha fica guardada.
- O botão "⚔️ Contra a IA" (duelo com 1 modelo) saiu: a comparação com as IAs substitui-o. Os duelos antigos continuam a aparecer nos exemplos.

Cada exemplo da lista mostra também, na mesma linha, o R de cada IA nesse gráfico (e o "obrigada" quando disse sem trade), a alavancagem e a % da margem.

## Alavancagem (desde 27 dez 2026)

Está à vista no passo 2, com botões 5×, 10×, 20× e 25× e um campo para outra (1 a 100). A escolha fica guardada e aparece no passo 3, no resultado e em cada exemplo. Com o stop para lá do preço de liquidação, o plano não avança.

- **"Ao calhas":** a ferramenta sorteia 5, 10, 20 ou 25× em cada gráfico e não deixa mudar (`extra.lev_mode = 'calhas'`). Serve para a alavancagem ser a única coisa que varia. Se a escolheres tu, a alavancagem fica misturada com a tua confiança no gráfico e a comparação não diz nada.
- **O que se mede:** em R a alavancagem não muda nada (o R é o resultado a dividir pelo risco até ao stop). Muda a % da margem e a distância à liquidação. A pergunta útil é se marcas o stop de outra maneira quando a alavancagem sobe. Por isso, "Os teus exemplos" mostra, por alavancagem, o n.º de trades, o stop médio (% do preço), o R médio e a % da margem.
- Precisa de umas dezenas de trades em cada nível para se ler alguma coisa.

## As IAs acertam? (antes "Calibração do analista IA")

Cada leitura dá três probabilidades para as 4 h seguintes: alta (fecho acima de preço + 0,6 ATR do 1h), baixa (abaixo de preço − 0,6 ATR) e lateral (entre os dois). Também propõe um trade, ou nenhum. A secção mostra, por modelo:

- **Acertou:** em quantas leituras o cenário mais provável foi o que aconteceu, contra 44% de dizer sempre "lateral".
- **Probabilidades:** quanto o erro das probabilidades (índice de Brier) é menor do que o de repetir sempre as médias 28/44/28. +10% = 10% menos erro; 0% = não sabe mais do que as médias. O ± é a margem de erro: com o intervalo a apanhar o 0, não há prova de que saiba alguma coisa. Ao lado, um veredicto em palavras.
- **Trades:** o R médio dos trades que propôs e entraram, com custos, fechados às 4 h.

**Quanto é preciso para concluir:** a diferença entre modelos, ou entre ti e um modelo, só se lê com uns 50 gráficos ou mais. O Opus só é comparado nos gráficos em que o pediste, por isso vai ter menos. Com 3 modelos há 3 comparações; uma delas pode parecer significativa por acaso. Uma diferença só conta se se mantiver nos 50 gráficos seguintes.

## O porquê deixa de ser perguntado (desde 27 dez 2026)

O "Porquê? toca em pelo menos uma razão" saiu. Obrigava a escolher, e a escolha mais frequente era "outro", que não diz nada. Agora a ferramenta lê o plano e o gráfico no momento da decisão (`AMX.planContext`, com teste) e mostra no passo 2 "O que a ferramenta lê no teu plano":

- tendência do tempo gráfico (EMA 20 contra EMA 50 e preço contra EMA 50) e se o trade vai a favor ou contra;
- se há um suporte (num long) ou resistência (num short) até 1 ATR da entrada, e se o stop está atrás dele;
- distância do stop em ATR, RSI 14, volume das últimas 3 velas contra a mediana, pavio de rejeição na última vela.

Fica gravado em `tags` (o vocabulário antigo: tendência, suporte, resistência, sobrevenda/sobrecompra, volume alto, rejeição (pavio)) e os números em `extra.ctx`, com `extra.tags_auto = true`. Os exemplos antigos ficam com as etiquetas escolhidas à mão. Limite: só se lê o que se mede sem opinião; padrões como divergência ou quebra de estrutura não são inferidos.

## A app atualiza-se sozinha (desde 27 dez 2026)

Uma app aberta antes de uma publicação continuava a correr a versão antiga: foi assim que os primeiros "obrigada a entrar" ficaram por mostrar e por pontuar. Agora, ao passar para o gráfico seguinte, a app compara o seu código com o publicado (no máximo de 5 em 5 minutos) e, se mudou, recarrega (no máximo uma vez a cada 10 minutos). Os "obrigada a entrar" gravados mas não pontuados são pontuados pela lista (ação `forced` do `cs-vision`, que só acrescenta a pontuação a uma análise que disse "sem trade", tem o plano forçado gravado e ainda não o tem pontuado).

## Sempre 15m, mais histórico, gestão mais limpa (desde 27 dez 2026)

- **O gráfico é sempre de 15 minutos.** O seletor 1D/4h/1h/15m/5m/3m saiu. As IAs continuam a receber as velas de 4h, 1h, 15m e 5m em números. As análises antigas (feitas em 1h ou 4h) reabrem em 15m.
- **Histórico.** Cada gráfico traz cerca de 10 dias de 15m (1000 velas, antes 400). Ao chegar à esquerda, carrega mais 1000 velas para trás, até cerca de 200 dias. Um gráfico com menos de 3 dias de histórico é recusado e sorteia-se outro: era o que acontecia com moedas sorteadas pouco depois de começarem a negociar.
- **Gestão vela a vela.** Saíram o "Porquê? (opcional)" das decisões e o texto de ajuda. Com entrada a mercado, o bloco só aparece quando o trade abre; antes disso não há nada a decidir. Numa ordem limite fica só "Cancelar a ordem".
- **"Jogar" passou a "Simular".**

## Entrada definida por ti, linhas arrastáveis e desenho (desde 27 dez 2026)

- **Entrada limite por defeito.** O plano começa pela entrada: uma compra limite abaixo do preço ou uma venda limite acima dele. A ordem fica à espera até 4 h, como antes. Se o stop for tocado antes de a ordem executar, o trade não entra. A entrada a mercado (taker, na abertura da vela seguinte) continua disponível em Detalhes.
  - Uma entrada em rompimento, ou seja, uma ordem stop de compra acima do preço, ainda não é simulada.
- **Ferramenta de posição**, como a do TradingView. Há uma caixa vermelha da entrada ao stop e uma caixa verde da entrada ao alvo, ou duas, com o alvo 2. As caixas mostram as distâncias em % e o R:R.
  - **↗ Long** e **↘ Short** põem uma posição de partida para arrastares. A entrada fica no nível automático mais próximo e o stop atrás dele, a pelo menos 0,35 ATR e 0,32% de distância. O alvo fica a 2,5R. Estes valores não são uma recomendação: são só um ponto de partida.
  - A escala do gráfico passa a incluir a entrada, o stop e os alvos.
- **Tudo se arrasta:**
  - Até começares a simular: as linhas da entrada, do stop e dos alvos, os níveis horizontais e os pontos dos desenhos. Durante um arrasto, a escala e o gráfico ficam parados.
  - Na gestão vela a vela, depois da entrada: o stop. Largar a linha regista a decisão de mover o stop, que vale a partir da vela seguinte.
  - Depois do resultado, nada se mexe.
- **Desenho**, numa barra por cima do gráfico:
  - **Linha** (2 pontos, prolongada à direita a tracejado).
  - **Horizontal** (os níveis de antes).
  - **Fibonacci** (retração 0 a 1; o 0 fica no fim do movimento).
  - **Fib. tendência** (3 pontos: início do movimento, fim do movimento e ponto do recuo; níveis 0 a 2,618).
  - Desfazer, Apagar (toca no desenho) e Limpar.
  - Os pontos colam ao máximo, mínimo, abertura ou fecho da vela quando estão a menos de 10 px.
  - Os desenhos ficam gravados no exemplo, em `extra.drawings` (tipo e pontos com tempo e preço).

## O que mudou no backend

- A migração `20261227_cs_sim_extra.sql` acrescenta `cs_examples.extra` (jsonb) e `cs_ai_calls.user_plan` (jsonb).
- `cs-examples` guarda `extra`. O limite passou a ser 16 kB no resultado e 20 kB no extra, e o pedido é recusado se passar. Antes, o resultado era cortado a meio do JSON e o pedido falhava.
- `cs-vision` guarda `user_plan`, mas não o mostra ao modelo.
- `get-candles` passa a aceitar `kind=oi` e `kind=funding`.
- A migração `20261228_cs_skips.sql` cria `cs_skips` (só a service role lhe acede). `cs-examples` ganha a ação `skip`, e `list` devolve também `skips_n`.
- `cs-vision`: quando a conta Anthropic não tem saldo, o erro diz a que organização pertence a chave e onde carregar créditos.

## Layout e escala do gráfico (desde 27 dez 2026)

- **Desktop (≥ 980 px):** o gráfico fica à esquerda e ocupa a altura do ecrã até à barra de abas. Os passos (Ler / Marcar / Simular), o guia, o Esperar/Avançar, o plano, a gestão vela a vela, o resultado, a IA e o "Mais ferramentas" ficam num painel à direita (340 px) com scroll próprio. A página não precisa de scroll para usar o simulador.
- **Barra de desenho vertical**, colada ao lado esquerdo do gráfico, só com ícones: linha, nível, Fib, Fib de tendência, desfazer, apagar e limpar. A dica da ferramenta ativa aparece por cima do gráfico; **Esc** cancela. **Apagar** fica ativo até acertares num desenho (antes saía ao primeiro toque falhado).
- **Teclado:** → avança 1 vela e Shift+→ avança 5.
- **Telemóvel:** o gráfico vem primeiro, com cerca de 48 % da altura do ecrã, e os controlos vêm por baixo. Ao mudar de passo, a página volta ao gráfico.
- **Escala automática** (correção): o eixo usava sempre 2 casas decimais, por isso numa moeda a 0,004 as velas colapsavam numa linha. Agora:
  - as casas decimais seguem o preço (até 10);
  - uma vela anómala (pavio absurdo) é cortada da escala, que usa os percentis 1–99 dos corpos ± 4 amplitudes medianas;
  - um preço do plano muito longe das velas (por exemplo, um alvo arrastado para fora) já não esmaga o gráfico;
  - cada gráfico novo repõe a escala automática;
  - o botão **⤢ Escala** repõe a escala e fica destacado quando ela está fixa, porque mexeste no eixo;
  - velas com preço zero ou máximo abaixo do mínimo são descartadas.

## Vistas noutros tempos gráficos e ferramentas de desenho do TradingView (desde 27 dez 2026)

- **Seletor de tempo gráfico** no cabeçalho do gráfico: 1m, 3m, 5m, 15m, 30m, 1h, 4h, 1D e 1S. Teclado: ↑ para um tempo maior, ↓ para um menor.
  - A decisão continua em **15m**, marcada com um ponto no seletor. O plano, o Avançar (sempre em velas de 15m), a simulação, a gestão vela a vela e a imagem para a IA usam sempre o 15m. As outras vistas são só para ler.
  - **Sem espreitar o futuro:**
    - Tempos maiores: as velas fechadas vêm da Bybit até ao momento da decisão, e a vela em curso é montada com as velas de 15m já vistas. O último fecho é igual ao do 15m e muda quando avanças.
    - Tempos menores: só chegam velas fechadas até ao momento da decisão. Ao avançar, as velas em falta são pedidas.
  - Cada gráfico novo começa em 15m. Os tempos consultados ficam gravados em `tfs_seen`, para se ver que vistas usaste em cada decisão.
  - Os desenhos guardam o tempo e o preço, por isso um desenho feito no 4h aparece no 15m, no mesmo sítio.
  - O open interest e os níveis automáticos continuam calculados em 15m.
- **Ferramentas de desenho**, por grupos como no TradingView. O botão de cada grupo usa a última ferramenta escolhida e abre a lista das restantes.
  - **Linhas:** linha de tendência, raio, linha estendida, linha horizontal (nível), raio horizontal, linha vertical, seta.
  - **Canais:** canal paralelo (3 pontos), forquilha de Andrews.
  - **Fibonacci:** retração, extensão baseada em tendência, zonas temporais.
  - **Formas:** retângulo, elipse.
  - **Texto:** nota no gráfico.
  - **Medir:** régua com a variação de preço, a percentagem, o número de velas e a duração.
  - **Utilitários:** íman (liga e desliga a colagem ao máximo, mínimo, abertura ou fecho), esconder os desenhos, desfazer, apagar (um toque no desenho; dentro da caixa, no caso do texto) e limpar.
  - Os pontos arrastam-se e o **corpo de um desenho move-o inteiro**. No rato, o cursor mostra o que se pode agarrar.

## Painéis agregados: "Os teus exemplos" e "As IAs acertam?" (desde 27 dez 2026)

A lista linha a linha deixou de ser a vista principal; fica recolhida em "Todos os exemplos" / "Todas as leituras".

**Os teus exemplos**
- Números-chave: trades fechados, % positivos, R médio (± 2 erros-padrão), R total e soma da margem à alavancagem usada; curva do R acumulado pela ordem das decisões.
- "O que se destaca": `AMX.findings` compara cada grupo (com ≥ 3 trades) com o resto da mesma dimensão pela estatística t e mostra os 4 mais afastados, um por dimensão. Rótulo de força pelo nº de trades: indício (< 10), tendência (10–29), padrão (≥ 30).
- Diagnóstico das perdas: quantas foram a +1 R antes de voltar ao stop (gestão) e quantas nunca passaram de +0,3 R (entrada cedo / stop no ruído); stop mediano em ATR nas perdas e nos ganhos.
- "Onde funciona e onde não": `AMX.breakdown` por tendência do 15m (a favor/neutro/contra), distância do stop em ATR, stop vs nível mais perto, RSI, volume, lado, tipo de entrada, tempos gráficos consultados (`tfs_seen`), sessão UTC, alavancagem e moeda. Cada linha: n, % positivos, R médio numa barra centrada no zero. Grupos com < 3 trades ficam apagados. Exemplos antigos sem contexto gravado contam como "sem dados".
- "Tu contra as IAs" passou a tabela compacta (mesmos números de antes).

**As IAs acertam?**
- Tabela por modelo: leituras, acerto do cenário mais provável vs dizer sempre "lateral", ganho das probabilidades sobre as médias (Brier) com margem de erro, R dos trades e veredicto.
- "O que se destaca" e "Onde acertam e onde não" com as mesmas funções, sobre o acerto (1/0): por modelo, o que propôs, cenário mais provável, confiança, modo e horizonte. A barra mede contra a base "lateral".

## A IA vê vários tempos gráficos (desde 27 dez 2026)

Cada leitura (sozinha ou na comparação "tu contra as IAs") leva agora **5 imagens**: 1D, 4h, 1h, 15m (o tempo da decisão) e 5m, cada uma com volume e RSI, e as velas desses tempos em números (1D: 120 velas; os outros: 150). Antes ia só a imagem do 15m e os números de 4h/1h/15m/5m.
- As imagens saem sempre com 1200 px de largura, também no telemóvel (o gráfico é redimensionado só durante a captura).
- Só entra o que já se sabia no momento da decisão: nos tempos maiores, velas fechadas até lá e a vela em curso feita com as de 15m já vistas; nos menores, só velas fechadas.
- Não conta como "tempos vistos" do utilizador (`tfs_seen` continua a medir só o que tu abriste).
- Servidor (`cs-vision`): campo novo `images: [{ tf, media_type, data }]` (até 6); cada imagem vai ao modelo precedida do nome do tempo gráfico. Clientes antigos que só mandam `image` continuam a funcionar.
- Custo: ≈ +7 mil tokens de entrada por leitura (≈ +0,04 $ no Opus, +0,02 $ no Sonnet, ~0 no Haiku). O custo de cada leitura continua a aparecer no resultado.

## Só a IA mais barata por defeito (desde 27 dez 2026)

Para poupar saldo, a comparação em cada trade corre só o **Haiku** (≈ 0,005 $ com as 5 imagens). Sonnet (≈ 0,07 $) e Opus (≈ 0,15 $) passam a ser caixas a marcar no passo 3, trade a trade. O pedido avulso de leitura começa sempre no Haiku e volta a ele depois de cada pedido. Os gráficos ficam gravados (moeda, momento, plano do utilizador), por isso o exercício pode ser refeito mais tarde com o Sonnet nos mesmos gráficos.

## Correções de dados (27 dez 2026)

- **Contexto no momento da decisão.** Na gestão vela a vela, as velas novas entravam no histórico e o contexto (tendência, RSI, volume, nível, stop em ATR) era calculado ao guardar, ou seja à saída do trade. Agora é congelado ao abrir o trade (`exCtxFreeze`) e guardado com `ctx_v: 2`. Os registos antigos sem `ctx_v` (exceto o modo revelar) ficam de fora das tabelas de contexto.
- **Momentos ao calhas em qualquer fecho de 15m.** Antes eram só aberturas de 4h (00/04/08/12/16/20 UTC), o que enviesava a amostra e tornava inútil a análise por sessão.
- **Painel dos exemplos:** novos agrupamentos *Stop (% do preço)* e *Alvo (em R)*, e uma linha com o resultado aproximado se o stop passasse para a entrada a +1 R.

## O Lab em dois modos (desde 27 dez 2026)

No topo do Lab há um seletor com dois modos. A escolha fica guardada.

**1. Simulador · tu decides** — o que já existia: escolhes a moeda e o momento, desenhas o plano e comparas com a IA.

**2. Só IA · ao vivo** — a plataforma escolhe e a IA decide; tu só escolhes uma das 5.
- **Filtro** (no browser, sem custo): para as 30 moedas lê 300 velas de 15m e 200 de 1h. Pontua cada uma por:
  - proximidade a um nível S/R automático (em ATR de 15m), com peso 45%;
  - volume recente face à mediana, 25%;
  - volatilidade do 1h, 20% (abaixo de 0,2% fica de fora);
  - RSI extremo, 10%.
  Passam as 8 melhores. É uma heurística v1, não uma estratégia validada.
- **IA**: o Haiku lê cada uma das 8 com imagens de 1D/4h/1h/15m/5m e as velas em números (≈0,005 $ cada; ≈0,04 $ por ronda). Dá **sempre** um trade (long/short), uma `qualidade` 0–100 (para ordenar) e `p_alvo1`, a probabilidade de o 1.º alvo ser atingido antes do stop nas 4 h seguintes.
- **Mostram-se as 5** com maior qualidade; as outras 3 ficam numa secção fechada. Escolhes uma (ou nenhuma); o plano da IA não é editável.
- **Pontuação**: as 8 são resolvidas 4 h depois, em velas de 5 min com custos, tal como no modo 1. O painel "Rondas" mostra:
  - R médio das 5 mostradas;
  - R médio das 3 de fora: se a ordenação da IA valer alguma coisa, fica abaixo;
  - a tua escolha contra a média da ronda;
  - taxa de 1.º alvo antes do stop contra a `p_alvo1` média, com a calibração (Brier contra a taxa base).
- **Registo**: `cs_ai_calls` com `mode = 'scan'` e `user_plan = { round, rank_f, f, chosen }`. A ação `pick` da cs-vision marca a escolha uma única vez, antes de haver resultado. Os registos do modo 2 não entram nos painéis do modo 1.
- **Leitura honesta**: com menos de ~20–30 rondas (160–240 trades) nada disto distingue sorte de capacidade. Forçar a IA a dar sempre um trade é deliberado: mede se a ordenação dela separa os bons dos maus, e não se ela sabe ficar de fora.

## Estratégias · backtest (desde 27 dez 2026)

Terceiro modo do Lab. Corre regras mecânicas no histórico das moedas, dentro do browser:
- velas da Bybit pelo `get-candles`, 1000 por pedido, guardadas em memória por blocos; a segunda corrida quase não faz pedidos;
- os mesmos custos e a mesma resolução do simulador (`AMX.resolve`);
- uma posição de cada vez por moeda.

**O que se escolhe:** a estratégia, as moedas (30, 10, BTC e ETH, ou uma), o tempo gráfico, o período e os parâmetros. Os parâmetros por omissão são os registados.

**O que se vê:**
- R médio com IC 95%;
- o acaso com o mesmo stop e os mesmos alvos (mesmo lado, momento ao calhas) e a diferença emparelhada;
- % positivos, fator de lucro, total, pior queda e trimestres positivos;
- a curva do R e os critérios do pré-registo;
- tabelas por ano, lado, saída e moeda;
- a lista de trades, cada um com o gráfico (decisão, entrada, stop, alvos, extremos do intervalo e saídas).

**Registo de ensaios.** Cada corrida fica guardada neste aparelho com os parâmetros. Com parâmetros mexidos, o resultado aparece como "exploratório". Quantas mais combinações se experimentam, mais provável é que a melhor seja sorte. Uma combinação encontrada assim só conta se passar num período ainda não visto, sem voltar a mexer.

**Acrescentar uma estratégia.** Um objeto em `STRATEGIES` em `lib/strategies.js` (ou `AMS.register`) com:
- `id`, `name`, `version`, `short`, `rules` (as regras em frases), `tf`;
- `params` (o formulário é gerado a partir daqui);
- `warm(P)`;
- `signals(bars, P, atrs)`, que devolve as decisões `{ i, side, type, entry, stop, tps, be, why, ctx }`, tomadas só com velas até `i`.

O resto (execução, controlo, estatísticas, interface) é comum. Antes do primeiro teste a sério:
1. escrever o pré-registo em `docs/`;
2. correr `node backtest/strategies/run.js` sobre o arquivo público da Binance;
3. pôr o veredicto em `result`.

**Primeira estratégia:** *Varrimento do intervalo* v1. Entra contra o furo de um extremo de 3 dias depois de o preço voltar para dentro; metade no meio do intervalo, o resto no lado oposto, stop à entrada depois do 1.º alvo. Foi rejeitada no teste pré-registado (`docs/backtest-varrimento-2026-12-27.md`):
- −0,14 R por trade em 6664 trades, 2023–2026;
- pior do que o acaso com a mesma geometria;
- 0 de 16 trimestres positivos.
