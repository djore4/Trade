# Widget Android do Asset Manager

App mínima que só tem um widget para o ecrã inicial com o resumo do separador **Portefólio**: valor total, resultado vs investido (e subida para breakeven), variação 24h e alocação por ativo (futuros por cripto + USDT livre).

- **Dados:** função `am-widget` do Supabase (`supabase/functions/am-widget`), que usa o mesmo cálculo da app (`lib/summary.js`).
- **Atualização:** só ao tocar em ↻ (sem atualizações automáticas).
- **Privacidade:** o olho (ou tocar no valor) alterna entre mostrar os montantes e só as percentagens.
- **Abrir a app:** tocar em PORTEFÓLIO abre o endereço configurado (a PWA).
- **Tamanhos:** 4×3 mostra as linhas por ativo; mais baixo (Android 12+) mostra só o resumo e a barra de alocação.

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
