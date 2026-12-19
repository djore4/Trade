package pt.assetmanager.widget

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.widget.FrameLayout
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

/** Desenha o widget com um resumo real da função am-widget e verifica textos; guarda PNGs em build/widget-*.png. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h891dp-xxhdpi")
class WidgetRenderTest {
    private val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
    private val sample = javaClass.classLoader!!.getResource("sample.json").readText()

    // 4×3 num telemóvel típico ≈ 330×230 dp (o mínimo da variante completa); a compacta a partir de 100 dp de altura
    private fun draw(name: String, compact: Boolean = false, hDp: Int = 230): View {
        val root = FrameLayout(ctx)
        val v = PortfolioWidget.build(ctx, compact).apply(ctx, root)
        val d = ctx.resources.displayMetrics.density
        val w = (330 * d).toInt(); val h = (hDp * d).toInt()
        v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        v.layout(0, 0, w, h)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        Canvas(bmp).apply { drawColor(0xFF2A2F3A.toInt()) }.let { v.draw(it) }
        File("build/widget-$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        // nada pode ficar cortado: o fundo da última vista visível tem de caber dentro da área útil
        val last = (v as android.view.ViewGroup).let { g -> (0 until g.childCount).map { g.getChildAt(it) }.last { it.visibility == View.VISIBLE } }
        assertTrue("conteúdo cortado: ${last.bottom} > ${h - v.paddingBottom}", last.bottom <= h - v.paddingBottom)
        return v
    }
    private fun View.text(id: Int) = findViewById<TextView>(id).text.toString()

    @Test fun mostraValores() {
        Store(ctx).apply { secret = "x"; lastJson = sample; hidden = false; loading = false; error = null }
        val v = draw("valores")
        assertEquals("8 129,63 €", v.text(R.id.value).replace('\u202F', ' '))
        assertTrue(v.text(R.id.pnl), v.text(R.id.pnl).contains("vs investido") && v.text(R.id.pnl).contains("breakeven"))
        assertTrue(v.text(R.id.d24), v.text(R.id.d24).startsWith("24h −"))
        assertEquals("AAPL", v.text(R.id.r0lab))
        assertEquals("Outros", v.text(R.id.r4lab))          // 6 grupos → 4 + Outros
        assertEquals("28,3%", v.text(R.id.r0w)); assertEquals("10,3%", v.text(R.id.r4w))   // vírgula decimal em todas as linhas
        assertEquals(View.VISIBLE, v.findViewById<View>(R.id.row4).visibility)
    }

    @Test fun compactoSemLinhas() {
        Store(ctx).apply { secret = "x"; lastJson = sample; hidden = false; loading = false; error = null }
        val v = draw("compacto", compact = true, hDp = 150)
        assertEquals(View.GONE, v.findViewById<View>(R.id.row0).visibility)
        assertEquals(View.VISIBLE, v.findViewById<View>(R.id.bar).visibility)
    }

    @Test fun escondeMontantes() {
        Store(ctx).apply { secret = "x"; lastJson = sample; hidden = true; loading = false; error = null }
        val v = draw("escondido")
        assertEquals("•••• €", v.text(R.id.value))
        assertTrue(v.text(R.id.pnl), !v.text(R.id.pnl).contains("€") && v.text(R.id.pnl).contains("%"))
        assertTrue(v.text(R.id.d24), !v.text(R.id.d24).contains("€"))
    }

    @Test fun erroMantemUltimosDados() {
        Store(ctx).apply { secret = "x"; lastJson = sample; hidden = false; loading = false; error = "sem ligação" }
        val v = draw("erro")
        assertTrue(v.text(R.id.`when`), v.text(R.id.`when`).startsWith("⚠ sem ligação"))
        assertEquals("8 129,63 €", v.text(R.id.value).replace('\u202F', ' '))
    }

    @Test fun semCodigoPedeConfiguracao() {
        Store(ctx).apply { secret = ""; lastJson = null }
        val v = draw("config")
        assertEquals("Configurar", v.text(R.id.value))
        assertEquals(View.GONE, v.findViewById<View>(R.id.row0).visibility)
    }
}
