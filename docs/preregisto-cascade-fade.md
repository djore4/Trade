# Pré-registo: Cascade Fade com entrada maker (21/12/2026)

Escrito e guardado em commit **antes** de correr qualquer backtest destas regras. O que mudar depois de ver
resultados fica anotado como alteração, com data e motivo.

**É a última hipótese intradiária desta fase.** A regra de paragem (fim do documento) fica escrita já.

## Hipótese

Uma vela de 15 min anormal (amplitude e volume muito acima do normal) com o open interest a cair é uma cascata
de liquidações ou de stops: posições fechadas à força, não opinião nova. O preço tende a recuperar parte do
movimento nas horas seguintes. Uma ordem limite contra o movimento, posta um pouco para lá do fecho, apanha
essa recuperação. Paga comissão maker em vez de taker, e é o custo que matou o f2c.

**De onde vem:** o setup "Cascade Fade" foi o único positivo do f2c (+0,117 R, n = 142, IC a incluir zero),
mas foi escolhido a posteriori em dez/2025–nov/2026. Por isso o teste é **só em dados anteriores a dez/2025**,
que nenhuma versão do f2c viu.

## Dados e período

- **Moedas:** as 20 do núcleo (BTC, ETH, SOL, ZEC, XRP, HYPE, NEAR, DOGE, 1000PEPE, ENA, ADA, SUI, AAVE, LINK,
  WLD, BNB, XMR, AVAX, APT, TRX). Cada uma entra quando tiver dados no arquivo.
  - Enviesamento conhecido: a lista foi escolhida em dez/2026 por volume, ou seja, são sobreviventes.
- **Velas:** 3 min do arquivo público da Binance (futuros USDT-M), com volume, agregadas em velas de 15 min
  (só blocos completos de 5 velas). Funding da Binance.
- **Open interest:** `metrics` a 5 min da Binance (`sum_open_interest`, em moeda, por isso não mexe com o
  preço).
- **Período:** 1 jan 2022 → 30 nov 2025. Dezembro de 2021 serve só de aquecimento. Apanha a queda de 2022
  (LUNA, FTX), a recuperação de 2023–24 e 2025.
- dez/2025–nov/2026 não é usado: o f2c já o viu, incluindo o período trancado.

## Regras

Notação:
- ATR = média do true range das últimas 14 velas de 15 min fechadas.
- Folga = max(0,05% do preço, 0,1 × ATR).
- "Fecho" = instante em que a vela de 15 min do evento fecha.

### Evento (vela de 15 min fechada)

Tem de cumprir as três:

1. Amplitude (máximo − mínimo) > 1,8 × ATR.
2. Volume > 2,2 × média das 20 velas de 15 min anteriores.
3. OI no fecho face ao OI 2 h antes < −1%.
   - Usa a última leitura com hora ≤ fecho. Sem leitura nos 15 min antes do fecho, não há evento.

Os limiares são os do f2c (H3), não otimizados.

**Direção:** contra a vela. Vela de descida (fecho < abertura) → long. Vela de subida → short.

### Entrada principal (`cf-main`): limite maker

Descrita para o long; o short é o espelho.

- Ordem limite de compra a **fecho − 0,25 × ATR**.
- **Latência:** a ordem só está viva a partir da vela de 3 min que abre 3 min depois do fecho. Assim há tempo
  para ler o OI e mandar a ordem.
- Fica viva 20 velas de 3 min (1 h). Se não encher, é cancelada.
- Só enche se uma vela negociar **abaixo** do limite. Se a vela abrir abaixo, enche à abertura. É maker.
- **Stop:** o menor de dois valores:
  - mínimo da vela do evento − folga;
  - limite − 0,5 × ATR (distância mínima).
- Distância do stop medida no preço limite: tem de ficar entre 0,3% e 4%. Senão, não há ordem.
- **Alvo:** entrada + 1,5 × (entrada − stop). Ordem limite em repouso (maker).
- **Saída:** a primeira de três:
  - stop (taker + slippage; com gap, sai à abertura);
  - alvo (maker);
  - tempo máximo de 4 h depois de encher (fecho da vela de 3 min, taker).
  - Na vela em que enche só conta o stop.
