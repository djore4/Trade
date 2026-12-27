# Pré-registo — Varrimento do intervalo (v1)

Registado a 27 dez 2026, **antes** de qualquer corrida. Código: `lib/strategies.js` (estratégia `varrimento`, versão 1). Os parâmetros abaixo são os valores por omissão do código e ficam congelados para este teste.

## Origem
O método que contas de "níveis" do X mostram em público (a análise de 27 dez a uma dessas contas não encontrou edge nos posts públicos):
- marcar o intervalo e não negociar o meio;
- entrar num extremo só depois de o preço o furar e voltar para dentro;
- realizar parte no meio e mover o stop para a entrada.

## Diferenças para o teste já rejeitado
Em 21 dez rejeitámos o range 15m/3m (`docs/backtest-range-3m-2026-12-21.md`). Tinha uma variante "furo e recuperação" com −0,36 R, e o bruto andava perto de 0: os custos comiam ⅓ de R com stops de ~0,5%. Esta versão muda quatro coisas:
- tempo gráfico de 1h;
- stop mínimo de 0,8%;
- intervalo dado pelo máximo e mínimo de 3 dias, em vez de pivôs;
- parcial no meio com o stop à entrada.

## Regras (velas de 1h fechadas)
1. **Intervalo:** máximo e mínimo das últimas L = 72 velas antes do furo. Tem de medir ≥ W = 4 × ATR(14). O extremo furado tem de ter ≥ A = 12 velas.
2. **Furo e recuperação:**
   - furo: uma vela passa o extremo em ≥ F = 0,1 × ATR;
   - recuperação: um fecho de volta para dentro até M = 3 velas depois;
   - se o preço fechar fora durante mais tempo, é rutura e não há trade.
3. **Entrada** contra o furo, a mercado, na abertura da vela seguinte.
4. **Stop:** extremo do furo + B = 0,1 × ATR. Fora se ficar a menos de 0,8% ou a mais de 4% do preço.
5. **Alvos:**
   - 1.º alvo no meio do intervalo, com 50% da posição;
   - 2.º alvo a 5% da largura antes do lado oposto;
   - fora se o meio der menos de 1 R.
6. **Gestão:** stop à entrada depois do 1.º alvo. Fecho à força ao fim de H = 48 velas. Uma posição de cada vez por moeda.
7. **Custos:** os do simulador (`lib/sim.js`): taker 0,055% + slippage 0,02% a mercado, maker 0,02% nos alvos. Se a mesma vela toca o stop e um alvo, conta o stop.

## Dados
- 30 moedas do Lab, futuros USDT-M do arquivo público da Binance, velas de 1h.
- Período: 2023-01-01 a 2026-11-30.
- Decisões só depois de 80 velas de histórico de cada moeda.

## Critérios (todos têm de passar)
1. R médio > 0 com IC 95% acima de 0.
2. Acima do acaso com a mesma geometria: mesmo lado, mesmas distâncias de stop e alvos, momento ao calhas na mesma moeda e período, 3 sementes. O IC 95% da diferença emparelhada tem de ficar acima de 0.
3. ≥ 60% dos trimestres positivos.
4. ≥ 300 trades.

Uma só configuração principal (a de cima). Qualquer outra que se corra depois é exploratória e fica marcada como tal.
