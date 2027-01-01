# Pré-registo: o corte dos 10% fora da descoberta

Escrito a 2027-01-01, antes de correr. Proposto pelo segundo parecer do Grok: repetir o corte em dados que não entraram na descoberta e comparar com carteiras calibradas.

- **Dados:** spot 2018-01 → 2020-06 (decide) e jun → nov/2026 (só descritivo: 26 semanas).
- **Corte:** retirar os 10% de moedas-semana com maior contributo absoluto, igual à autópsia. Feito em cada um dos sete dias; conta a mediana dos sete Sharpes.
- **Comparação:** 60 carteiras aleatórias com vantagem artificial espalhada, do mesmo Sharpe do xsm-w nesse dia e período, com o mesmo corte.
- **A favor do xsm-w:** mediana > 0 **e** acima do percentil 5 das calibradas. Caso contrário, a fragilidade repete-se fora da descoberta.
- **Limites conhecidos:** ~3 moedas por perna e perna short não executável em 2018. Esta amostra já tinha sido vista com outras perguntas.
- A rejeição da autópsia mantém-se seja qual for o resultado.

---

# Resultado (2027-01-01)

Código: `backtest/audit/concentracao-fora.ts`. Sharpe depois do corte, mediana dos sete dias:

| Período | xsm-w | Calibradas: mín. / p5 / mediana / máx. | Calibradas abaixo do xsm-w |
|---|---:|---:|---:|
| Spot 2018–2020 (decide) | **−0,11** | 0,10 / 0,19 / 0,74 / 1,40 | 0 de 60 |
| Jun–nov/2026 (descritivo) | −0,10 | −0,74 / −0,48 / 0,50 / 1,52 | 8 de 60 |

**Veredicto: não passa.** A fragilidade repete-se fora da descoberta. Antes do corte, os sete dias do spot dão 0,51 a 1,79; depois, −0,53 a 0,51.

- A dependência dos grandes movimentos não foi um acidente da descoberta: é uma propriedade da regra. Isto não prova nem exclui sorte.
- As calibradas têm a vantagem espalhada por igual, o que um seguidor de tendências não tem. Ficar abaixo delas mostra concentração, não mostra ausência de vantagem.
- Consequência prática: falhar poucas posições, as que mais andam, chega para anular o lucro. A regra só faz sentido executada por inteiro.

## A regra para dinheiro real proposta pelo Grok

Probabilidade de passar, com erro-padrão do Sharpe = 1/√anos:

| Regra | Prazo | Sem vantagem | Sharpe 0,7 | Sharpe 1,0 |
|---|---|---:|---:|---:|
| Prior N(0,3; 0,6), média ≥ 0,4, P ≥ 70–75% | 12 meses | 25% | 51% | 63% |
| | 24 meses | 22% | 59% | 74% |
| Sharpe observado ≥ 0,8 | 12 meses | 21% | 46% | 58% |
| Percentil ≥ 80 face ao acaso | qualquer | 20% | 44–56% | 56–72% |
| Observado ≥ 0,8 e IC 90% exclui zero (≥ 1,65) | 12 meses | 5% | 17% | 26% |
| Idem (≥ 1,16) | 24 meses | 5% | 26% | 41% |

O parecer indicava 15–25% e 40–55% de aprovação com Sharpe 1,0, e 10–15% de falsos positivos: os números não correspondem às regras. Nenhuma regra decide bem em 12 a 24 meses. Com Sharpe 0,7 são precisos ~12,6 anos para 80% de poder a 5%. A regra em vigor não foi alterada.

## Fontes encontradas que o parecer não citava

- Castellanos Macias (SSRN 7085378, out/2026): momentum entre moedas com Sharpe líquido 0,54; falha o mínimo de 1 que o autor fixou.
- Gautam-Kanna (GitHub): 10 moedas, média de ordenações a 3/7/14/30 dias, custos de 0,20%. Sharpe 0,41 em 2024–2025, não significativo. Reversão só a 4 horas; saltar a última vela sobe o Sharpe **bruto** de ~1,7 para ~2,2. Nenhuma versão de reversão paga custos.
- Grobys e outros (FMPM 2025): uma única moeda na perna short causou uma semana de −255%. A gestão de risco melhora a versão de pesos iguais, mas a versão ponderada por capitalização continua negativa.
- Nenhuma compara diretamente o sinal com e sem divisão pela volatilidade, líquido de custos e com um universo como o nosso.
