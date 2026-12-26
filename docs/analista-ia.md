# Analista IA (Lab): leitura visual, 3 cenários a 12 h e um trade acompanhado

Inspiração: o "Analyser" do vídeo do TikTok. Fica a arquitetura: snapshot do gráfico → leitura (estrutura, níveis,
pontos realçados) → sugestão de trade → acompanhamento. Junta-se-lhe o que esse vídeo não tinha: **cada análise fica
registada antes de se saber o resultado** e é pontuada contra uma referência que não precisa de IA.

## Fluxo

1. No Lab (simulador), carrega-se um gráfico ao acaso, às cegas por omissão (2021 a maio de 2026), ou o mercado de agora (📡 Ao vivo).
2. **🧠 Analisar este gráfico** envia:
   - **imagem**: o gráfico visível (velas, volume e RSI 14) em JPEG. Às cegas, o eixo dos preços sai normalizado;
   - **números**: velas de 4h, 1h, 15m e 5m, 150 de cada, só as fechadas até ao momento da decisão; volume relativo à mediana;
   - **indicadores**: RSI 14 e volume/mediana em cada TF;
   - **limiares** dos cenários e uma nota opcional do utilizador.
3. A função `cs-vision` (Supabase) chama o modelo escolhido: Opus 5.6, Sonnet 5.6 ou Haiku 5.5. A resposta tem de seguir um
   JSON schema fixo: resumo, estrutura, pontos com peso, até 6 níveis, 3 cenários com probabilidade, trade (ou `sem_trade`) e riscos.
   A resposta é guardada em `cs_ai_calls` **antes** de ser mostrada.
4. O Lab mostra o cartão da análise e desenha os níveis e o trade no gráfico.
5. **▶ Revelar as 12 h seguintes**: carrega as velas de 5 min, calcula o cenário que aconteceu, resolve o trade
   (`AMX.resolve` com `closeAtEnd`) e grava o resultado. O resultado só se grava uma vez e nunca é reescrito.
6. **Ao vivo**: o resultado é calculado quando se volta ao Lab, depois de passarem as 12 h. Todas as análises pendentes
   são resolvidas, incluindo as que correram mal.
7. **📷 Imagem externa** (um print de outra aplicação): só análise. Não há velas, por isso não entra na calibração.

## Cenários: definição objetiva

O ATR é o ATR 14 de Wilder do gráfico de 1h no momento da decisão. O preço de referência é o último fecho.

| Cenário | Condição: fecho de 5 min às 12 h |
|---|---|
| alta | ≥ referência + 1 ATR(1h) |
| baixa | ≤ referência − 1 ATR(1h) |
| lateral | entre as duas |

**Frequências históricas** com estes limiares: 30 moedas, uma amostra por hora, 2021 a maio de 2026, ≈ 987 mil janelas.
O resultado é alta 29%, lateral 41%, baixa 30%, estável ano a ano (2021: 27/40/33 … 2026: 28/40/32). É esta a referência
"sem informação".

## Pontuação

- **Brier multi-classe** de cada análise, comparado com o Brier de dizer sempre 29/41/30.
  **Skill = 1 − Brier(IA) / Brier(frequências)**. Positivo significa que a IA acrescenta informação. O ± mostrado
  corresponde a 2 erros-padrão da diferença por análise.
- **"Mais provável certo"**: a IA acerta no cenário a que deu mais probabilidade. A referência é 41%, que é o que se
  obtém a dizer sempre "lateral".
- **Trade**: medido em R líquido de custos, com as regras do simulador:
  - custos: taker 0,055% + slippage 0,02%; maker 0,02%;
  - se o stop e o alvo caem na mesma vela, conta primeiro o stop;
  - a limite expira ao fim de `validade_h`;
  - fecho forçado às 12 h.
  
  `sem_trade` vale 0 R. Um plano inválido (por exemplo, stop do lado errado) conta como `sem_trade` e fica marcado.
  Uma entrada ao acaso dá ≈ 0 R bruto e ≈ −custos líquido.

## Limites conhecidos (ler antes de tirar conclusões)

- **Fuga de memória**: o modelo foi treinado com dados que incluem 2021–2026. A normalização às cegas esconde a moeda,
  a data e a escala, o que reduz este risco mas não o elimina, porque a forma do gráfico pode ser reconhecível. A
  prova que conta é o modo **ao vivo**, onde o futuro não existe para ninguém.
- **Amostra**: com menos de ~100 análises pontuadas, a skill e o R médio são ruído. O painel diz isto mesmo.
- **Resultado calculado no browser**: o resultado é calculado no browser (com o mesmo `lib/sim.js` dos testes) e
  gravado pela função. O acesso está protegido pelo código da app. Não há verificação no servidor.
- **Escolher não analisar alguns gráficos**: só se analisa o que se carrega. Para não enviesar, analisar o gráfico
  que sai, sem trocar de gráfico até aparecer um "bonito".
- **Custo**: Opus 5.6 custa cerca de 0,10 $ por análise, Sonnet 5.6 cerca de 0,05 $ e Haiku 5.5 cerca de 0,003 $ (imagem e ~600 velas).
  O gasto total aparece no painel. O Opus 5.6 exige que a organização Anthropic tenha retenção de dados de 30 dias.
- Execução continua desligada: a função não fala com a Bybit nem abre ordens.

## Peças

| Peça | O quê |
|---|---|
| `supabase/migrations/20261226_cs_ai_calls.sql` | tabela `cs_ai_calls` (RLS ligado, só a service role) |
| `supabase/functions/cs-vision/index.ts` | `analyze` / `resolve` / `list`; SDK Anthropic, structured outputs, fallback do servidor em caso de recusa (Opus/Sonnet) |
| `lib/sim.js` | `atr`, `brier`, `scoreScen`, `aiSummary`, `SCEN_BASE`; `resolve(..., { closeAtEnd })` |
| `index.html` (Lab) | bloco "Analista IA", cartão da análise, níveis no gráfico, revelação, painel de calibração |
