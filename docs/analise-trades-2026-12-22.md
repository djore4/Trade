# Análise crítica dos trades reais na Bybit (3–22 dez 2026)

Fonte: `am_trades`, que guarda o closed-pnl da Bybit.
Preço a 1 min: arquivo da Binance até 21/12 e OKX a 22/12. As duas diferem da Bybit em menos de 0,03%.
A Bybit só dá a hora da ordem de fecho. A hora de entrada foi reconstruída pelo último toque no preço médio de entrada antes dessa ordem.
Gráfico: `docs/analise-trades-2026-12-22.png`.
Risco de referência: 1 R = 20 USDT.

## Resumo

- **Total:** 17 trades, 1 ganho (+8 USDT).
  - Sem o APT de 4/12 (−4216, sem stop, −40%), as perdas somam −292 USDT.
  - As comissões foram 95 USDT, um terço das perdas: todas as ordens foram a mercado, 0,11% ida e volta.
- **Direção:** todos os trades foram long. Em 12 das 13 perdas com hora conhecida, o preço voltou à entrada depois do stop; em 11 dessas, em menos de 5 h.
  - A direção não foi o problema principal. Mas isto não prova que as entradas sejam boas: entradas aleatórias com stops tão curtos também voltam (ver contrafactual).
- **Quatro falhas mecânicas, por ordem de custo:**
  1. **Lucro devolvido.** Três posições chegaram a pelo menos +9,8%, +8,7% e +4,0%, cerca de +835 USDT em aberto. O stop foi para a entrada sem parcial, e fecharam a −10, −6 e +8.
     - Só isto vale três vezes as perdas pequenas do mês.
  2. **Reentradas no mesmo sítio.** Três grupos (APT 14–16/12, BTC 21/12, APT 21–22/12) juntam 12 dos 16 trades perdedores e −247 USDT.
     - Mesmo preço, mesmo stop curto, mesmo desfecho.
  3. **Stop dentro do ruído e do lado errado do nível.**
     - Distância: 0,3–0,8% (mediana ~0,6%), ou seja 0,2–0,9× o ATR de 1 h (mediana ~0,5×).
     - No BTC a 21/12 e no APT a 22/12 a entrada foi perto do mínimo de 24 h, mas o stop ficou **acima** desse mínimo, isto é, entre a entrada e o suporte. Quando ficou abaixo, foi só 0,1% abaixo.
     - O suporte foi varrido e o preço voltou.
  4. **Tamanho não sai do stop.** As perdas foram de 0,5 R a 2,2 R por trade.
     - Um scalp a 71× no BTC pagou 42,6 USDT de comissões sobre +14 de bruto.

## Trade a trade

| # | Ativo | Entrada (UTC) | Stop | Stop ÷ ATR 1 h | Onde entrou | O que falhou | Depois do stop | Correção |
|---|---|---|---|---|---|---|---|---|
| 3 | APT | 14/12 20:41 | 0,36% | 0,29 | no mínimo de 24 h, 3% abaixo da EMA20 4 h | stop 0,08% abaixo do mínimo: varrido | caiu −1,9% e voltou em 30 min | stop ≥ 0,5 ATR abaixo do mínimo, tamanho ÷3 |
| 5, 6, 7 | APT | 15/12 18:16–19:51 | 0,3–0,7% | 0,2–0,5 | a meio do intervalo, sem nível | sem nível, 3 entradas em 1,5 h | voltou em <1 h; mínimo −1,2% | 1 entrada só, num nível |
| 8 | APT | 15/12 23:12 | 1,81% | 1,33 | a meio do intervalo, em queda | tendência contra; o stop até era largo | caiu −5,5%, voltou em 20 h | não entrar long abaixo das médias sem confirmação |
| 9 | APT | 18/12 14:17 | (BE) | – | – | +8,7% em aberto (pico +13%), sem parcial | fechou na entrada com comissões | TP1 de 50% a 1 R; stop para a entrada só depois do TP1 |
| 10 | BTC | 18/12 15:47 | (BE) | – | – | +4,0% em aberto (pico +5,5%), sem parcial | fechou +8 | idem |
| 11, 12 | BTC | 21/12 13:00 e 13:28 | 0,31% | 0,35 | 7% acima do mínimo de 24 h (bom sítio) | stop **acima** do mínimo de 24 h (44 858) | o mínimo foi varrido às 14 h (44 627) e às 20 h (44 414); +3,3% até às 04 h | stop abaixo do suporte com folga ≥ 1 ATR, tamanho ÷3 |
| 13 | BTC | 21/12 15:57 | 0,5–0,6% | 0,6–0,7 | 20% acima do mínimo de 24 h | 3.ª reentrada; stop no ruído | idem | não reentrar |
| 15, 16, 17 | APT | 21/12 21:38 → 22/12 01:53 | 0,5–0,8% | 0,5–0,9 | 12–17% acima do mínimo de 24 h (0,3411), ~3% abaixo da EMA50 1 h | stops de 15 e 16 acima do suporte; o de 17 só 0,1% abaixo | o suporte cedeu às 05 h; mínimo 0,3315 às 18 h (−3,4%); depois +8% até 0,360 | em tendência de queda, esperar a recuperação do suporte (20 h, reconquista de 0,3411) |

