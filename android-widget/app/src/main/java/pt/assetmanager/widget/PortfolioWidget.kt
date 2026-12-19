package pt.assetmanager.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.min

/**
 * Widget do portefólio. Mostra o último resumo guardado; ↻ pede um novo (RefreshWorker); o olho (ou tocar no valor)
 * alterna entre mostrar os montantes e só as percentagens; €/$/₿ muda a moeda; 24H/1W/1M/6M muda o período do gráfico
 * (sem ir à rede: o resumo já traz as quatro séries); tocar no título abre a app (PWA).
 *
 * O conteúdo adapta-se ao tamanho real do widget (plan()): letra proporcional, gráfico e linhas por ativo só quando
 * cabem, e as imagens (barra e gráfico) desenhadas ao tamanho exato em píxeis, para não ficarem esticadas.
 */
class PortfolioWidget : AppWidgetProvider() {

    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) = render(ctx, mgr, ids)

    override fun onAppWidgetOptionsChanged(ctx: Context, mgr: AppWidgetManager, id: Int, opts: Bundle) = render(ctx, mgr, intArrayOf(id))

    override fun onReceive(ctx: Context, intent: Intent) {
        super.onReceive(ctx, intent)
        val s = Store(ctx)
        when (intent.action) {
            ACTION_REFRESH -> {
                if (s.secret.isBlank()) { openSettings(ctx); return }
                s.loading = true; s.error = null; updateAll(ctx); RefreshWorker.enqueue(ctx)
            }
            ACTION_TOGGLE -> { s.hidden = !s.hidden; updateAll(ctx) }
            ACTION_CUR -> { s.cur = CURS[(CURS.indexOf(s.cur) + 1).mod(CURS.size)]; updateAll(ctx) }
            ACTION_RANGE -> { intent.getStringExtra("r")?.takeIf { r -> RANGES.any { it.first == r } }?.let { s.range = it; updateAll(ctx) } }
        }
    }

    /** Disposição para um tamanho (dp): escala da letra e o que cabe. Alturas estimadas por excesso para nada ficar cortado. */
    internal data class Plan(val s: Float, val cw: Float, val bar: Boolean, val chart: Boolean, val chartH: Float, val rows: Int, val legend: Int, val amt: Boolean)

    companion object {
        const val ACTION_REFRESH = "pt.assetmanager.widget.REFRESH"
        const val ACTION_TOGGLE = "pt.assetmanager.widget.TOGGLE"
        const val ACTION_CUR = "pt.assetmanager.widget.CUR"
        const val ACTION_RANGE = "pt.assetmanager.widget.RANGE"
        private val CURS = listOf("EUR", "USD", "BTC")
        private val RANGES = listOf("24h" to "24H", "1w" to "1W", "1m" to "1M", "6m" to "6M")
        private val RANGE_TXT = mapOf("24h" to "24 h", "1w" to "semana", "1m" to "mês", "6m" to "6 meses")

        // cores (tema escuro da app) e paleta da alocação (PAL do index.html, modo Ativo)
        private val TEXT = Color.parseColor("#ededf2"); private val MUT = Color.parseColor("#8a8a97")
        private val GREEN = Color.parseColor("#2ecc8f"); private val RED = Color.parseColor("#ff5d6c"); private val AMBER = Color.parseColor("#f5b83d")
        private val LINE = Color.parseColor("#25252d")
        private val PAL = listOf("#5b8cff", "#f7931a", "#2ecc8f", "#b08cff", "#ff6b8a", "#39c5d4", "#e8c547", "#8a8a97").map { Color.parseColor(it) }
        // até 10 linhas por ativo; só se agrupa em "Outros" o que não couber
        private val ROWS = listOf(
            intArrayOf(R.id.row0, R.id.r0dot, R.id.r0lab, R.id.r0w, R.id.r0v, R.id.r0a, R.id.r0d),
            intArrayOf(R.id.row1, R.id.r1dot, R.id.r1lab, R.id.r1w, R.id.r1v, R.id.r1a, R.id.r1d),
            intArrayOf(R.id.row2, R.id.r2dot, R.id.r2lab, R.id.r2w, R.id.r2v, R.id.r2a, R.id.r2d),
            intArrayOf(R.id.row3, R.id.r3dot, R.id.r3lab, R.id.r3w, R.id.r3v, R.id.r3a, R.id.r3d),
            intArrayOf(R.id.row4, R.id.r4dot, R.id.r4lab, R.id.r4w, R.id.r4v, R.id.r4a, R.id.r4d),
            intArrayOf(R.id.row5, R.id.r5dot, R.id.r5lab, R.id.r5w, R.id.r5v, R.id.r5a, R.id.r5d),
            intArrayOf(R.id.row6, R.id.r6dot, R.id.r6lab, R.id.r6w, R.id.r6v, R.id.r6a, R.id.r6d),
            intArrayOf(R.id.row7, R.id.r7dot, R.id.r7lab, R.id.r7w, R.id.r7v, R.id.r7a, R.id.r7d),
            intArrayOf(R.id.row8, R.id.r8dot, R.id.r8lab, R.id.r8w, R.id.r8v, R.id.r8a, R.id.r8d),
            intArrayOf(R.id.row9, R.id.r9dot, R.id.r9lab, R.id.r9w, R.id.r9v, R.id.r9a, R.id.r9d),
        )
        private val HDR = intArrayOf(R.id.hdr, R.id.hDot, R.id.hLab, R.id.hW, R.id.hV, R.id.hA, R.id.hD)
        private const val MAX_ROWS = 10
        private val CHIPS = intArrayOf(R.id.c0, R.id.c1, R.id.c2, R.id.c3)

        fun updateAll(ctx: Context) {
            val mgr = AppWidgetManager.getInstance(ctx)
            render(ctx, mgr, mgr.getAppWidgetIds(ComponentName(ctx, PortfolioWidget::class.java)))
        }

        private fun openSettings(ctx: Context) =
            ctx.startActivity(Intent(ctx, SettingsActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

        private fun broadcast(ctx: Context, action: String, code: Int, range: String? = null) = PendingIntent.getBroadcast(
            ctx, code, Intent(ctx, PortfolioWidget::class.java).setAction(action).apply { if (range != null) putExtra("r", range) },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

        // ── formatação pt-PT (como a app: espaço nos milhares, vírgula decimal, sinal "−"; US$ e ₿ como money() da app) ──
        private val SYM = DecimalFormatSymbols(Locale("pt", "PT")).apply { groupingSeparator = '\u202F'; decimalSeparator = ',' }
        private fun num(v: Double, d: Int) = DecimalFormat(if (d > 0) "#,##0." + "0".repeat(d) else "#,##0", SYM).format(abs(v))
        private fun absMoney(v: Double, cur: String, d: Int) = when (cur) {
            "BTC" -> "₿" + num(v, if (abs(v) >= 1) 4 else 6)
            "USD" -> num(v, d) + " US$"
            else -> num(v, d) + " €"
        }
        private fun money(v: Double, cur: String, d: Int = 0) = (if (v < 0) "−" else "") + absMoney(v, cur, d)
        private fun smoney(v: Double, cur: String, d: Int = 0) = (if (v >= 0) "+" else "−") + absMoney(v, cur, d)
        private fun pct(v: Double, d: Int = 1) = (if (v >= 0) "+" else "−") + num(v, d) + "%"
        private fun col(v: Double) = if (v >= 0) GREEN else RED
        private fun hideTxt(cur: String) = when (cur) { "BTC" -> "₿••••"; "USD" -> "•••• US$"; else -> "•••• €" }
        private fun curSym(cur: String) = when (cur) { "BTC" -> "₿"; "USD" -> "$"; else -> "€" }

        private fun SpannableStringBuilder.add(text: String, color: Int): SpannableStringBuilder {
            val a = length; append(text); setSpan(ForegroundColorSpan(color), a, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE); return this
        }

        private fun render(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
            ids.forEach { id ->
                val o = mgr.getAppWidgetOptions(id)
                val views = if (Build.VERSION.SDK_INT >= 31) {
                    @Suppress("DEPRECATION") val sizes = o.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
                    // Android 12+: uma vista desenhada para cada tamanho real (retrato e paisagem); o sistema usa a que corresponde
                    if (!sizes.isNullOrEmpty()) RemoteViews(sizes.distinct().take(4).associateWith { build(ctx, it.width, it.height) })
                    else build(ctx, portraitW(o), portraitH(o))
                } else build(ctx, portraitW(o), portraitH(o))
                mgr.updateAppWidget(id, views)
            }
        }
        private fun portraitW(o: Bundle) = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).takeIf { it > 0 }?.toFloat() ?: 330f
        private fun portraitH(o: Bundle) = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).takeIf { it > 0 }?.toFloat() ?: 230f

        internal fun plan(wDp: Float, hDp: Float, slices: Int, hasChart: Boolean = true, legendNeed: Int = 2): Plan {
            val cw = wDp - 28f
            val s = min(cw / 300f, hDp / 260f).coerceIn(0.9f, 1.3f)
            fun lh(size: Float) = size * s * 1.42f   // inclui a fonte de recurso do ₿, mais alta
            var a = hDp - 24f - 28f - (2f + 30f * s * 1.42f) - 2 * lh(14f)     // padding, cabeçalho, valor, 2 linhas
            val barB = 8f + 8f * s; val rowH = lh(13f) + 3f; val legH = lh(12f); val hdrH = lh(10.5f) + 4f   // cabeçalho das linhas
            val chipRow = lh(12.5f) + 6f + 4f; val chartMin = 8f + chipRow + 46f
            val bar = slices > 0 && a >= barB
            if (bar) a -= barB
            var chart = false; var rows = 0; var leg = 0; var ch = 0f
            // Prioridade: ver todos os ativos. Linhas por ativo (com a variação de cada um) se couberem todas; senão a legenda
            // compacta se couber inteira; só em último caso linhas com "Outros" (ou a legenda encurtada).
            val maxRows = min(slices, MAX_ROWS); val need = legendNeed.coerceAtLeast(1)
            fun choose(space: Float, floorSpace: Float, minRowsForOutros: Int) {
                val n = floor((space - hdrH) / rowH).toInt(); val nF = floor((floorSpace - hdrH) / rowH).toInt()
                val l = floor((space - 3f) / legH).toInt(); val lF = floor((floorSpace - 3f) / legH).toInt()
                when {
                    slices <= MAX_ROWS && n >= slices -> rows = slices
                    slices <= MAX_ROWS && nF >= slices -> rows = slices
                    l >= need -> leg = need
                    lF >= need -> leg = need
                    min(n, maxRows) >= minRowsForOutros -> rows = min(n, maxRows)
                    else -> leg = l.coerceIn(0, need)
                }
            }
            // o gráfico pode baixar até chartFloor se isso mostrar todos os ativos (sem "Outros") ou a legenda inteira
            val chartFloor = 8f + chipRow + 32f
            if (hasChart && a >= chartFloor + (if (bar) min(need, 2) * legH + 3f else 0f)) {
                chart = true
                if (bar) { choose(a - chartMin, a - chartFloor, 3); if (rows == 0 && leg == 0) leg = 1 }
                ch = a - 8f - chipRow - rows * rowH - (if (rows > 0) hdrH else 0f) - leg * legH - (if (leg > 0) 3f else 0f)
            } else if (bar) choose(a, a, 2)
            return Plan(s, cw, bar, chart, ch, rows, leg, cw >= 280f)
        }

        private fun RemoteViews.size(id: Int, dp: Float) = setTextViewTextSize(id, TypedValue.COMPLEX_UNIT_DIP, dp)
        private fun RemoteViews.width(id: Int, dp: Float) { if (Build.VERSION.SDK_INT >= 31) setViewLayoutWidth(id, dp, TypedValue.COMPLEX_UNIT_DIP) }

        /** Monta o widget para um tamanho (dp) a partir do estado guardado (separado de render() para os testes o desenharem). */
        internal fun build(ctx: Context, wDp: Float = 330f, hDp: Float = 230f): RemoteViews {
            val s = Store(ctx)
            val v = RemoteViews(ctx.packageName, R.layout.widget)
            val dens = ctx.resources.displayMetrics.density.coerceAtMost(3f)
            val open = PendingIntent.getActivity(ctx, 3, Intent(Intent.ACTION_VIEW, Uri.parse(s.appUrl)), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            v.setOnClickPendingIntent(R.id.title, open)
            v.setOnClickPendingIntent(R.id.refresh, broadcast(ctx, ACTION_REFRESH, 1))
            v.setOnClickPendingIntent(R.id.toggle, broadcast(ctx, ACTION_TOGGLE, 2))
            v.setOnClickPendingIntent(R.id.value, broadcast(ctx, ACTION_TOGGLE, 2))
            v.setOnClickPendingIntent(R.id.cur, broadcast(ctx, ACTION_CUR, 5))
            RANGES.forEachIndexed { i, r -> v.setOnClickPendingIntent(CHIPS[i], broadcast(ctx, ACTION_RANGE, 10 + i, r.first)) }
            v.setImageViewResource(R.id.toggle, if (s.hidden) R.drawable.ic_eye_off else R.drawable.ic_eye)

            val d = s.lastJson?.let { runCatching { JSONObject(it) }.getOrNull() }
            val alloc = d?.optJSONArray("alloc") ?: JSONArray()
            val hist = d?.optJSONObject("hist")?.optJSONObject(s.range)
            // linhas que a legenda compacta precisa para mostrar todos os ativos (≈ 0,62 em por carácter, com folga para a quebra de linha)
            // medida com o texto real (mesma letra e largura que a legenda vai ter)
            val sEst = min((wDp - 28f) / 300f, hDp / 260f).coerceIn(0.9f, 1.3f)
            val legText = (0 until alloc.length()).joinToString("  ") { i -> alloc.optJSONObject(i).let { o -> "● " + o.optString("label") + " " + num(o.optDouble("w"), 0) + "%" } }
            val legNeed = android.text.StaticLayout.Builder.obtain(legText, 0, legText.length,
                android.text.TextPaint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 12f * sEst * dens }, ((wDp - 28f) * dens).toInt().coerceAtLeast(1))
                .build().lineCount.coerceIn(1, 4)
            val p = plan(wDp, hDp, alloc.length(), d?.has("hist") == true, legNeed)

            // letra proporcional ao tamanho
            listOf(R.id.title, R.id.`when`).forEach { v.size(it, 12f * p.s) }
            v.size(R.id.value, 30f * p.s); v.size(R.id.pnl, 14f * p.s); v.size(R.id.d24, 14f * p.s)
            v.size(R.id.cur, 17f * p.s); v.size(R.id.chDelta, 12.5f * p.s); CHIPS.forEach { v.size(it, 12.5f * p.s) }
            v.size(R.id.legend, 12f * p.s)
            ROWS.forEach { r -> v.size(r[1], 10f * p.s); (2..6).forEach { v.size(r[it], 13f * p.s) } }
            (2..6).forEach { v.size(HDR[it], 10.5f * p.s) }
            val sections = listOf(R.id.chartBox, R.id.bar, R.id.legend, R.id.hdr)

            if (s.secret.isBlank() && d == null) {
                v.setTextViewText(R.id.value, "Configurar")
                v.setTextViewText(R.id.pnl, "Abre a app Assets Widget e introduz o código de acesso.")
                v.setTextViewText(R.id.d24, ""); v.setTextViewText(R.id.`when`, "")
                v.setOnClickPendingIntent(R.id.value, PendingIntent.getActivity(ctx, 4,
                    Intent(ctx, SettingsActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
                sections.forEach { v.setViewVisibility(it, View.GONE) }
                ROWS.forEach { v.setViewVisibility(it[0], View.GONE) }
                return v
            }

            // linha de estado: hora dos dados, a atualizar, erro ou dados parciais
            val at = d?.optLong("at", 0L) ?: 0L
            val hh = if (at > 0) java.text.SimpleDateFormat(if (System.currentTimeMillis() - at < 20 * 3600_000L) "HH:mm" else "d MMM HH:mm", Locale("pt", "PT")).format(at) else ""
            val warn = d != null && ((d.optJSONArray("warnings")?.length() ?: 0) > 0 || d.optJSONObject("d24")?.optBoolean("partial") == true)
            val st = SpannableStringBuilder()
            when {
                s.loading -> st.add("a atualizar…", MUT)
                s.error != null -> st.add("⚠ ${s.error}", AMBER).add(if (hh.isNotEmpty()) " · $hh" else "", MUT)
                else -> { st.add(if (hh.isNotEmpty()) hh else "toca em ↻", MUT); if (warn) st.add(" · ⚠ parcial", AMBER) }
            }
            v.setTextViewText(R.id.`when`, st)
            if (d == null) {
                v.setTextViewText(R.id.cur, curSym(s.cur))
                sections.forEach { v.setViewVisibility(it, View.GONE) }
                ROWS.forEach { v.setViewVisibility(it[0], View.GONE) }
                return v
            }

            // moeda: o servidor manda tudo em EUR + câmbio atual (EUR/USD, BTC/USD); sem câmbio fica em EUR
            val fx = d.optJSONObject("fx")
            val eurusd = fx?.optDouble("eurusd", Double.NaN) ?: Double.NaN; val btcusd = fx?.optDouble("btcusd", Double.NaN) ?: Double.NaN
            val cur = when {
                s.cur == "USD" && eurusd > 0 -> "USD"
                s.cur == "BTC" && eurusd > 0 && btcusd > 0 -> "BTC"
                else -> "EUR"
            }
            val k = when (cur) { "USD" -> eurusd; "BTC" -> eurusd / btcusd; else -> 1.0 }
            v.setTextViewText(R.id.cur, curSym(cur)); v.setTextColor(R.id.cur, if (cur == "EUR") MUT else TEXT)

            val hide = s.hidden
            val value = d.optDouble("value") * k; val pnl = d.optDouble("pnl") * k; val pc = d.optDouble("pct")
            v.setTextViewText(R.id.value, if (hide) hideTxt(cur) else money(value, cur, 2))

            val pl = SpannableStringBuilder()
            if (!hide) pl.add(smoney(pnl, cur) + " · ", col(pnl))
            pl.add(pct(pc), col(pnl)).add(" vs investido", MUT)
            if (!d.isNull("breakeven")) pl.add(" · +" + num(d.optDouble("breakeven"), 1) + "% p/ breakeven", AMBER)
            v.setTextViewText(R.id.pnl, pl)

            val dd = d.optJSONObject("d24")
            val q = SpannableStringBuilder().add("24h ", MUT)
            if (dd == null) q.add("—", MUT) else {
                val a = dd.optDouble("amt") * k; if (!hide) q.add(smoney(a, cur) + " · ", col(a)); q.add(pct(dd.optDouble("pct"), 2), col(a))
            }
            v.setTextViewText(R.id.d24, q)

            // ── gráfico de evolução ──
            v.setViewVisibility(R.id.chartBox, if (p.chart) View.VISIBLE else View.GONE)
            if (p.chart) {
                RANGES.forEachIndexed { i, r ->
                    val on = r.first == s.range
                    v.setTextViewText(CHIPS[i], r.second)
                    v.setTextColor(CHIPS[i], if (on) TEXT else MUT)
                    v.setInt(CHIPS[i], "setBackgroundResource", if (on) R.drawable.chip_on else 0)
                }
                val ser = hist?.let { series(it, cur, eurusd, btcusd) }
                if (ser == null || ser.size < 2) {
                    v.setTextViewText(R.id.chDelta, "sem histórico (${RANGE_TXT[s.range]})")
                    v.setViewVisibility(R.id.chart, View.INVISIBLE)
                    v.setImageViewBitmap(R.id.chart, Bitmap.createBitmap((p.cw * dens).toInt().coerceAtLeast(2), (p.chartH * dens).toInt().coerceAtLeast(2), Bitmap.Config.ALPHA_8))
                } else {
                    val dl = ser.last() - ser.first(); val dp = if (ser.first() != 0.0) dl / ser.first() * 100 else 0.0
                    val t = SpannableStringBuilder()
                    if (!hide) t.add(smoney(dl, cur) + " · ", col(dl))
                    t.add(pct(dp, 2), col(dl)).add(" · " + RANGE_TXT[s.range], MUT)
                    v.setTextViewText(R.id.chDelta, t)
                    val cost = d.optDouble("cost", Double.NaN).takeIf { it > 0 }?.times(k)
                    v.setViewVisibility(R.id.chart, View.VISIBLE)
                    v.setImageViewBitmap(R.id.chart, chart(ser, cost, (p.cw * dens).toInt(), (p.chartH * dens).toInt(), dens, p.s,
                        if (hide) null else { x -> money(x, cur) }))
                }
            }

            // ── alocação: barra + linhas por ativo (ou legenda compacta quando não há espaço para as linhas) ──
            // prior = valor há 24 h das posições com dados (base da %); d24 null = sem histórico
            data class Sl(val label: String, val w: Double, val value: Double, val d24: Double?, val prior: Double, val color: Int)
            val all = (0 until alloc.length()).map { i ->
                val o = alloc.getJSONObject(i); val x = if (o.isNull("d24")) null else o.optDouble("d24")
                Sl(o.optString("label"), o.optDouble("w"), o.optDouble("value"), x, o.optDouble("value") - (x ?: 0.0), PAL[i % PAL.size])
            }
            val slots = if (p.rows > 0) p.rows else all.size   // legenda: todos (o texto quebra/encurta sozinho)
            val shown = if (all.size <= slots) all else all.take(slots - 1) + all.drop(slots - 1).let { rest ->
                val known = rest.filter { it.d24 != null }
                Sl("Outros", rest.sumOf { it.w }, rest.sumOf { it.value }, if (known.isEmpty()) null else known.sumOf { it.d24!! }, known.sumOf { it.prior }, MUT)
            }
            v.setViewVisibility(R.id.bar, if (p.bar) View.VISIBLE else View.GONE)
            if (p.bar) v.setImageViewBitmap(R.id.bar, bar(all.map { it.w to it.color }, (p.cw * dens).toInt(), (8f * p.s * dens).toInt()))
            v.setViewVisibility(R.id.legend, if (p.legend > 0) View.VISIBLE else View.GONE)
            if (p.legend > 0) {
                v.setInt(R.id.legend, "setMaxLines", p.legend)
                val lg = SpannableStringBuilder()
                shown.forEachIndexed { i, sl -> if (i > 0) lg.append("  "); lg.add("● ", sl.color).add(sl.label + " ", TEXT).add(num(sl.w, 0) + "%", MUT) }
                v.setTextViewText(R.id.legend, lg)
            }
            // ── linhas por ativo: Ativo · Peso · Valor · 24h (moeda) · 24h % ──
            val rs = if (p.rows > 0) shown.take(p.rows) else emptyList()
            val wT = rs.map { num(it.w, 1) + "%" }
            val vT = rs.map { money(it.value * k, cur) }
            val known = { sl: Sl -> sl.d24 != null && sl.prior > 0 }
            val aT = rs.map { if (known(it)) smoney(it.d24!! * k, cur) else "—" }
            val dT = rs.map { if (known(it)) pct(it.d24!! / it.prior * 100) else "—" }
            // larguras das colunas medidas pelo texto real (Android 12+); o nome do ativo fica com o resto.
            // Se o nome ficar apertado (< 72 dp), sai primeiro a variação em moeda (a % fica sempre).
            var showVal = !hide; var showAmt = !hide
            var cW = floatArrayOf(52f, 72f, 72f, 56f)   // larguras do layout (Android ≤ 11)
            if (Build.VERSION.SDK_INT >= 31 && rs.isNotEmpty()) {
                val tp = android.text.TextPaint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 13f * p.s * dens }
                val tb = android.text.TextPaint(tp).apply { isFakeBoldText = true }
                val hp = android.text.TextPaint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 10.5f * p.s * dens; letterSpacing = 0.06f }
                fun w(t: List<String>, h: String, paint: Paint) = maxOf(t.maxOf { paint.measureText(it) }, hp.measureText(h)) / dens + 8f * p.s
                cW = floatArrayOf(w(wT, "PESO", tb), w(vT, "VALOR", tp), w(aT, "24H", tp), w(dT, "24H %", tp))
            } else if (p.cw < 300f) showAmt = false
            fun labelSpace() = p.cw - 16f * p.s - cW[0] - (if (showVal) cW[1] else 0f) - (if (showAmt) cW[2] else 0f) - cW[3]
            if (labelSpace() < 72f) showAmt = false
            if (labelSpace() < 60f) showVal = false
            val vis = { b: Boolean -> if (b) View.VISIBLE else View.GONE }
            v.setViewVisibility(R.id.hdr, vis(rs.isNotEmpty()))
            val colIdx = intArrayOf(3, 4, 5, 6)
            (ROWS + listOf(HDR)).forEach { r ->
                colIdx.forEachIndexed { j, c -> v.width(r[c], cW[j]) }
                v.width(r[1], 16f * p.s)
                v.setViewVisibility(r[4], vis(showVal)); v.setViewVisibility(r[5], vis(showAmt))
            }
            v.setTextViewText(R.id.hD, if (showAmt) "%" else "24H %")
            ROWS.forEachIndexed { i, r ->
                val sl = rs.getOrNull(i)
                if (sl == null) { v.setViewVisibility(r[0], View.GONE); return@forEachIndexed }
                v.setViewVisibility(r[0], View.VISIBLE)
                v.setTextColor(r[1], sl.color)
                v.setTextViewText(r[2], sl.label)
                v.setTextViewText(r[3], wT[i])
                v.setTextViewText(r[4], vT[i])
                val c = if (!known(sl) || abs(sl.d24!!) < 0.005) MUT else col(sl.d24)
                v.setTextViewText(r[5], aT[i]); v.setTextColor(r[5], c)
                v.setTextViewText(r[6], dT[i]); v.setTextColor(r[6], c)
            }
            return v
        }

        /** Série do período na moeda pedida, com o câmbio de cada ponto (sem ele, o atual). */
        private fun series(h: JSONObject, cur: String, eurusd: Double, btcusd: Double): DoubleArray? {
            val v = h.optJSONArray("v") ?: return null
            val u = h.optJSONArray("usd"); val b = h.optJSONArray("btc")
            fun at(a: JSONArray?, i: Int, def: Double) = a?.optDouble(i, Double.NaN)?.takeIf { it > 0 } ?: def
            return DoubleArray(v.length()) { i ->
                val e = v.optDouble(i)
                when (cur) {
                    "USD" -> e * at(u, i, eurusd)
                    "BTC" -> e * at(u, i, eurusd) / at(b, i, btcusd)
                    else -> e
                }
            }
        }

        /** Gráfico de área como o da app (verde se subiu, vermelho se desceu), linha tracejada do investido e máximo/mínimo à direita. */
        private fun chart(v: DoubleArray, cost: Double?, w: Int, h: Int, dens: Float, s: Float, label: ((Double) -> String)?): Bitmap {
            val bmp = Bitmap.createBitmap(w.coerceAtLeast(2), h.coerceAtLeast(2), Bitmap.Config.ARGB_8888); val c = Canvas(bmp)
            val lo = v.min(); val hi = v.max(); val span = (hi - lo).takeIf { it > 0 } ?: (abs(hi) * 0.01 + 1e-9)
            val txt = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = MUT; textSize = 10.5f * s * dens }
            val lw = if (label != null) maxOf(txt.measureText(label(hi)), txt.measureText(label(lo))) + 6f * dens else 0f
            val pw = w - lw
            val top = h * 0.08f + txt.textSize / 2; val bot = h * 0.94f - txt.textSize / 2
            fun y(x: Double) = (bot - (x - lo) / span * (bot - top)).toFloat()
            fun x(i: Int) = i * (pw - 1f) / (v.size - 1)
            val color = if (v.last() >= v.first()) GREEN else RED
            val grid = Paint().apply { this.color = LINE; strokeWidth = 1f * dens }
            c.drawLine(0f, y(hi), pw, y(hi), grid); c.drawLine(0f, y(lo), pw, y(lo), grid)
            val line = Path(); v.indices.forEach { i -> if (i == 0) line.moveTo(x(i), y(v[i])) else line.lineTo(x(i), y(v[i])) }
            val area = Path(line).apply { lineTo(x(v.size - 1), h.toFloat()); lineTo(0f, h.toFloat()); close() }
            c.drawPath(area, Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = LinearGradient(0f, top, 0f, h.toFloat(), (color and 0xFFFFFF) or 0x55000000, (color and 0xFFFFFF) or 0x08000000, Shader.TileMode.CLAMP)
            })
            c.drawPath(line, Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color; style = Paint.Style.STROKE; strokeWidth = 2f * dens; strokeJoin = Paint.Join.ROUND })
            if (cost != null && cost >= lo - span * 0.1 && cost <= hi + span * 0.1) {
                val yc = y(cost).coerceIn(1f, h - 1f)
                c.drawLine(0f, yc, pw, yc, Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = MUT; strokeWidth = 1f * dens; pathEffect = DashPathEffect(floatArrayOf(4f * dens, 4f * dens), 0f) })
            }
            if (label != null) {
                c.drawText(label(hi), pw + 6f * dens, y(hi) + txt.textSize * 0.35f, txt)
                if (y(lo) - y(hi) >= txt.textSize * 1.3f) c.drawText(label(lo), pw + 6f * dens, y(lo) + txt.textSize * 0.35f, txt)   // gráfico baixo: só o máximo
            }
            return bmp
        }

        /** Barra de alocação ao tamanho exato (extremos arredondados, segmentos com um pequeno intervalo, como na app). */
        private fun bar(parts: List<Pair<Double, Int>>, w: Int, h: Int): Bitmap {
            val bw = w.coerceAtLeast(2); val bh = h.coerceAtLeast(2)
            val bmp = Bitmap.createBitmap(bw, bh, Bitmap.Config.ARGB_8888); val c = Canvas(bmp)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG); val r = bh / 2f
            c.clipPath(Path().apply { addRoundRect(RectF(0f, 0f, bw.toFloat(), bh.toFloat()), r, r, Path.Direction.CW) })
            val tot = parts.sumOf { it.first }.takeIf { it > 0 } ?: return bmp.also { c.drawColor(LINE) }
            val gap = (bh / 3f).coerceAtLeast(2f)
            var x = 0f
            parts.forEach { (pw, color) ->
                val len = (pw / tot * bw).toFloat(); if (len < 0.5f) return@forEach
                paint.color = color
                c.drawRect(x, 0f, (x + len - gap).coerceAtLeast(x + minOf(len, 2f)), bh.toFloat(), paint)
                x += len
            }
            return bmp
        }
    }
}
