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
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.util.SizeF
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale
import kotlin.math.abs

/**
 * Widget do portefólio. Mostra o último resumo guardado; ↻ pede um novo (RefreshWorker); o olho (ou tocar no valor)
 * alterna entre mostrar os montantes e só as percentagens; tocar no título abre a app (PWA).
 */
class PortfolioWidget : AppWidgetProvider() {

    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) = render(ctx, mgr, ids)

    override fun onReceive(ctx: Context, intent: Intent) {
        super.onReceive(ctx, intent)
        val s = Store(ctx)
        when (intent.action) {
            ACTION_REFRESH -> {
                if (s.secret.isBlank()) { openSettings(ctx); return }
                s.loading = true; s.error = null; updateAll(ctx); RefreshWorker.enqueue(ctx)
            }
            ACTION_TOGGLE -> { s.hidden = !s.hidden; updateAll(ctx) }
        }
    }

    companion object {
        const val ACTION_REFRESH = "pt.assetmanager.widget.REFRESH"
        const val ACTION_TOGGLE = "pt.assetmanager.widget.TOGGLE"

        // cores (tema escuro da app) e paleta da alocação (PAL do index.html, modo Ativo)
        private val TEXT = Color.parseColor("#ededf2"); private val MUT = Color.parseColor("#8a8a97")
        private val GREEN = Color.parseColor("#2ecc8f"); private val RED = Color.parseColor("#ff5d6c"); private val AMBER = Color.parseColor("#f5b83d")
        private val LINE = Color.parseColor("#25252d")
        private val PAL = listOf("#5b8cff", "#f7931a", "#2ecc8f", "#b08cff", "#ff6b8a", "#39c5d4", "#e8c547", "#8a8a97").map { Color.parseColor(it) }
        private val ROWS = listOf(
            intArrayOf(R.id.row0, R.id.r0dot, R.id.r0lab, R.id.r0w, R.id.r0d),
            intArrayOf(R.id.row1, R.id.r1dot, R.id.r1lab, R.id.r1w, R.id.r1d),
            intArrayOf(R.id.row2, R.id.r2dot, R.id.r2lab, R.id.r2w, R.id.r2d),
            intArrayOf(R.id.row3, R.id.r3dot, R.id.r3lab, R.id.r3w, R.id.r3d),
            intArrayOf(R.id.row4, R.id.r4dot, R.id.r4lab, R.id.r4w, R.id.r4d),
        )

        fun updateAll(ctx: Context) {
            val mgr = AppWidgetManager.getInstance(ctx)
            render(ctx, mgr, mgr.getAppWidgetIds(ComponentName(ctx, PortfolioWidget::class.java)))
        }

        private fun openSettings(ctx: Context) =
            ctx.startActivity(Intent(ctx, SettingsActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

        private fun broadcast(ctx: Context, action: String, code: Int) = PendingIntent.getBroadcast(
            ctx, code, Intent(ctx, PortfolioWidget::class.java).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

        // ── formatação pt-PT (como a app: espaço nos milhares, vírgula decimal, sinal "−") ──
        private val SYM = DecimalFormatSymbols(Locale("pt", "PT")).apply { groupingSeparator = '\u202F'; decimalSeparator = ',' }
        private fun num(v: Double, d: Int) = DecimalFormat(if (d > 0) "#,##0." + "0".repeat(d) else "#,##0", SYM).format(abs(v))
        private fun money(v: Double, d: Int = 0) = (if (v < 0) "−" else "") + num(v, d) + " €"
        private fun smoney(v: Double, d: Int = 0) = (if (v >= 0) "+" else "−") + num(v, d) + " €"
        private fun pct(v: Double, d: Int = 1) = (if (v >= 0) "+" else "−") + num(v, d) + "%"
        private fun col(v: Double) = if (v >= 0) GREEN else RED
        private const val HIDE = "•••• €"

        private fun SpannableStringBuilder.add(text: String, color: Int): SpannableStringBuilder {
            val a = length; append(text); setSpan(ForegroundColorSpan(color), a, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE); return this
        }

        private fun render(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
            if (ids.isEmpty()) return
            // Android 12+: o sistema escolhe a variante pelo tamanho do widget (baixo = sem as linhas por ativo, em vez de as cortar)
            val views = if (Build.VERSION.SDK_INT >= 31)
                RemoteViews(mapOf(SizeF(180f, 100f) to build(ctx, compact = true), SizeF(180f, 230f) to build(ctx)))
            else build(ctx)
            mgr.updateAppWidget(ids, views)
        }

        /** Monta o widget a partir do estado guardado (separado de render() para os testes o poderem desenhar). */
        internal fun build(ctx: Context, compact: Boolean = false): RemoteViews {
            val s = Store(ctx)
            val v = RemoteViews(ctx.packageName, R.layout.widget)
            val open = PendingIntent.getActivity(ctx, 3, Intent(Intent.ACTION_VIEW, Uri.parse(s.appUrl)), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            v.setOnClickPendingIntent(R.id.title, open)
            v.setOnClickPendingIntent(R.id.refresh, broadcast(ctx, ACTION_REFRESH, 1))
            v.setOnClickPendingIntent(R.id.toggle, broadcast(ctx, ACTION_TOGGLE, 2))
            v.setOnClickPendingIntent(R.id.value, broadcast(ctx, ACTION_TOGGLE, 2))
            v.setImageViewResource(R.id.toggle, if (s.hidden) R.drawable.ic_eye_off else R.drawable.ic_eye)

            val d = s.lastJson?.let { runCatching { JSONObject(it) }.getOrNull() }
            if (s.secret.isBlank() && d == null) {
                v.setTextViewText(R.id.value, "Configurar")
                v.setTextViewText(R.id.pnl, "Abre a app Assets Widget e introduz o código de acesso.")
                v.setTextViewText(R.id.d24, ""); v.setTextViewText(R.id.`when`, "")
                v.setOnClickPendingIntent(R.id.value, PendingIntent.getActivity(ctx, 4,
                    Intent(ctx, SettingsActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
                ROWS.forEach { v.setViewVisibility(it[0], View.GONE) }; v.setViewVisibility(R.id.bar, View.GONE)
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
            if (d == null) return v

            val hide = s.hidden
            val value = d.optDouble("value"); val pnl = d.optDouble("pnl"); val pc = d.optDouble("pct")
            v.setTextViewText(R.id.value, if (hide) HIDE else money(value, 2))

            val p = SpannableStringBuilder()
            if (!hide) p.add(smoney(pnl) + " · ", col(pnl))
            p.add(pct(pc), col(pnl)).add(" vs investido", MUT)
            if (!d.isNull("breakeven")) p.add(" · +" + num(d.optDouble("breakeven"), 1) + "% p/ breakeven", AMBER)
            v.setTextViewText(R.id.pnl, p)

            val dd = d.optJSONObject("d24")
            val q = SpannableStringBuilder().add("24h ", MUT)
            if (dd == null) q.add("—", MUT) else {
                val a = dd.optDouble("amt"); if (!hide) q.add(smoney(a) + " · ", col(a)); q.add(pct(dd.optDouble("pct"), 2), col(a))
            }
            v.setTextViewText(R.id.d24, q)

            // alocação: 4 maiores + "Outros" (ou as 5 se não houver mais)
            val arr = d.optJSONArray("alloc")
            // prior = valor há 24 h das posições com dados (base da %); d24 null = sem histórico
            data class Sl(val label: String, val w: Double, val d24: Double?, val prior: Double, val color: Int)
            val all = (0 until (arr?.length() ?: 0)).map { i ->
                val o = arr!!.getJSONObject(i); val d24 = if (o.isNull("d24")) null else o.optDouble("d24")
                Sl(o.optString("label"), o.optDouble("w"), d24, o.optDouble("value") - (d24 ?: 0.0), PAL[i % PAL.size])
            }
            val shown = if (all.size <= 5) all else all.take(4) + all.drop(4).let { rest ->
                val known = rest.filter { it.d24 != null }
                Sl("Outros", rest.sumOf { it.w }, if (known.isEmpty()) null else known.sumOf { it.d24!! }, known.sumOf { it.prior }, MUT)
            }
            v.setViewVisibility(R.id.bar, if (all.isEmpty()) View.GONE else View.VISIBLE)
            if (all.isNotEmpty()) v.setImageViewBitmap(R.id.bar, bar(all.map { it.w to it.color }))
            ROWS.forEachIndexed { i, r ->
                val sl = if (compact) null else shown.getOrNull(i)
                if (sl == null) { v.setViewVisibility(r[0], View.GONE); return@forEachIndexed }
                v.setViewVisibility(r[0], View.VISIBLE)
                v.setTextColor(r[1], sl.color)
                v.setTextViewText(r[2], sl.label)
                v.setTextViewText(r[3], num(sl.w, 1) + "%")
                if (sl.d24 == null || sl.prior <= 0) { v.setTextViewText(r[4], "—"); v.setTextColor(r[4], MUT) }
                else { v.setTextViewText(r[4], pct(sl.d24 / sl.prior * 100)); v.setTextColor(r[4], if (abs(sl.d24) < 0.005) MUT else col(sl.d24)) }
            }
            return v
        }

        /** Barra de alocação (segmentos arredondados com 2 px de intervalo, como na app). */
        private fun bar(parts: List<Pair<Double, Int>>): Bitmap {
            val w = 720; val h = 20; val gap = 4f
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); val c = Canvas(bmp)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            val tot = parts.sumOf { it.first }.takeIf { it > 0 } ?: return bmp.also { paint.color = LINE; c.drawRoundRect(RectF(0f, 0f, w.toFloat(), h.toFloat()), 10f, 10f, paint) }
            var x = 0f
            parts.forEach { (pw, color) ->
                val len = (pw / tot * w).toFloat(); if (len < 1f) return@forEach
                paint.color = color
                c.drawRoundRect(RectF(x, 0f, (x + len - gap).coerceAtLeast(x + 2f), h.toFloat()), 10f, 10f, paint)
                x += len
            }
            return bmp
        }
    }
}
