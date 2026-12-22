# Estudo v2 — trades em níveis no BTC (pré-registo)

Fixado a 22/12/2026, antes de correr. Desenho do utilizador: a ferramenta lê os suportes e as resistências, entra
junto ao nível com ordem limite e põe o stop apertado no ponto de invalidação. A saída usa 2 parciais, o stop passa
para a entrada (ou para lucro) e não há reentrada depois de um stop. A vantagem tem de vir de o stop ser pequeno face
ao ganho possível.

## Dados

- BTCUSDT perpétuo, velas de 1 min do arquivo público da Binance (proxy da Bybit), com volume comprador agressor.
- Contexto de 15 min: tabela `backtest/.cache/ml/table.parquet` (fluxo, OI, rácios long/short, funding, Fear & Greed,
  VIX…).
- Descoberta: de 2023-01 a 2026-05. **O período final, jun–nov/2026, corre uma única vez, no fim**, só se a
  descoberta passar.

## Níveis (só informação já conhecida)

- Máximos e mínimos locais (pivots) em 15 min (±4 velas), 1 h (±3) e 4 h (±2). Um pivot só fica conhecido quando a
  última vela da janela fecha.
- Máximo e mínimo do dia anterior e da semana anterior (UTC).
- Níveis a menos de 0,05% uns dos outros juntam-se num só, e a força soma-se. Cada nível vive 14 dias.
- O papel de cada nível depende do lado do preço: abaixo do preço é suporte (long), acima é resistência (short). Um
  nível rompido inverte o papel.

## Trade candidato

- **Armar:** o preço fecha uma vela de 1 min a 0,3% ou menos do nível, depois de ter estado longe dele (mais de 0,6%).
  Coloca-se então uma ordem limite no nível, 0,02% à frente.
- **Alvos:** TP1 é o nível ativo mais próximo do lado oposto a pelo menos 0,25% da entrada, e no máximo a 3% (sem
  nível, não há trade). TP2 é o nível seguinte, pelo menos 0,25% além do TP1. Se não houver, TP2 = TP1 mais a mesma
  distância, até 4% no máximo.
- **Execução:** a ordem é executada quando o preço passa abaixo do preço limite (long), e não só quando lhe toca.
  É cancelada ao fim de 4 h, ou se o preço chegar ao TP1 antes de a executar.
- **Stop:** atrás do nível, com folga de 0,05%, 0,10% ou 0,20%. O modelo escolhe a folga em cada trade.
- **Gestão:** 50% fecham no TP1 e 50% no TP2. Há duas variantes de stop para a entrada: (a) depois do TP1; (b) logo a
  meio do caminho até ao TP1. O que restar fecha ao fim de 24 h.
- **Uma vez executado um nível, fica gasto:** não há reentrada.
- **Ordem conservadora dentro de cada vela:** o stop conta sempre antes do alvo. Na vela da execução só se verifica o
  stop. Com abertura em gap além do stop, sai-se à abertura.

## Custos (sobre o valor total da posição)

- Entrada e alvos com ordem limite (maker): 0,02% cada.
- Stop com ordem a mercado (taker): 0,055%, mais 0,02% de derrapagem.
- Saída por tempo: 0,055%, mais 0,01%.
- **R** = perda total quando o stop é tocado = distância ao stop + 0,02% + 0,055% + 0,02%. Os resultados são dados
  em R.

## Modelo

- LightGBM, um por variante (3 folgas × 2 formas de stop para a entrada). Prevê o R líquido do trade se for
  executado, com as variáveis conhecidas no momento de armar: tipo e força do nível, distâncias ao stop e aos alvos,
  rácio alvo/stop, velocidade de aproximação, fluxo comprador de 1 min, volume, volatilidade, tendência e contexto de
  15 min.
- Validação progressiva por trimestre, de 2024-T1 a 2026-T2. Cada trimestre é previsto com um modelo treinado só com
  o passado, com mais peso no último ano.
- **Política principal (a única que decide):** em cada candidato, usar a variante com maior R previsto e entrar se
  esse R for ≥ 0,10. No máximo 1 posição aberta de cada vez.

## Comparação com o acaso

O mesmo processo corre com níveis falsos: cada nível real é deslocado ao acaso entre 0,4% e 1,2%, para cima ou para
baixo. Se os níveis verdadeiros não baterem os falsos, os níveis não trazem vantagem.

## Critérios para passar (todos)

1. Pelo menos 200 trades fora da amostra.
2. R médio líquido > 0, com o limite inferior do intervalo a 99% acima de 0 (bootstrap por blocos semanais).
3. Pelo menos 60% dos trimestres positivos.
4. R médio dos níveis reais acima do dos níveis falsos.
5. Depois disto, o período final (jun–nov/2026) positivo.

## Euros (só ilustração)

- Margem de €1000 e risco de €20 (2%) por trade, ou seja €20 por R.
- O tamanho da posição é €20 a dividir pela distância R; a alavancagem fica limitada a 25× (o tamanho é reduzido se
  passar).

## Fica para a v3, se houver vantagem

- Saída total por sinais de exaustão (um segundo modelo).
- Entrada a mercado quando o valor esperado o justificar.
- Livro de ordens.
