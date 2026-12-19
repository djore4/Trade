package pt.assetmanager.widget

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.abs

/** Desenha o widget com um resumo real da função am-widget, em vários tamanhos, e verifica textos e que nada fica
 *  cortado nem esticado; guarda PNGs em build/widget-*.png. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h891dp-xxhdpi")
class WidgetRenderTest {
    private val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
    private val sample = javaClass.classLoader!!.getResource("sample.json").readText()

    private fun state(hidden: Boolean = false, cur: String = "EUR", range: String = "24h", error: String? = null) =
        Store(ctx).apply { secret = "x"; lastJson = sample; this.hidden = hidden; this.cur = cur; this.range = range; loading = false; this.error = error }

    private fun draw(name: String, wDp: Int, hDp: Int): View {
        val root = FrameLayout(ctx)
        val v = PortfolioWidget.build(ctx, wDp.toFloat(), hDp.toFloat()).apply(ctx, root)
        val d = ctx.resources.displayMetrics.density
        val w = (wDp * d).toInt(); val h = (hDp * d).toInt()
        v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        v.layout(0, 0, w, h)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        Canvas(bmp).apply { drawColor(0xFF2A2F3A.toInt()) }.let { v.draw(it) }
        File("build/widget-$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        // nada pode ficar cortado: medido sem limite de altura, o conteúdo tem de caber (o LinearLayout encolhe a última
        // vista em vez de a pôr fora, por isso medir só o fundo dela não chega)
        val g = v as ViewGroup
        val need = FrameLayout(ctx).let { _ ->
            v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
            (0 until g.childCount).map { g.getChildAt(it) }.filter { it.visibility != View.GONE }
                .sumOf { it.measuredHeight + (it.layoutParams as ViewGroup.MarginLayoutParams).let { m -> m.topMargin + m.bottomMargin } } + v.paddingTop + v.paddingBottom
        }
        assertTrue("$name: conteúdo cortado: precisa de $need px, tem $h", need <= h)
        v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY)); v.layout(0, 0, w, h)
        // imagens ao tamanho exato (sem esticar): a vista tem o tamanho do bitmap
        listOf(R.id.bar, R.id.chart).forEach { id ->
            val iv = v.findViewById<ImageView>(id)
            if (iv.isShown && iv.drawable != null) {
                assertTrue("$name: imagem esticada ${iv.width}x${iv.height} vs ${iv.drawable.intrinsicWidth}x${iv.drawable.intrinsicHeight}",
                    abs(iv.width - iv.drawable.intrinsicWidth) <= 2 && abs(iv.height - iv.drawable.intrinsicHeight) <= 2)
            }
        }
        return v
    }
    private fun View.text(id: Int) = findViewById<TextView>(id).text.toString().replace('\u202F', ' ')
    private fun View.shown(id: Int) = findViewById<View>(id).visibility == View.VISIBLE
    private val rowIds = listOf(R.id.row0, R.id.row1, R.id.row2, R.id.row3, R.id.row4, R.id.row5, R.id.row6, R.id.row7, R.id.row8, R.id.row9)
    private fun View.rows() = rowIds.count { shown(it) }

    @Test fun tamanhosNadaCortado() {
        state()
        // (largura × altura em dp): 4×3 típico, o do utilizador, alto, baixo, estreito, ecrã inteiro
        listOf(330 to 230, 395 to 280, 395 to 420, 330 to 130, 220 to 230, 400 to 600, 250 to 180).forEach { (w, h) -> draw("${w}x$h", w, h) }
    }

    @Test fun tamanhosEmBitcoinNadaCortado() {
        state(cur = "BTC", range = "6m")   // o ₿ usa uma fonte de recurso mais alta
        listOf(330 to 230, 395 to 280, 395 to 420, 330 to 130, 220 to 230, 250 to 180).forEach { (w, h) -> draw("btc-${w}x$h", w, h) }
    }

    @Test fun conteudoCresceComOTamanho() {
        state()
        val small = draw("p-baixo", 330, 130); val mid = draw("p-medio", 395, 280); val tall = draw("p-alto", 395, 420)
        assertTrue(!small.shown(R.id.chartBox))
        assertTrue(mid.shown(R.id.chartBox) && mid.shown(R.id.bar))
        assertTrue(tall.shown(R.id.chartBox)); assertEquals(6, tall.rows())
        assertTrue(tall.rows() > mid.rows())                                     // mais altura = mais ativos visíveis
        val ts = { v: View -> v.findViewById<TextView>(R.id.value).textSize }
        assertTrue("letra proporcional", ts(tall) > ts(small) || ts(mid) > ts(small))
    }

    @Test fun mostraValoresEVariacaoPorAtivo() {
        state()
        val v = draw("valores", 395, 420)
        assertEquals("8 129,63 €", v.text(R.id.value))
        assertTrue(v.text(R.id.pnl), v.text(R.id.pnl).contains("vs investido") && v.text(R.id.pnl).contains("breakeven"))
        assertTrue(v.text(R.id.d24), v.text(R.id.d24).startsWith("24h −") && v.text(R.id.d24).contains("€"))
        assertEquals("AAPL", v.text(R.id.r0lab))
        assertEquals(6, v.rows()); assertEquals("APT (fut.)", v.text(R.id.r4lab))   // cabem todos: nada em "Outros"
        assertEquals("28,3%", v.text(R.id.r0w))
        assertEquals("2 300 €", v.text(R.id.r0v))                                  // tamanho da posição
        assertTrue(v.shown(R.id.hdr)); assertEquals("ATIVO", v.text(R.id.hLab)); assertEquals("VALOR", v.text(R.id.hV))
        assertTrue(v.shown(R.id.r0a) && v.shown(R.id.r0v))
        assertTrue(v.text(R.id.r0a), v.text(R.id.r0a).endsWith(" €") && v.text(R.id.r0a).matches(Regex("[+−].*")))   // variação 24h em €
        assertTrue(v.text(R.id.r0d), v.text(R.id.r0d).endsWith("%"))
        assertEquals("€", v.text(R.id.cur))
        assertTrue(v.text(R.id.chDelta), v.text(R.id.chDelta).contains("24 h"))
        assertEquals("24H", v.text(R.id.c0))
    }

    @Test fun todosOsAtivosQuandoHaEspaco() {
        // 9 ativos: com espaço aparecem todos (sem "Outros"); na legenda compacta também
        val j = org.json.JSONObject(sample); val a = j.getJSONArray("alloc")
        listOf("MSFT", "NVDA", "ETH (fut.)").forEach { l -> a.put(org.json.JSONObject().put("label", l).put("value", 50.0).put("w", 0.6).put("d24", 1.0)) }
        Store(ctx).apply { secret = "x"; lastJson = j.toString(); hidden = false; cur = "EUR"; range = "24h"; loading = false; error = null }
        val big = draw("9ativos-grande", 400, 640)
        assertEquals(9, big.rows())
        assertTrue((0 until 9).none { big.findViewById<TextView>(listOf(R.id.r0lab, R.id.r1lab, R.id.r2lab, R.id.r3lab, R.id.r4lab, R.id.r5lab, R.id.r6lab, R.id.r7lab, R.id.r8lab)[it]).text == "Outros" })
        val mid = draw("9ativos-medio", 395, 300)
        assertTrue(mid.shown(R.id.legend))
        val lg = mid.text(R.id.legend)
        assertTrue(lg, lg.contains("ETH (fut.)") && !lg.contains("Outros"))
    }

    @Test fun dolarEBitcoin() {
        state(cur = "USD")
        val u = draw("usd", 395, 420)
        assertEquals("8 780,00 US$", u.text(R.id.value))                 // 8129,63 € × 1,08
        assertEquals("$", u.text(R.id.cur))
        assertTrue(u.text(R.id.r0a), u.text(R.id.r0a).endsWith("US$"))
        assertEquals("2 484 US$", u.text(R.id.r0v))
        state(cur = "BTC", range = "6m")
        val b = draw("btc", 395, 420)
        assertEquals("₿0,092421", b.text(R.id.value))                    // 8780 / 95000
        assertEquals("₿", b.text(R.id.cur))
        assertTrue(b.text(R.id.chDelta), b.text(R.id.chDelta).contains("₿") && b.text(R.id.chDelta).contains("6 meses"))
    }

    @Test fun escondeMontantes() {
        state(hidden = true)
        val v = draw("escondido", 395, 420)
        assertEquals("•••• €", v.text(R.id.value))
        assertTrue(v.text(R.id.pnl), !v.text(R.id.pnl).contains("€") && v.text(R.id.pnl).contains("%"))
        assertTrue(v.text(R.id.d24), !v.text(R.id.d24).contains("€"))
        assertTrue(v.text(R.id.chDelta), !v.text(R.id.chDelta).contains("€"))
        assertTrue(!v.shown(R.id.r0a) && !v.shown(R.id.r0v) && v.shown(R.id.r0d))
        assertTrue(!v.shown(R.id.hV) && !v.shown(R.id.hA))
    }

    @Test fun erroMantemUltimosDados() {
        state(error = "sem ligação")
        val v = draw("erro", 330, 230)
        assertTrue(v.text(R.id.`when`), v.text(R.id.`when`).startsWith("⚠ sem ligação"))
        assertEquals("8 129,63 €", v.text(R.id.value))
    }

    @Test fun semCodigoPedeConfiguracao() {
        Store(ctx).apply { secret = ""; lastJson = null }
        val v = draw("config", 330, 230)
        assertEquals("Configurar", v.text(R.id.value))
        assertEquals(0, v.rows()); assertTrue(!v.shown(R.id.chartBox))
    }
}
