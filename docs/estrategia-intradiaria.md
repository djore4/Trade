# Estratégia intradiária com alavancagem (recalibração de 21/12/2026)

## 1. Requisito central (definido pelo João)

A ferramenta procura edge em **trades maioritariamente intradiários**, em **futuros perpétuos** das moedas já
escolhidas (as 20 do núcleo: BTC, ETH, SOL, ZEC, XRP, HYPE, NEAR, DOGE, 1000PEPE, ENA, ADA, SUI, AAVE, LINK,
WLD, BNB, XMR, AVAX, APT, TRX), **long e short**, com **alavancagem entre 5× e 25×**.

Tudo o que não serve este perfil passa a secundário.

## 2. O que a alavancagem faz e não faz

- **Não cria edge.** Multiplica por igual o ganho médio, as perdas e os custos. Se um trade perde dinheiro
  a 1×, perde 25 vezes mais a 25×.
- **Faz duas coisas úteis:**
  1. Deixa abrir uma posição com pouca margem na exchange. O resto do capital fica fora dela, o que reduz o
     risco de contraparte.
  2. Permite que um movimento intradiário pequeno (0,5–1%) valha a pena em euros.
- **Tem um limite físico, a liquidação.** Em margem isolada, a liquidação fica a cerca de `1/L − margem de
  manutenção` do preço de entrada:

| Alavancagem | Liquida a (BTC, manutenção ~0,5%) | Stop máximo coerente (metade da distância) |
|---:|---:|---:|
| 5× | −19,5% | ~10% |
| 10× | −9,5% | ~4,5% |
| 15× | −6,2% | ~3% |
| 20× | −4,5% | ~2,2% |
| 25× | −3,5% | ~1,7% |

Nas alts a margem de manutenção é mais alta, por isso a liquidação chega mais cedo.

**Regra:** o stop fica sempre a menos de metade da distância até à liquidação. O antigo limite de stop a 4%
não é compatível com 25×, porque a posição seria liquidada aos −3,5%, antes de o stop disparar.

### Alavancagem da exchange ≠ exposição real

Há dois números diferentes:
- **Alavancagem da exchange (5–25×):** a definição da margem. Decide quanto capital fica preso e onde está
  a liquidação.
- **Exposição real (nocional / capital total):** decide quanto se ganha ou perde. Resulta do risco por
  trade e da distância do stop:

```
nocional = (capital × risco por trade) / distância do stop
exposição real = risco por trade / distância do stop
```

Exemplos: risco 1% com stop 0,8% dá 1,25× de exposição real; com 5 posições abertas, até ~6×.

Exposição real de 25× numa alt com amplitude diária mediana de 5,4% (medida abaixo) é perder a conta num dia
normal. Por isso, **a alavancagem da exchange pode ser 10–25×, mas a exposição real é limitada pelo risco
por trade (0,5–1%) e por um teto total.**

## 3. O verdadeiro gargalo: custos face ao movimento

Medido nas 20 moedas, de dez/2025 a mai/2026, em velas de 15 min:

| Horizonte | Movimento mediano (absoluto) | Custo taker ida e volta ≈0,17% (com slippage) | Custo maker ≈0,04% |
|---|---:|---:|---:|
| 15 min | 0,19% | **~90% do movimento** | 21% |
| 1 h | 0,37% | 46% | 11% |
| 4 h | 0,78% | 22% | 5% |
| Amplitude de 1 h | 0,95% | 18% | 4% |
| Amplitude do dia | 5,4% | 3% | 1% |

Por moeda: TRX mexe 0,13%/h e BTC/BNB ~0,2%/h, por isso os custos pesam o dobro nestas. ZEC, HYPE e ENA
mexem 0,5–0,6%/h. Num horizonte curto, as moedas mais voláteis são as mais baratas de negociar em proporção
ao movimento.

**Leitura:**
- Abaixo de 1 hora, com ordens a mercado, não há edge que sobreviva.
- **Intradiário só é viável com:**
  1. horizontes de 1–12 h; ou
  2. entradas por ordem limite (maker); ou
  3. trades seletivos, nos momentos de amplitude anormal.

