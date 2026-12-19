package pt.assetmanager.widget

import android.content.Context

/** Preferências privadas da app: código de acesso, endereço da PWA, último resumo recebido e estado do widget. */
class Store(ctx: Context) {
    private val p = ctx.getSharedPreferences("am_widget", Context.MODE_PRIVATE)

    var secret: String
        get() = p.getString("secret", "") ?: ""
        set(v) = p.edit().putString("secret", v.trim()).apply()
    var appUrl: String
        get() = p.getString("url", DEFAULT_URL) ?: DEFAULT_URL
        set(v) = p.edit().putString("url", v.trim().ifEmpty { DEFAULT_URL }).apply()
    /** JSON do último resumo bom (fica a mostrar-se se uma atualização falhar). */
    var lastJson: String?
        get() = p.getString("last", null)
        set(v) = p.edit().putString("last", v).apply()
    var hidden: Boolean
        get() = p.getBoolean("hidden", false)
        set(v) = p.edit().putBoolean("hidden", v).apply()
    /** Moeda mostrada no widget: EUR, USD ou BTC (o servidor manda EUR + câmbio). */
    var cur: String
        get() = p.getString("cur", "EUR") ?: "EUR"
        set(v) = p.edit().putString("cur", v).apply()
    /** Período do gráfico de evolução: 24h, 1w, 1m ou 6m. */
    var range: String
        get() = p.getString("range", "24h") ?: "24h"
        set(v) = p.edit().putString("range", v).apply()
    var loading: Boolean
        get() = p.getBoolean("loading", false)
        set(v) = p.edit().putBoolean("loading", v).apply()
    var error: String?
        get() = p.getString("error", null)
        set(v) = p.edit().putString("error", v).apply()

    companion object { const val DEFAULT_URL = "https://djore4.github.io/Trade/" }
}
