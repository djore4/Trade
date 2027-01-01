# Pré-registo: autópsia do xsm-w e sete dias de rebalanceamento

Escrito a 2027-01-01, antes de correr. Origem: um parecer externo propôs estes dois testes e os limites de rejeição, que se adotam sem alteração. Nenhum destes testes cria uma regra nova nem conta como amostra nova.

Regra: `xsm-w` congelado, custos base 0,17% (perpétuos) e 0,30% (spot 2018–2020). Períodos: descoberta 2020-07-01 → 2026-05-31; spot 2018-01 → 2020-06; jun–nov/2026 só descritivo (já gasto).

## 1. Autópsia (descoberta)

Sharpe líquido depois de, um de cada vez:
1. remover o funding;
2. remover o resultado das moedas-semana em que a moeda deixou de negociar (sem velas ou sem volume até ao fim dos dados);
3. remover os 10% de moedas-semana com maior contribuição absoluta (preço − funding; os custos mantêm-se);
4. remarcar essas saídas a preço zero. Reportam-se duas versões: literal (longs perdem tudo, shorts ganham tudo) e adversa (só os longs perdem tudo). Decide a pior.

**Rejeita** se (2) ou (4) ficarem abaixo de 0,40, ou se (3) ficar abaixo de 0,30.

## 2. Sete dias de rebalanceamento

A mesma regra, com o início deslocado 0 a 6 dias. A original rebalanceia à quarta-feira (2020-07-01).

**Rejeita** se o mínimo dos sete Sharpes na descoberta for < 0,40, se o custo de equilíbrio mínimo for < 0,40%, ou se no spot algum dia ficar negativo. Não se adota o melhor dia.

## 3. Descritivo, sem veredicto

- Concentração: melhores moedas e melhores semanas; contributo por perna e por ano.
- Carteira dividida pelos sete dias (média simples) e a sua posição face a 100 carteiras aleatórias divididas da mesma forma.
- xsm-w por regime do BTC: alta (preço > EMA200 e EMA50 > EMA200), baixa (preço < EMA200), neutro; estado do fecho do dia anterior.
- Volatilidade-alvo de 15%, com a volatilidade dos 60 dias anteriores e exposição máxima de 2×. Uma só configuração.

## 4. Correção necessária antes de correr

O carregador corta as séries 2 dias depois de a moeda sair do universo (revisão à segunda-feira). Com rebalanceamento à quarta isto não tem efeito, mas nos outros dias a posição ficaria congelada. Passa a haver a opção `tailDays` (2 por omissão; 10 aqui). As sensibilidades já publicadas a 14 e 28 dias sofrem deste corte e são repetidas aqui com 30 dias de cauda.