O motor f2c (15 min–24 h) já mostrou isto: **+0,12 R por trade melhor que a direção aleatória, mas −0,08 R
depois de custos.** Tinha alguma informação, e foram os custos taker que a comeram. É a pista mais concreta
que temos: com entradas maker, o custo médio por trade desce ~0,1 R.

## 4. Gates para estratégias intradiárias

Fixos antes de correr qualquer hipótese. A taxa de acerto não conta: uma estratégia com 35% de acerto e
ganhos de 2,5 R serve.

| Gate | Critério |
|---|---|
| I1 Expectativa | R médio líquido > 0 com o IC 95% (bootstrap por blocos, eventos agrupados por hora) acima de 0 |
| I2 Custos | Líquido > 0 no cenário conservador (taker + 0,08% de slippage por lado) |
| I3 Contra o acaso | Bate, em R líquido, a mesma regra de saída com direção aleatória (controlo com várias sementes) |
| I4 Estabilidade | ≥ 60% dos trimestres positivos; nenhum trimestre a pior que −15% com risco de 1% |
| I5 Conta | Simulação com risco de 1% e teto de exposição real de 10×: pior queda ≤ 25%, **zero liquidações** |
| I6 Amostra | ≥ 300 trades em ≥ 100 dias distintos |

- **Nível intermédio "candidata a paper":** I2 + I4 + I5 com R médio ≥ +0,05.
- **Período trancado:** jun–nov 2026, só para o veredicto final.
- **Exceção:** para hipóteses derivadas do f2c ou do Cascade Fade, que já viram dez/2025–nov/2026, o teste
  fora da amostra é em dados anteriores a dez/2025.

## 5. Ferramentas: o que já serve e o que muda

| Peça | Estado para intradiário |
|---|---|
| Laboratório de eventos (`backtest/lab/`) | **Serve.** Velas de 15 min e 1 h; stop, alvo, trailing, tempo máximo e saída por sinal; funding só nas horas de funding; OI, long/short e volume agressor (`tb`). |
| Custos | **Atualizado hoje:** comissão maker/taker por lado e slippage nas ordens a mercado (`fees`); entrada por ordem limite que só enche se o preço passar o limite (`limit`, `fillBars`); liquidação em margem isolada (`lev`, `mmr`) que perde a margem inteira; cenários `FEE_SCENARIOS`. |
| Conta (`account.ts`) | Risco fixo em % do capital atual, máximo de posições, teto de exposição. **Falta:** limite de perda diária (travão) e limite de posições correlacionadas (5 longs em alts = uma aposta). |
| Dados (arquivo público Binance) | Já usados: velas 15 min/1 h, funding, OI e rácios a 5 min (desde 2020-09). **Disponíveis e por usar:** velas de 1 min (desempate stop/alvo e entradas mais finas), prémio perp/índice, `aggTrades` (fluxo de ordens), topo do livro (desde 2023-05) e profundidade (desde 2023-01). Não há histórico público de liquidações. |
| Feature Engine (`registry.ts`) | Pensado para 1 h a dias. **Falta:** features de 5–15 min (desequilíbrio de agressores, ΔOI rápido, prémio, hora do dia e sessão, minutos até ao funding, compressão de amplitude, retorno recente do BTC). |
| `cs-bot` | Corre de 15 em 15 min: serve para horizontes de 1 h+. Para setups de 15 min precisa de 5 min. |
| `cs-order` / `cs-exec` | SL/TP anexos, guarda-costas, dry-run. **Falta:** entrada post-only (maker), alavancagem e margem isolada por moeda, e recusar uma ordem cuja liquidação fique antes do stop. |
| `cs-settle` | Mede stop/alvo até 24 h: serve. Passa a usar custos maker/taker. |
| Carteiras semanais (`xsm-w`, `tsm-w`) | **Fora do perfil.** São as únicas que passaram os gates até hoje. Proposta: ficam em paper automático, como referência, sem mais trabalho. Abandoná-las só por não serem intradiárias seria deitar fora a única prova que temos. |

