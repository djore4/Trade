package pt.assetmanager.widget

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Vai buscar o resumo e repinta os widgets. Só corre quando o utilizador toca em ↻ (sem atualizações automáticas). */
class RefreshWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val s = Store(applicationContext)
        try {
            val json = withContext(Dispatchers.IO) { Api.fetch(s.secret) }
            s.lastJson = json; s.error = null
        } catch (e: Api.ApiError) {
            s.error = e.message
        } catch (e: Exception) {
            s.error = "erro inesperado"
        } finally {
            s.loading = false
            PortfolioWidget.updateAll(applicationContext)
        }
        return Result.success()
    }

    companion object {
        fun enqueue(ctx: Context) {
            // sem setExpedited: em Android ≤ 11 isso exige notificação de primeiro plano; sem restrições corre logo na mesma
            val req = OneTimeWorkRequestBuilder<RefreshWorker>().build()
            WorkManager.getInstance(ctx).enqueueUniqueWork("refresh", ExistingWorkPolicy.KEEP, req)
        }
    }
}
