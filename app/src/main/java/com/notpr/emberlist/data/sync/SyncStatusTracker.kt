package com.notpr.emberlist.data.sync

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

data class SyncRuntimeStatus(
    val isSyncing: Boolean = false,
    val hasPendingLocalChanges: Boolean = false,
    val isOnline: Boolean = true,
    val lastError: String? = null,
    val changeSequence: Long = 0
)

class SyncStatusTracker {
    private val _state = MutableStateFlow(SyncRuntimeStatus())
    val state: StateFlow<SyncRuntimeStatus> = _state.asStateFlow()

    fun setSyncing(value: Boolean) {
        _state.update { it.copy(isSyncing = value) }
    }

    fun setOnline(value: Boolean) {
        _state.update { it.copy(isOnline = value) }
    }

    fun markPendingLocalChanges() {
        _state.update { it.copy(hasPendingLocalChanges = true, changeSequence = it.changeSequence + 1) }
    }

    fun clearError() {
        _state.update { it.copy(lastError = null) }
    }

    fun onSyncSuccess(coveredSequence: Long) {
        _state.update {
            it.copy(hasPendingLocalChanges = it.changeSequence != coveredSequence, lastError = null)
        }
    }

    fun onSyncFailure(message: String) {
        _state.update { it.copy(lastError = message) }
    }
}
