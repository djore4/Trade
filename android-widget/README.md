# Widget Android do Asset Manager

App mínima que só tem um widget para o ecrã inicial com o resumo do separador **Portefólio**: valor total, resultado vs investido (e subida para breakeven), variação 24h, gráfico de evolução (24H/1W/1M/6M) e alocação por ativo (futuros por cripto + USDT livre) com cabeçalho e, por ativo, peso, valor da posição e variação 24h em moeda e %.

- **Dados:** função `am-widget` do Supabase (`supabase/functions/am-widget`), que usa o mesmo cálculo da app (`lib/summary.js`).
- **Atualização:** só ao tocar em ↻ (sem atualizações automáticas).
- **Privacidade:** o olho (ou tocar no valor) alterna entre mostrar os montantes e só as percentagens.
- **Moeda:** o botão €/$/₿ alterna entre euro, dólar e bitcoin (o gráfico usa o câmbio de cada ponto).
- **Gráfico:** 24H/1W/1M/6M muda o período sem ir à rede (o resumo traz as quatro séries).
- **Abrir a app:** tocar em PORTEFÓLIO abre o endereço configurado (a PWA).
- **Tamanhos:** o conteúdo e a letra ajustam-se ao tamanho real do widget. Por ordem, à medida que cresce: resumo → barra de alocação com legenda → gráfico → linhas por ativo (até 10). Os ativos só se agrupam em "Outros" quando não cabem nem em linhas nem na legenda. A barra e o gráfico são desenhados ao tamanho exato.

## Instalar
1. Descarregar `AssetsWidget.apk` da release **widget-latest** do repositório (gerada pelo workflow *Android widget*).
2. Abrir o ficheiro no telemóvel e permitir a instalação de origem desconhecida.
3. Abrir a app **Assets Widget**, introduzir o código de acesso (o mesmo da app) e tocar em *Guardar e testar*.
4. Toque longo no ecrã inicial › Widgets › Assets Widget.

## Compilar
`./gradlew testDebugUnitTest assembleRelease` (JDK 17+, Android SDK 35). Os testes desenham o widget com um resumo real e guardam `app/build/widget-*.png`.

## Assinatura
Todos os APKs têm de ser assinados com a **mesma chave**, para cada versão nova instalar por cima da anterior sem perder a configuração. Como o repositório é público, a chave não está nele:
- **GitHub Actions:** secrets do repositório `WIDGET_KEYSTORE_B64` (a keystore em base64) e `WIDGET_KEYSTORE_PASS` (a palavra-passe).
- **Local:** `WIDGET_KEYSTORE=/caminho/widget.keystore WIDGET_KEYSTORE_PASS=… ./gradlew assembleRelease` (ou `app/widget.keystore`, ignorado pelo git).

Sem a chave, o APK sai sem assinatura e o Android não o instala.
