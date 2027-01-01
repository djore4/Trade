# Página em branco: proposta (2027-01-01)

Estado: **proposta, por aprovar**. Surge de dois novos pareceres externos e de uma pesquisa de estudos públicos. Nada foi testado com os nossos dados para este documento.

## 1. O que muda e o que fica

- **Muda:** o `xsm-w` deixa de ser a estratégia a confirmar. Fica congelado em paper, só como referência.
- **Fica:** dados, custos medidos, motor de testes, pré-registo e a lista de ideias rejeitadas. Página em branco nas hipóteses, não no que já se aprendeu.

## 2. Candidatas que os estudos públicos já respondem

Só lemos resumos e excertos; são sobretudo autores independentes, sem revisão por pares.

| Ideia | O que mostram | Decisão |
|---|---|---|
| Short a novas listagens | Mediana de −22% a 30 dias nos futuros (algosys, 637 casos), mas o short não resiste: −0,81%/semana em 2026 (darwintrade), −20,2% por operação (orcajae, 515 casos), −1,27% na segunda metade (edgeornot) | Não testar como short. Serve de aviso: não comprar moedas acabadas de listar |
| Short antes de desbloqueios | +2,13% por operação fora da amostra, mas falha o critério de risco e perde em 5 de 7 meses de 2026 (SSRN 7745838); −3,08% em dados novos (goingstellar); queda quase igual à de semanas normais em 5 664 casos (bullpenbrief) | Não testar |
| Pares | Um placebo ganhou o mesmo (bamasa) | Não testar |
| Padrões gráficos | 51 642 padrões, 0 passam no fim (goingstellar) | Confirma a nossa rejeição |
| Catálogo de regras conhecidas | 457 tentativas, 0 passam (goingstellar) | Confirma a nossa rejeição |
| Tendência lenta | Uma família sobrevive entre 16 (albustudio); momentum 28 dias com Sharpe 1,34 na Binance e 1,50 na Hyperliquid (davidjcooper) | Já coberta pelo paper atual |

O resultado do davidjcooper contraria a faixa de 0,2 a 0,5 que tínhamos tirado de outras três fontes. A evidência externa sobre momentum é mista, não uniformemente fraca.

## 3. A melhor candidata com informação que ainda não usámos

Composição diária de quatro sinais de microestrutura por moeda, com a exposição ao BTC coberta e posse de 15 dias (SSRN 7780918, resumido em aperiodic.io). Fora da amostra (jun/2023 → nov/2026): Sharpe líquido 0,80, t = 2,13, equilíbrio a 0,38% de rotação.

**Não cumpre as regras da secção 4**, depois de lido o resumo dos autores:

- Nenhum dos quatro sinais é significativo sozinho na segunda metade; o erro-padrão do Sharpe é 0,66.
- Em velas diárias, 0 de 194 medidas mantêm o sinal em todos os anos e em 90% dos contratos.
- Com Sharpe 0,80 são precisos ~9,7 anos para 80% de poder. Há ~6,4, e os autores já os usaram todos até novembro de 2026.
- Os autores vendem estes dados. Sem a cobertura do BTC, o resultado líquido é −0,01.

## 4. Regras de admissão

1. Alguém identificável paga, e há razão para continuar a pagar.
2. Usa informação que as nossas velas não contêm.
3. Custo de equilíbrio de pelo menos o dobro do custo real.
4. Dados suficientes para 80% de poder no Sharpe que justifica o esforço.
5. Antes de correr, procura-se se alguém já a testou.
6. Uma configuração, uma corrida, critério escrito antes.

A regra 4 exige, na prática, um Sharpe esperado de pelo menos ~1: pede ~6,2 anos de dados, e há ~6,4.

## 5. Conclusão

**Nenhuma candidata conhecida passa.** Recomenda-se fechar a procura ativa de edge, deixar o paper correr sem mexer e começar a página em branco pelo assistente de disciplina e risco, sem prometer vantagem nos sinais. Reabre-se só com uma ideia que cumpra as seis regras.
