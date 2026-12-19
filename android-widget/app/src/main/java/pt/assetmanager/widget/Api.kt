package pt.assetmanager.widget

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** Chamada à função am-widget do Supabase (o mesmo backend da app). */
object Api {
    private const val ENDPOINT = "https://yifxgiwmibjaornighvt.supabase.co/functions/v1/am-widget"
    // chave pública (publishable) do projeto: é a mesma que está no JS da app; não autentica nada, só passa o gateway
    private const val KEY = "sb_publishable_xHjsFJbSuAhO6r6BUylTCw_tDE-nFXT"

    class ApiError(msg: String) : Exception(msg)

    /** Devolve o JSON do resumo (texto) ou lança ApiError com uma mensagem curta em português. */
    fun fetch(secret: String): String {
        if (secret.isBlank()) throw ApiError("falta o código de acesso")
        val c = URL(ENDPOINT).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 15_000
            c.readTimeout = 60_000          // a função consulta T212, Bybit e preços: pode demorar no arranque a frio
            c.setRequestProperty("apikey", KEY)
            c.setRequestProperty("Authorization", "Bearer $KEY")
            c.setRequestProperty("x-am-secret", secret)
            val code = c.responseCode
            val body = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (code == 401) throw ApiError("código de acesso inválido")
            val err = runCatching { JSONObject(body).optString("error", "") }.getOrDefault("")
            if (code !in 200..299 || err.isNotEmpty()) throw ApiError(err.ifEmpty { "erro do servidor ($code)" })
            JSONObject(body)   // valida
            return body
        } catch (e: ApiError) { throw e
        } catch (e: java.net.SocketTimeoutException) { throw ApiError("demorou demasiado")
        } catch (e: java.io.IOException) { throw ApiError("sem ligação")
        } finally { c.disconnect() }
    }
}
