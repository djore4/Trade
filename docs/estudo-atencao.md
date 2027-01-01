# Estudo: índice de atenção do público (`atencao-v1`)

01/01/2027. Regras em `docs/preregisto-atencao.md`, escritas antes de calcular. Reproduzir: `python3 backtest/atencao/dados.py && python3 backtest/atencao/estudo.py` (e `robustez.py`).

**Veredicto: falhou os 4 gates. Pela regra escrita antes, o projeto pára aqui como indicador de alerta.**

![Atenção e preço](estudo-atencao.png)

> **Nota:** este estudo avaliou o índice como alerta preditivo. O objetivo do utilizador é outro: relatar o interesse quando ele existe. Para isso ver `docs/relatorio-interesse-2026-12-30.md`.

## Gates

| Gate | Exigido | Resultado | |
|---|---|---|---|
| 1. Distingue fases | P ≥ 80 em metade dos topos; P ≤ 50 em metade dos fundos | 2 de 5 topos; 3 de 4 fundos | Falha |
| 2. Despertar útil | 60% de acerto e +15 pontos face a um dia qualquer | 40% (2 de 5) contra 59% | Falha |
| 3. Acrescenta ao preço | Bater a média de 200 dias | 40% contra 73% (n=11); mediana a 180 dias −8% contra +48% | Falha |
| 4. Serve para sair | Retorno após euforia abaixo do normal | +104% contra +16% | Falha |

## Topos e fundos

P = percentil da atenção face aos 2 anos anteriores.

| | Data | BTC | P médio |
|---|---|---|---|
| Topo | 16/12/2017 | 19 650 | 83 |
| Fundo | 15/12/2018 | 3 183 | 5 |
| Topo | 26/06/2019 | 12 927 | 14 |
| Fundo | 12/03/2020 | 4 857 | 10 |
| Topo | 13/04/2021 | 63 588 | 95 |
| Fundo | 20/07/2021 | 29 796 | 74 |
| Topo | 08/11/2021 | 67 555 | 72 |
| Fundo | 21/11/2022 | 15 760 | 13 |
| Topo | 06/10/2025 | 124 720 | 71 |
| Mínimo em aberto | 05/12/2026 | 43 021 | 42 (janela incompleta) |

## Alertas "despertar"

| Data | BTC | Máximo em 180 dias | Aos 180 dias |
|---|---|---|---|
| 07/04/2017 | 1 194 | +314% | +253% |
| 29/12/2017 | 14 565 | +17% | −58% |
| 18/01/2021 | 36 624 | +74% | −14% |
| 31/03/2024 | 71 289 | +0% | −8% |
| 13/12/2024 | 101 429 | +10% | +7% |

## Sensibilidade

Nenhuma variante muda o veredicto, que foi fixado com 1,5×. Com 1,25× o acerto sobe para 57% (n=7), ou 83% sem controlo (n=6); com 2×, 67% (n=3) e 75% (n=4). Amostras destas oscilam com um único caso, e escolher agora a melhor seria ajustar ao passado.

## Altcoins

Variações a 28 dias, média das 28 fases de amostragem (exploratório, feito depois dos gates; IC 95% de cerca de ±0,17 no período todo):

| Atenção → mês seguinte | Tudo | 2016–18 | 2019–22 | 2023–26 |
|---|---|---|---|---|
| ETH/BTC | 0,21 | 0,35 | 0,02 | 0,21 |
| BTC | 0,05 | 0,10 | 0,15 | −0,03 |

É o único indício que sobra: fraco, ausente em 2019–22 e encontrado entre vários testes. Não é edge.

## Comparação com o "Social Risk" do Into the Cryptoverse

Valores ditos pelo autor em vídeo (transcrições automáticas): acima de 0,8 em 2017–18, 0,3–0,4 em 2019, acima de 0,9 em 2021, 0,009 em abril de 2025. Não publica pesos nem fórmula. O índice daqui conta a mesma história em 2017, 2019 e 2021; em 2025 o deles é muito mais baixo do que o nosso percentil. Também o deles esteve baixo em 2019 e em meados de 2025, antes de quedas superiores a 60%.

## Limites

- Só Wikipedia. Google Trends e App Store ficaram de fora por falta de acesso ou de histórico; podiam dar outro resultado.
- A Wikipedia perde leitores para a IA; o controlo compensa só parte.
- O teste não era cego (ver pré-registo) e há poucos ciclos.