## Contrafactual: mesmas 14 entradas, regras diferentes

Cada linha usa 20 USDT de risco, com comissões taker e 0,02% de slippage no stop, e no máximo 48 h por trade.
A alavancagem é o valor da posição ÷ 1000 USDT.

| Regra | Total | Alavancagem mediana |
|---|---|---|
| Real | −12,7 R (−253 USDT) | 3,5–5× |
| Stop 0,5 ATR, alvo 2 R | −3,9 R | 3,0× |
| Stop 1 ATR, alvo 2 R | −5,7 R | 1,7× |
| Stop 2 ATR, alvo 2 R | **+3,0 R** | 0,9× |
| Stop 3 ATR, alvo 2 R | +1,3 R | 0,6× |
| Stop 2 ATR, 50% a 1 R + entrada, resto a 3 R | −1,3 R | 0,9× |

**Controlo:** entradas aleatórias a cada 30 min (5–21/12, APT e BTC), com as mesmas regras, perdem entre −0,06 e −0,18 R por trade.
As tuas entradas com stop 2 ATR dão +0,21 R por trade. Mas com 14 trades o erro padrão é ~0,4 R, por isso **não há prova de que as entradas sejam melhores do que o acaso**.

O que é certo é a mecânica:
- dimensionar pelo stop limita cada perda a 1 R;
- tirar parcial nas três subidas teria valido ~+418 USDT;
- não reentrar poupava dois terços dos trades perdedores.

**Alavancagem:** os dados contrariam a ideia dos 20×. Um stop que sobreviva ao ruído do APT e do BTC agora (1–2 ATR de 1 h, ou seja 1–2%) com 20 USDT de risco dá uma posição de 1000–2000 USDT, isto é, 1–2× sobre 1000. Os 20× só cabem num stop de ~0,1%, que é 0,1 ATR: dentro do ruído.

## Filtros propostos (para testar no gestor e em paper, não provados)

1. **Stop do outro lado do nível, com folga.** Pelo menos 0,5 ATR de 1 h abaixo do suporte (mínimo de 24 h ou swing de 1 h), e nunca entre a entrada e o suporte. Se o stop for longo, reduz-se o tamanho, não o stop.
2. **Stop mínimo de 1 ATR de 1 h.** Tamanho = 20 USDT ÷ (distância + custos). A alavancagem sai daqui (1–3×).
3. **Filtro de tendência.** Long com o preço mais de 2% abaixo da EMA50 de 1 h e abaixo da EMA20 de 4 h: não comprar o suporte; esperar a varridela e a reconquista do suporte, ou a quebra do último máximo descendente.
   - Atenção: no BTC, a varridela com reconquista sozinha não teve edge (estudo v3). É um filtro de proteção, não uma fonte de lucro.
4. **Uma tentativa por nível por dia.** Depois do stop, o trade acabou (regra tua).
5. **Saída.** TP1 de 50% a 1 R ou no primeiro nível; stop para a entrada só depois do TP1; TP2 a 2–3 R ou no nível seguinte.
6. **Ordens limite no nível.** Custo de 0,04% em vez de 0,11% ida e volta.
