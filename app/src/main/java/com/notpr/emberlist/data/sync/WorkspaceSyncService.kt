package com.notpr.emberlist.data.sync

import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerializationException

internal sealed interface SyncResult {
    data object Success : SyncResult
    data class Failure(val message: String, val cause: Throwable? = null) : SyncResult
}

/** Uploads Room edits against the confirmed revision and pulls everything the server has added since. */
internal class WorkspaceSyncService(private val cache: WorkspaceCache) {
    private val mutex = Mutex()

    /**
     * @param ownsCache whether the rows on this device already belong to [accountId]. Rows that do not are never uploaded.
     * @param onRemindersChanged runs after each commit, including commits before a later failure.
     */
    suspend fun sync(
        api: WorkspaceApi,
        accountId: String,
        ownsCache: Boolean,
        onRemindersChanged: (Set<String>) -> Unit = {}
    ): SyncResult = mutex.withLock {
        try {
            run(api, accountId, ownsCache, onRemindersChanged)
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            SyncResult.Failure(error.toUserMessage(), error)
        }
    }

    private suspend fun run(
        api: WorkspaceApi,
        accountId: String,
        ownsCache: Boolean,
        onRemindersChanged: (Set<String>) -> Unit
    ): SyncResult {
        var conflicts = 0
        var uploads = 0
        while (true) {
            var state = cache.state()
            var fresh = false
            if (state?.accountId != accountId) {
                if (state != null && ownsCache) {
                    return SyncResult.Failure("A different Google account owns the tasks on this device.")
                }
                val remote = api.pull(null)
                val seed = ownsCache && remote.revision == 0L
                onRemindersChanged(cache.bootstrap(accountId, remote, seed).changedReminderIds)
                state = checkNotNull(cache.state())
                fresh = true
            }

            val mutation = cache.nextMutation()
            if (mutation == null) {
                if (!fresh) onRemindersChanged(cache.apply(api.pull(state.revision)).changedReminderIds)
                // An edit made during the pull triggers its own sync.
                return SyncResult.Success
            }
            try {
                val applied = cache.apply(api.push(mutation), mutation)
                onRemindersChanged(applied.changedReminderIds)
                if (applied.clean || ++uploads == MAX_ATTEMPTS) return SyncResult.Success
            } catch (_: WorkspaceConflict) {
                if (++conflicts == MAX_ATTEMPTS) {
                    return SyncResult.Failure("The workspace is still changing. Try syncing again.")
                }
                if (state.seeding) {
                    // Another device filled the empty workspace first. Start over from its copy.
                    cache.forget()
                } else {
                    cache.discardMutation()
                    onRemindersChanged(cache.apply(api.pull(state.revision)).changedReminderIds)
                }
            } catch (error: WorkspaceRejected) {
                // Rebuild the upload next time, so a corrected edit is not blocked by this one.
                cache.discardMutation()
                throw error
            }
        }
    }

    private companion object {
        const val MAX_ATTEMPTS = 4
    }
}

private fun Throwable.toUserMessage(): String = when (this) {
    is WorkspaceException -> message.orEmpty()
    is SerializationException -> "Emberlist could not read the cloud workspace. Tasks on this device were not changed."
    is IOException -> "Could not reach Emberlist. Changes are saved on this device."
    else -> "Sync failed. Changes are saved on this device."
}
