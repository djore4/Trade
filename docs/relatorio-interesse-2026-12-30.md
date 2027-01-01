# Relatório de interesse e adoção: 30/12/2026

**Estado: ADORMECIDO** (17 em 100 face ao último ano). BTC a 49,9 mil, −15% em 28 dias.

Descreve o presente, não prevê. Reproduzir: `python3 backtest/atencao/relatorio.py` (os ficheiros do LunarCrush são exportados à mão para `backtest/.cache/atencao/lunarcrush`).

![Interesse por cripto](relatorio-interesse.png)

| Bloco | Posição no último ano | Detalhe (média de 7 dias, face aos 30 dias anteriores) |
|---|---|---|
| Pesquisa | 11 | "Bitcoin" na Wikipedia: 3 952 leituras/dia, −26% |
| X | 1 | Posts novos sobre Bitcoin: 12 724/dia, −46%; interações: 36 M/dia, −55% |
| Vídeo | 38 | YouTube, interações sobre Bitcoin: 23 M/dia, −22% |
| Seguidores | 20 | 6 contas do setor: +481/dia, depois de −2 052/dia |

Os 30 dias de comparação incluem o crash de dezembro e a semana medida é a do Natal: parte da queda é disso. Excluídos 4 dias do X (24 a 27/12) por provável falha de recolha.

## Como lê

- **Posição:** percentil da média de 7 dias no último ano. 95+ pico, 80+ alto, abaixo de 20 baixo.
- **Adoção:** pesquisa e seguidores ambos ≥ 80.
- **Barulho sem adoção:** pesquisa ou X ≥ 70, com seguidores ≤ 20.
- **Interesse alto:** dois ou mais blocos ≥ 80. **Adormecido:** média dos blocos ≤ 30. Resto: normal.

Contas: coinbase, binance, saylor, BitcoinMagazine, ethereum, Cointelegraph.

## Limites

- Só há uma onda de adoção no histórico utilizável (nov/2024 a jan/2025). As regras não foram provadas noutros ciclos.
- Google: só a lista de temas em alta é acessível, não o volume. Procuras em IA: não há dados públicos medidos.
- App Store e ranking de sites só ganham histórico a partir do dia em que começarem a ser guardados.
- Os seguidores podem cair por limpeza de bots, não só por perda de interesse.
