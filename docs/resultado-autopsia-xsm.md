# Autópsia do xsm-w, sete dias de rebalanceamento e leitura de dois pareceres externos (2027-01-01)

Critérios escritos antes em `docs/preregisto-autopsia-xsm.md` (commit 185f5a1). Código: `backtest/audit/autopsia.ts`, `autopsia-calib.ts`, `trancado-cauda.ts`.

## 1. Veredictos pela regra

| Teste | Resultado | Limite | |
|---|---:|---:|:---:|
| Sem moedas que deixaram de negociar (13 casos em 5 834) | Sharpe 1,08 | ≥ 0,40 | ✅ |
| Essas saídas remarcadas a zero, versão adversa | 1,04 | ≥ 0,40 | ✅ |
| Sem os 10% de posições semanais com maior impacto | **−0,36** | ≥ 0,30 | ❌ |
| Pior dos sete dias, descoberta | 0,66 | ≥ 0,40 | ✅ |
| Custo de equilíbrio no pior dia | 0,80% | ≥ 0,40% | ✅ |
| Pior dos sete dias, spot 2018–2020 | 0,51 | ≥ 0 | ✅ |

**Autópsia: REJEITA (critério 3). Sete dias: não rejeita.** Sem funding, o Sharpe é 0,92 (informativo).

## 2. O que o critério reprovado quer dizer

Calibração feita **depois** de ver o resultado: os mesmos cortes em 30 carteiras aleatórias com uma vantagem artificial de Sharpe 1,09, espalhada por igual por todas as posições.

| Sharpe depois do corte | xsm-w | Carteiras com vantagem espalhada: mín. / mediana / máx. |
|---|---:|---:|
| Sem os 10% de maior impacto | −0,36 | −0,04 / 0,92 / 2,10 |
| Sem as 5 melhores moedas | 0,45 | 0,01 / 0,34 / 0,55 |
| Sem as 10 melhores semanas | 0,43 | 0,24 / 0,43 / 0,60 |

- O critério é exigente mas distingue: 28 das 30 passam, e o xsm-w fica abaixo de todas.
- A dependência de poucas moedas ou de poucas semanas é normal. O que é anormal é o lucro estar todo nos grandes movimentos: os 10% maiores somam 107% do resultado, e os outros 90% perdem.
- Isto é o que um seguidor de tendências faz por construção. É também o que a sorte em alguns extremos produz. O teste não separa as duas coisas.
- Consequência prática: cortar ganhos cedo (take-profits parciais) iria contra a única fonte de lucro desta regra.

## 3. Os sete dias

| Dia | Descoberta | Spot 2018–2020 | Jun–nov/2026 |
|---|---:|---:|---:|
| Segunda | 0,72 | 1,01 | 0,62 |
| Terça | 1,03 | 0,94 | 0,38 |
| Quarta | 1,09 | 0,51 | 1,53 |
| Quinta | 0,66 | 1,32 | 1,30 |
| Sexta | 1,15 | 1,79 | 0,82 |
| Sábado | 1,15 | 1,38 | 0,23 |
| Domingo | 0,99 | 1,14 | −0,29 |
| **Dividida pelos sete** | **1,09** [0,28; 1,92] | **1,31** [0,08; 2,59] | **0,37** [−2,43; 3,15] |
| Percentil face a 100 aleatórias divididas | por calcular | 100 | 82 |

O 1,09 publicado não dependia do dia. O melhor dia muda de amostra para amostra, por isso não se escolhe nenhum.

## 4. Errata: o período trancado estava mal calculado

O carregador cortava os preços 2 dias depois de uma moeda sair do universo. Com rebalanceamento à segunda-feira, as moedas de saída ficavam congeladas até 5 dias (3,1% do nocional médio). O período trancado começou a uma segunda-feira.

| Jun–nov/2026 | Publicado | Corrigido |
|---|---:|---:|
| Líquido/ano, custos de 0,17% | +2,9% | **+15,0%** |
| Líquido/ano, custos de 0,30% (critério T2) | −1,6% | **+10,6%** |
| Sharpe | 0,13 | 0,62 |
| Percentil face ao acaso | 66 | 73 |
| Perna long / short, bruto | −9,4% / +15,0% | −11,7% / +29,1% |

- Com o corte antigo reproduzem-se exatamente os números publicados; a causa é esta.
- Com os preços completos, **os critérios T1, T2 e T3 passam**. A falha de 21/12 deveu-se ao erro.
- Não é confirmação: em seis meses o resultado vai de −0,29 a 1,53 só por mudar o dia.
- A descoberta (quarta-feira) não muda: 1,09. O spot passa de 1,00 para 1,01. A sensibilidade a 14 dias passa de 1,19 para 1,23 e a 28 dias de 0,27 para 0,31.
- O paper trading usa outro código, sem este corte.

## 5. Descritivo

- **Regime do BTC** (proposta do parecer A): alta 1,57 (1 299 dias), baixa 0,35 (798), neutro −1,90 (64). A diferença entre alta e baixa é de 1,2 ± 0,9: sugestiva, não provada. Em baixa a regra ainda rende +8%/ano.
- **Volatilidade-alvo de 15%:** 0,94, contra 1,01 sem ela nos mesmos dias. Não ajuda.
- **Pernas:** long +38,1%/ano de preço; short −4,4% de preço e +6,1% de funding.

## 6. Evidência externa

- Arefev (SSRN 7404139, 2026): momentum de 1 e 2 semanas em perpétuos da Binance não se distingue de zero depois de custos. Regra e universo diferentes.
- Daru Finance: momentum de 4 semanas, moedas negociáveis, 0,77%/semana líquido (t = 1,51).
- ayushk2s, «Survivorship Is the Strategy» (out/2026): a réplica pública mais próxima (28 dias, 20%, 1/σ, universo do momento, sete dias divididos). Sharpe 0,22 no top 30 e 0,41 no top 50; negativo de mar a out/2026. **Não foi citada por nenhum parecer e é o maior motivo de dúvida.** Falta explicar a diferença para o nosso 1,09 (sinal com 7/14/28 dias normalizado, revisão semanal do universo, início em 2020).
- Diferencial de funding Binance–Bybit: dois estudos públicos dão-no positivo até 2025 e praticamente nulo ou negativo em 2026, depois de custos.

## 7. A regra de dinheiro real proposta no parecer B

Prior N(0; 0,5), só o paper atualiza, média posterior ≥ 0,5 e P(S > 0) ≥ 80%. Em seis meses exige um Sharpe observado ≥ 4,5: passa em ~1% dos casos mesmo que o verdadeiro seja 1,09. Ao fim de 2 anos passa em 28%, ao fim de 5 em 66%. Protege bem contra falsos positivos, mas em junho de 2027 a resposta está decidida à partida: continuar em paper. A regra em vigor não foi alterada.
