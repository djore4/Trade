package pt.assetmanager.widget

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject
import kotlin.concurrent.thread

/** Ecrã único da app: código de acesso (o mesmo da PWA) e endereço da app; "Guardar e testar" busca já o resumo. */
class SettingsActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val s = Store(this)
        val dp = resources.displayMetrics.density
        val pad = (20 * dp).toInt()
        fun label(t: String, size: Float = 13f, color: Int = Color.parseColor("#8a8a97")) = TextView(this).apply {
            text = t; textSize = size; setTextColor(color); setPadding(0, (14 * dp).toInt(), 0, (6 * dp).toInt())
        }
        val code = EditText(this).apply {
            setText(s.secret); hint = "código de acesso"; setSingleLine()
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setTextColor(Color.parseColor("#ededf2")); setHintTextColor(Color.parseColor("#55555f"))
        }
        val url = EditText(this).apply {
            setText(s.appUrl); setSingleLine(); inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setTextColor(Color.parseColor("#ededf2"))
        }
        val out = label("", 13f, Color.parseColor("#ededf2"))
        val save = Button(this).apply { text = "Guardar e testar" }
        save.setOnClickListener {
            s.secret = code.text.toString(); s.appUrl = url.text.toString()
            out.setTextColor(Color.parseColor("#8a8a97")); out.text = "A testar… (pode demorar até um minuto)"; save.isEnabled = false
            thread {
                val msg = try {
                    val j = Api.fetch(s.secret); s.lastJson = j; s.error = null
                    val o = JSONObject(j)
                    Color.parseColor("#2ecc8f") to "Ligado. Portefólio: %.2f € · %d posições na alocação.\nJá podes adicionar o widget ao ecrã inicial (toque longo no ecrã › Widgets › Assets Widget)."
                        .format(o.optDouble("value"), o.optJSONArray("alloc")?.length() ?: 0)
                } catch (e: Api.ApiError) { Color.parseColor("#ff5d6c") to "Falhou: ${e.message}" }
                runOnUiThread {
                    out.setTextColor(msg.first); out.text = msg.second; save.isEnabled = true
                    PortfolioWidget.updateAll(this)
                }
            }
        }
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setPadding(pad, pad * 2, pad, pad)
            addView(label("Assets Widget", 22f, Color.parseColor("#ededf2")))
            addView(label("Resumo do separador Portefólio no ecrã inicial. Atualiza só quando tocas em ↻; o olho alterna entre mostrar os montantes e só as percentagens; tocar em PORTEFÓLIO abre a app."))
            addView(label("Código de acesso (o mesmo que usas na app)")); addView(code, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            addView(label("Endereço da app (abre ao tocar no título do widget)")); addView(url, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            addView(save, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = (18 * dp).toInt() })
            addView(out)
            gravity = Gravity.TOP
        }
        setContentView(ScrollView(this).apply { setBackgroundColor(Color.parseColor("#0b0b0e")); addView(col) })
    }
}
