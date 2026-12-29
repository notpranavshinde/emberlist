package com.notpr.emberlist.data.sync

import android.app.PendingIntent
import android.content.Intent
import com.notpr.emberlist.data.settings.SettingsRepository
import com.notpr.emberlist.data.settings.WorkspaceBinding
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

sealed interface CloudSyncResult {
    data object Success : CloudSyncResult
    data class AuthorizationRequired(val pendingIntent: PendingIntent) : CloudSyncResult
    data object Cancelled : CloudSyncResult
    data class Failure(val message: String) : CloudSyncResult
}

/** Joins Google authorization, the account binding, sync and reminder alarms. */
class CloudSyncUseCase internal constructor(
    private val authorizer: AccountAuthorizer,
    private val syncService: WorkspaceSyncService,
    private val cache: WorkspaceCache,
    private val settingsRepository: SettingsRepository,
    private val statusTracker: SyncStatusTracker,
    private val refreshReminder: suspend (String) -> Unit,
    private val nowProvider: () -> Long = System::currentTimeMillis,
    private val apiFactory: (AuthorizedAccount) -> WorkspaceApi = { HttpWorkspaceApi(it.accountId, it.accessToken) }
) {
    private val mutex = Mutex()
    private val pendingAlarms = mutableSetOf<String>()

    suspend fun start(): CloudSyncResult = exclusive {
        statusTracker.setSyncing(true)
        consume(authorizer.authorize())
    }

    suspend fun connectResult(data: Intent?): CloudSyncResult {
        if (data == null) return CloudSyncResult.Cancelled
        return exclusive {
            statusTracker.setSyncing(true)
            consume(authorizer.handleAuthorizationResult(data))
        }
    }

    suspend fun runBackgroundSync(): CloudSyncResult = exclusive {
        if (!settingsRepository.workspaceBinding.first().isBound) return@exclusive CloudSyncResult.Cancelled
        // Routine polls stay quiet.
        if (statusTracker.state.value.hasPendingLocalChanges) statusTracker.setSyncing(true)
        consume(authorizer.authorize()).also {
            if (it is CloudSyncResult.AuthorizationRequired) failure("Tap Sync now to reconnect your Google account.")
        }
    }

    /** Uploads everything, then clears this device. [afterClear] removes data kept outside the workspace database. */
    suspend fun syncAndDisconnect(afterClear: suspend () -> Unit): CloudSyncResult = exclusive {
        statusTracker.setSyncing(true)
        val result = consume(authorizer.authorize())
        if (result != CloudSyncResult.Success) return@exclusive result
        // Clearing the binding removes the settings screen and can cancel its coroutine.
        withContext(NonCancellable) {
            if (!cache.clearIfSynced()) {
                return@withContext failure("New edits arrived. Sync again before signing out.")
            }
            afterClear()
            settingsRepository.clearWorkspaceBinding()
            pendingAlarms.clear()
            authorizer.disconnect()
            result
        }
    }

    /** Runs [onEvent] for each server event until the stream ends. Returns false if the server has no event stream. */
    suspend fun listenForServerEvents(onEvent: () -> Unit): Boolean {
        val authorization = authorizer.authorize() as? AuthorizationOutcome.Authorized ?: return true
        val account = authorization.account
        if (!owns(settingsRepository.workspaceBinding.first(), account)) return true
        return apiFactory(account).listen(onEvent)
    }

    private suspend fun exclusive(block: suspend () -> CloudSyncResult): CloudSyncResult = mutex.withLock {
        try {
            block()
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            failure(error.message ?: "Could not finish syncing.")
        } finally {
            statusTracker.setSyncing(false)
        }
    }

    private suspend fun consume(authorization: AuthorizationOutcome, retry: Boolean = true): CloudSyncResult =
        when (authorization) {
            is AuthorizationOutcome.ResolutionRequired ->
                CloudSyncResult.AuthorizationRequired(authorization.pendingIntent)
            is AuthorizationOutcome.Failure -> failure(authorization.message)
            is AuthorizationOutcome.Authorized -> {
                val account = authorization.account
                val binding = settingsRepository.workspaceBinding.first()
                val result = if (binding.isBound && !owns(binding, account)) {
                    SyncResult.Failure(
                        "A different Google account owns the tasks on this device. " +
                            "Sign in with ${binding.email ?: "the original account"}."
                    )
                } else {
                    sync(account, binding)
                }
                when {
                    result is SyncResult.Success -> CloudSyncResult.Success
                    result is SyncResult.Failure && result.cause is WorkspaceUnauthorized && retry -> {
                        // Google Play services can return a cached token that has expired or been revoked.
                        authorizer.invalidate(account.accessToken)
                        consume(authorizer.authorize(), retry = false)
                    }
                    else -> failure((result as SyncResult.Failure).message)
                }
            }
        }

    private suspend fun sync(account: AuthorizedAccount, binding: WorkspaceBinding): SyncResult {
        val coveredSequence = statusTracker.state.value.changeSequence
        val result = syncService.sync(apiFactory(account), account.accountId, ownsCache = binding.isBound) {
            pendingAlarms += it
        }
        if (result is SyncResult.Success) {
            settingsRepository.bindWorkspace(account.accountId, account.email, account.displayName, nowProvider())
        }
        // A failed sync can still have committed server changes.
        for (id in pendingAlarms.toList()) {
            refreshReminder(id)
            pendingAlarms.remove(id)
        }
        if (result is SyncResult.Success) statusTracker.onSyncSuccess(coveredSequence)
        return result
    }

    private fun owns(binding: WorkspaceBinding, account: AuthorizedAccount): Boolean =
        binding.isBound && accountsMatch(binding.accountId, binding.email, account.accountId, account.email)

    private fun failure(message: String): CloudSyncResult.Failure {
        statusTracker.onSyncFailure(message)
        return CloudSyncResult.Failure(message)
    }
}

/**
 * Early versions stored a different account identifier, so a matching email also counts. The service still compares the
 * Google subject once a baseline exists.
 */
internal fun accountsMatch(
    boundAccountId: String?,
    boundEmail: String?,
    authorizedAccountId: String,
    authorizedEmail: String?
): Boolean {
    if (boundAccountId == authorizedAccountId) return true
    val bound = boundEmail?.trim()?.takeIf { it.isNotEmpty() } ?: return false
    return bound.equals(authorizedEmail?.trim(), ignoreCase = true)
}
