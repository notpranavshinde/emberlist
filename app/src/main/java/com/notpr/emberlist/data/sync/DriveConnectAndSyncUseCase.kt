package com.notpr.emberlist.data.sync

import android.app.PendingIntent
import android.content.Intent
import com.notpr.emberlist.data.settings.SettingsRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

sealed interface DriveConnectAndSyncResult {
    data class Success(val result: SyncResult.Success) : DriveConnectAndSyncResult
    data class AuthorizationRequired(val pendingIntent: PendingIntent) : DriveConnectAndSyncResult
    data object Cancelled : DriveConnectAndSyncResult
    data class Failure(val message: String) : DriveConnectAndSyncResult
}

class DriveConnectAndSyncUseCase(
    private val authManager: DriveAuthManager,
    private val syncService: DriveSyncService,
    private val settingsRepository: SettingsRepository,
    private val statusTracker: SyncStatusTracker,
    private val refreshReminder: suspend (String) -> Unit,
    private val driveClientFactory: (String) -> DriveAppDataClient = ::GoogleDriveAppDataClient
) {
    private val mutex = Mutex()
    private val pendingAlarms = mutableSetOf<String>()

    suspend fun connectResult(data: Intent?): DriveConnectAndSyncResult {
        if (data == null) return DriveConnectAndSyncResult.Cancelled
        return mutex.withLock { consumeAuthorization(authManager.handleAuthorizationResult(data)) }
    }

    suspend fun start(selectAccount: Boolean = false): DriveConnectAndSyncResult =
        mutex.withLock { consumeAuthorization(authManager.authorize(selectAccount)) }

    suspend fun runBackgroundSync(): DriveConnectAndSyncResult = mutex.withLock {
        if (!settingsRepository.driveWorkspace.first().isBound) return DriveConnectAndSyncResult.Cancelled
        consumeAuthorization(authManager.authorize())
    }

    suspend fun syncAndDisconnect(clearLocalWorkspace: suspend (SyncPayload) -> Boolean): DriveConnectAndSyncResult =
        mutex.withLock {
            val result = consumeAuthorization(authManager.authorize())
            if (result is DriveConnectAndSyncResult.Success) {
                // Clearing the binding removes the settings screen and can cancel its coroutine.
                return@withLock withContext(NonCancellable) {
                    try {
                        if (!clearLocalWorkspace(result.result.payload)) {
                            return@withContext failure("New edits arrived. Sync again before signing out.")
                        }
                        settingsRepository.clearDriveWorkspaceBinding()
                        pendingAlarms.clear()
                        authManager.disconnect()
                        result
                    } catch (error: Exception) {
                        failure(error.message ?: "Could not finish signing out.")
                    }
                }
            }
            result
        }

    suspend fun replaceCorruptRemoteWithLocal(): DriveConnectAndSyncResult =
        mutex.withLock { consumeAuthorization(authManager.authorize(), recoverCorrupt = true) }

    private suspend fun consumeAuthorization(
        authorization: DriveAuthorizationResult,
        recoverCorrupt: Boolean = false
    ): DriveConnectAndSyncResult = when (authorization) {
        is DriveAuthorizationResult.ResolutionRequired ->
            DriveConnectAndSyncResult.AuthorizationRequired(authorization.pendingIntent)
        is DriveAuthorizationResult.Failure -> failure(authorization.message)
        is DriveAuthorizationResult.Authorized -> {
            val access = authorization.access
            val binding = settingsRepository.driveWorkspace.first()
            val matches = binding.isBound && driveAccountsMatch(
                binding.accountId, binding.email, access.accountId, access.email
            )
            when {
                recoverCorrupt && !matches -> failure(
                    "Sign in with ${binding.email ?: "the account that owns this device cache"} before replacing its cloud workspace."
                )
                binding.isBound && !matches -> failure(
                    "A different Google account owns this device cache. Sign in with ${binding.email ?: "the original account"}."
                )
                else -> syncAuthorized(access, recoverCorrupt)
            }
        }
    }

    private suspend fun syncAuthorized(
        access: AuthorizedDriveAccess,
        recoverCorrupt: Boolean
    ): DriveConnectAndSyncResult {
        val coveredSequence = statusTracker.state.value.changeSequence
        statusTracker.setSyncing(true)
        statusTracker.clearError()
        return try {
            val client = driveClientFactory(access.accessToken)
            val result = if (recoverCorrupt) syncService.replaceCorruptRemoteWithLocal(client) else syncService.sync(client)
            when (result) {
                is SyncResult.Success -> {
                    statusTracker.onSyncSuccess(coveredSequence)
                    settingsRepository.recordDriveSync(
                        accountId = access.accountId,
                        email = access.email,
                        displayName = access.displayName,
                        syncedAt = result.syncedAt,
                        hasPendingChanges = { statusTracker.state.value.hasPendingLocalChanges }
                    )
                    pendingAlarms.addAll(result.changedReminderIds)
                    for (id in pendingAlarms.toList()) {
                        refreshReminder(id)
                        pendingAlarms.remove(id)
                    }
                    DriveConnectAndSyncResult.Success(result)
                }
                is SyncResult.Failure -> failure(result.message)
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            failure(if (pendingAlarms.isEmpty()) "Could not finish saving sync changes."
                else "Workspace saved. Sync again to refresh reminders.")
        } finally {
            statusTracker.setSyncing(false)
        }
    }

    private fun failure(message: String): DriveConnectAndSyncResult.Failure {
        statusTracker.onSyncFailure(message)
        return DriveConnectAndSyncResult.Failure(message)
    }
}

internal fun driveAccountsMatch(
    boundAccountId: String?,
    boundEmail: String?,
    authorizedAccountId: String,
    authorizedEmail: String?
): Boolean {
    if (boundAccountId == authorizedAccountId) return true
    val normalizedBoundEmail = boundEmail?.trim()?.takeIf { it.isNotEmpty() }
    val normalizedAuthorizedEmail = authorizedEmail?.trim()?.takeIf { it.isNotEmpty() }
    return normalizedBoundEmail != null &&
        normalizedAuthorizedEmail != null &&
        normalizedBoundEmail.equals(normalizedAuthorizedEmail, ignoreCase = true)
}