- **Uma posição por moeda.** Eventos com ordem pendente ou posição aberta nessa moeda são ignorados.
- **Alavancagem da exchange:** min(25, ⌊1 / (2 × stop + 0,5%)⌋), com margem de manutenção de 0,5%. Com stop
  ≤ 4% fica entre 11× e 25×, e a liquidação a mais do dobro da distância do stop. Mesmo assim é simulada.
- Funding nos instantes de funding, enquanto a posição está aberta.

### Variantes (todas reportadas; só a principal decide)

| id | O que muda face à principal | Para que serve |
|---|---|---|
| **cf-main** | — | **principal** |
| cf-close | limite no próprio fecho (sem os 0,25 × ATR) | o desconto vale alguma coisa? |
| cf-taker | entra a mercado na abertura da primeira vela viva (taker); stop pela mesma regra, medido na entrada | quanto vale a entrada maker |
| cf-tp1 | alvo a 1 R | alvo curto |
| cf-tp25 | alvo a 2,5 R | alvo longo |
| cf-nooi | sem a condição de OI (só amplitude e volume) | o OI acrescenta informação? |
| cf-strict | amplitude > 2,5 × ATR, volume > 3×, OI < −2% | só as cascatas grandes |

7 variantes. A melhor das 7 é suspeita por definição.

### Controlo

**Direção aleatória:** as mesmas entradas (instante, preço, tipo de ordem), a mesma distância de stop e de
alvo e o mesmo tempo máximo, com a direção sorteada. 20 sementes, sobre a principal.

### Conta e regras de risco

Iguais ao range trading (`docs/preregisto-range-3m.md`):
- capital inicial 1000; risco de 1% do capital atual por trade;
- exposição ≤ 10× o capital;
- no máximo 3 posições no total e 2 no mesmo sentido;
- travão diário a −3 R.

Cascatas acontecem em várias moedas ao mesmo tempo. O limite de 2 no mesmo sentido é o que trava a aposta
correlacionada.

### Custos (% do nocional por lado)

| Cenário | Maker | Taker | Slippage nas ordens a mercado |
|---|---:|---:|---:|
| Otimista | 0 | 0,04 | 0,01 |
| Base | 0,02 | 0,055 | 0,03 |
| Conservador | 0,02 | 0,055 | 0,08 |

Na principal, um trade que acaba no alvo paga 0,04% ida e volta. Um que acaba no stop paga 0,105% (base).

## Gates (cenário base, exceto I2), sobre a principal

Os de `docs/estrategia-intradiaria.md`:

| Gate | Critério |
|---|---|
| I1 Expectativa | R médio líquido > 0 com o IC 95% (bootstrap por blocos) acima de 0 |
| I2 Custos | Líquido > 0 no cenário conservador |
| I3 Contra o acaso | Acima do máximo das 20 sementes de direção aleatória |
| I4 Estabilidade | ≥ 60% dos trimestres positivos; nenhum pior que −15% com risco de 1% |
| I5 Conta | Pior queda ≤ 25% e zero liquidações |
| I6 Amostra | ≥ 300 trades em ≥ 100 dias distintos |

- **Candidata:** passa os 6.
- **Nível intermédio, "candidata a paper":** I2 + I4 + I5 com R médio ≥ +0,05.
- **Rejeitada:** o resto.

## Regra de paragem (escrita antes de correr)

- **Se a `cf-main` for rejeitada, a rota intradiária fecha.**
  - Não se testam mais hipóteses intradiárias com sinais de gráfico, volume ou OI nestas moedas.
  - O trabalho passa para as carteiras semanais (`xsm-w`, `tsm-w`) em paper.
  - Uma variante que passe com a principal rejeitada **não** salva a rota. Fica registada, mais nada: seria
    escolher a melhor de 7 depois de ver.
  - Reabrir só por decisão explícita do João, com uma fonte de informação que ainda não foi usada (por
    exemplo, livro de ordens), e com novo pré-registo.
- **Se a `cf-main` passar (candidata ou nível intermédio):**
  - corre uma vez em 1 dez 2025 → 31 mai 2026. Esse período está meio contaminado, porque o setup foi
    escolhido lá, mas as regras são outras. Tem de dar líquido > 0 no base e no conservador;
  - depois, paper ao vivo antes de qualquer dinheiro.
