# Estudo v3 — entrada com confirmação depois da varridela, no BTC (pré-registo)

Fixado a 22/12/2026, antes de correr. Vem do resultado do v2: no BTC, um nível é uma zona com cerca de 0,5% de
largura. Um stop colado ao nível é apanhado mesmo quando o nível aguenta. Por isso espera-se que o preço varra a zona
e volte a fechar do lado certo. O stop fica atrás do pavio dessa varridela, que é a invalidação verdadeira.
Mantém-se tudo o resto do desenho do utilizador: 2 parciais, stop para a entrada e sem reentrada.

## O que é igual ao v2

- Dados: BTCUSDT perpétuo, velas de 1 min da Binance, com contexto de 15 min.
- Descoberta de 2023-01 a 2026-05. **Período final (jun–nov/2026) corre uma única vez**, só se a descoberta passar.
- Níveis: pivots de 15 min, 1 h e 4 h, mais máximo e mínimo do dia e da semana anteriores. Só contam a partir do momento
  em que são conhecidos. Níveis a menos de 0,05% juntam-se. Cada nível vive 14 dias.
- Gestão: 50% no TP1 e 50% no TP2, stop para a entrada (após o TP1, ou a meio do caminho até ao TP1), saída por tempo
  ao fim de 24 h. Dentro de cada vela, o stop conta antes do alvo.
- Custos sobre o valor total da posição: maker 0,02%; taker 0,055%; derrapagem de 0,02% no stop, 0,01% na entrada a
  mercado e 0,01% na saída por tempo.
- Comparação com níveis falsos (deslocados ao acaso entre 0,4% e 1,2%), modelo LightGBM por variante, validação
  progressiva trimestral de 2024-T1 a 2026-T2, critérios e ilustração em euros iguais aos do v2.

## Setup (exemplo de long num suporte; o short é o espelho)

1. **Nível vigiado:** o preço tem de ter estado a mais de 0,6% acima do nível.
2. **Varridela:** uma vela de 1 min faz mínimo abaixo do nível. A partir daí acompanha-se o mínimo mais baixo.
3. **Rompimento, sem trade:** se o preço for mais de 1,0% abaixo do nível, o nível dá-se por rompido e fica gasto.
4. **Confirmação:** uma vela de 5 min (horas certas: :00, :05…) fecha acima do nível, até 60 min depois do início da
   varridela. Sem confirmação nesse tempo, o nível fica gasto.
5. **Stop:** o mínimo da varridela, menos uma folga de 0,05% ou 0,10%.
6. **Entrada**, em duas variantes:
   - **a mercado** na abertura da vela seguinte à confirmação (taker);
   - **com ordem limite no reteste**, colocada 0,02% acima do nível. Fica ativa até 30 min e é cancelada se o preço
     chegar ao TP1 antes.
7. **Alvos:**
   - TP1 é o nível ativo mais próximo do lado oposto, à distância de pelo menos 0,25% e de pelo menos 1× a distância
     ao stop, e no máximo a 4%. Sem nível nessas condições, não há trade.
   - TP2 é o nível seguinte, pelo menos 0,25% além do TP1. Se não houver, TP2 = TP1 mais a mesma distância, até 6%.
8. Um nível com trade executado fica gasto: **não há reentrada**.

Ficam 8 variantes: 2 entradas × 2 folgas × 2 formas de stop para a entrada.

## Variáveis novas para o modelo

Profundidade da varridela, duração, força do fecho de confirmação, volume e fluxo comprador/vendedor durante a
varridela (absorção), distância ao stop e rácio alvo/stop.

## Critérios para passar (todos, iguais aos do v2)

1. Pelo menos 200 trades fora da amostra, com a política principal: variante com maior R previsto, entra se ≥ 0,10,
   no máximo 1 posição aberta.
2. R médio líquido > 0, com o limite inferior do intervalo a 99% acima de 0 (bootstrap por blocos semanais).
3. Pelo menos 60% dos trimestres positivos.
4. Níveis reais melhores do que os falsos.
5. Depois, o período final positivo.

Se não passar, recomenda-se fechar a pesquisa intradiária no BTC com velas e níveis.