## 6. Hipóteses intradiárias (por ordem de prioridade)

Cada uma é pré-registada (uma frase, regras, gates) antes de correr.

1. **Reversão de excesso com entrada maker.** Depois de um movimento anormal (≥ 2,5 ATR em 1–4 h), com OI a
   cair e agressores esgotados, colocar uma ordem limite contra o movimento.
   - É a evolução do f2c e do Cascade Fade, com o custo atacado de frente.
   - A reversão a 24 h foi um dos efeitos mais fortes no scan de features (IC −3,2 no top 50).
2. **Expansão de volatilidade depois de compressão.** Amplitude de 1–4 h no percentil mais baixo, seguida de
   rutura com volume agressor do lado da rutura; seguir com stop curto e alvo ≥ 2 R.
   - Poucos trades, e grandes face ao custo.
3. **Deslocamento do prémio perp/índice e do funding.** Prémio extremo face ao histórico recente → reversão
   em poucas horas, com entrada maker. Evitar estar posicionado nos instantes de funding quando paga contra.
4. **BTC lidera as alts.** Impulso forte no BTC em 15–60 min, com alts que ainda não acompanharam; entrar
   na alt.
   - Mais provável de morrer nos custos; testar com 1 min.
5. **Hora do dia e sessão** (abertura dos EUA, fecho da Ásia, fim de semana). Primeiro como filtro das
   anteriores; só depois como estratégia própria.

O regime macro entra como **filtro de risco** (reduzir o tamanho com medo extremo e BTC abaixo da MM200),
não como sinal de entrada. Foi a única leitura macro distinguível do ruído.

## 7. Plano

1. ✅ Motor: custos maker/taker, entrada limite, liquidação (feito hoje, com testes).
1b. ✅ Range trading 15 min / 3 min (o registo de trading do João): pré-registado e testado em 21/12; rejeitado, com bruto ~0 em todas as variantes. Ver `docs/backtest-range-3m-2026-12-21.md`.
1c. ✅ Cascade Fade (liquidações, entrada maker): pré-registado com regra de paragem e testado em 21/12 (2022 → nov/2025); rejeitado, com bruto zero em todas as variantes. Ver `docs/backtest-cascade-fade-2026-12-21.md`.

**Rota fechada (21/12/2026).** A regra de paragem, escrita antes do Cascade, aplica-se. Somando f2c, range e Cascade, foram simulados mais de 300 mil trades, e nenhuma regra é positiva antes de custos. Por isso não se testam mais hipóteses intradiárias com preço, volume e OI. Os passos 2–6 ficam suspensos. Reabrir exige uma decisão explícita do João e uma fonte de informação ainda não usada (por exemplo, o livro de ordens), com novo pré-registo. O trabalho passa para as carteiras semanais em paper (`cs-paper`).
2. Dados: velas de 1 min e prémio perp/índice no carregador. Desempate stop/alvo a 1 min.
3. Conta: travão diário (ex.: −3% no dia → parar) e limite de exposição correlacionada.
4. Pré-registo e backtest da hipótese 1 (2020-09 → 2026-05, sem o período trancado). A seguir, a 2.
5. Execução: post-only, alavancagem por moeda, verificação stop vs liquidação no `cs-order`.
6. Paper trading da primeira que passar; só depois capital real, pequeno.

## 8. Expectativa honesta

- Um edge intradiário realista em cripto é **+0,05 a +0,15 R por trade**.
- Com risco de 1% e 2–3 trades por dia, isso dá ~+0,1–0,4% por dia antes da variância. Os dias e as
  semanas negativas são normais.
- Se depois das hipóteses 1–3 nada passar, a conclusão honesta é que o intradiário com estes custos não tem
  edge acessível a retalho, e as carteiras semanais voltam a ser a via principal.
