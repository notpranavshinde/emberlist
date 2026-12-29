package com.notpr.emberlist.data.settings

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

class SettingsRepository(private val dataStore: DataStore<Preferences>) {
    companion object {
        val KEY_WEEK_START = intPreferencesKey("week_start")
        val KEY_24H = booleanPreferencesKey("use_24h")
        val KEY_SHOW_COMPLETED_TODAY = booleanPreferencesKey("show_completed_today")
        val KEY_TODAY_SORT_MODE = stringPreferencesKey("today_sort_mode")
        val KEY_TODAY_GROUP_MODE = stringPreferencesKey("today_group_mode")
        val KEY_LAST_SYNCED_AT = stringPreferencesKey("last_synced_at")
        val KEY_ANALYTICS_ENABLED = booleanPreferencesKey("analytics_enabled")

        // Installed versions store the account under these names. Renaming them would unlink existing caches.
        val KEY_ACCOUNT_ID = stringPreferencesKey("drive_account_id")
        val KEY_ACCOUNT_EMAIL = stringPreferencesKey("drive_account_email")
        val KEY_ACCOUNT_NAME = stringPreferencesKey("drive_account_name")
        val KEY_INITIAL_SYNC = booleanPreferencesKey("drive_initial_sync_completed")
    }

    val settings: Flow<SettingsState> = dataStore.data.map { prefs ->
        SettingsState(
            weekStart = prefs[KEY_WEEK_START] ?: 1,
            use24h = prefs[KEY_24H] ?: false,
            showCompletedToday = prefs[KEY_SHOW_COMPLETED_TODAY] ?: false,
            todaySortMode = prefs[KEY_TODAY_SORT_MODE] ?: "MANUAL",
            todayGroupMode = prefs[KEY_TODAY_GROUP_MODE] ?: "NONE",
            lastSyncedAt = prefs[KEY_LAST_SYNCED_AT]?.toLongOrNull(),
            analyticsEnabled = prefs[KEY_ANALYTICS_ENABLED] ?: true
        )
    }

    val workspaceBinding: Flow<WorkspaceBinding> = dataStore.data.map { prefs ->
        WorkspaceBinding(
            accountId = prefs[KEY_ACCOUNT_ID],
            email = prefs[KEY_ACCOUNT_EMAIL],
            displayName = prefs[KEY_ACCOUNT_NAME],
            initialSyncCompleted = prefs[KEY_INITIAL_SYNC] ?: false
        )
    }

    suspend fun updateWeekStart(value: Int) {
        dataStore.edit { it[KEY_WEEK_START] = value }
    }

    suspend fun updateUse24h(value: Boolean) {
        dataStore.edit { it[KEY_24H] = value }
    }

    suspend fun updateShowCompletedToday(value: Boolean) {
        dataStore.edit { it[KEY_SHOW_COMPLETED_TODAY] = value }
    }

    suspend fun updateTodaySortMode(value: String) {
        dataStore.edit { it[KEY_TODAY_SORT_MODE] = value }
    }

    suspend fun updateTodayGroupMode(value: String) {
        dataStore.edit { it[KEY_TODAY_GROUP_MODE] = value }
    }

    suspend fun updateAnalyticsEnabled(value: Boolean) {
        dataStore.edit { it[KEY_ANALYTICS_ENABLED] = value }
    }

    /** Links the local cache to its account. */
    suspend fun bindWorkspace(accountId: String, email: String?, displayName: String?, syncedAt: Long? = null) {
        dataStore.edit { prefs ->
            prefs[KEY_ACCOUNT_ID] = accountId
            email?.let { prefs[KEY_ACCOUNT_EMAIL] = it } ?: prefs.remove(KEY_ACCOUNT_EMAIL)
            displayName?.let { prefs[KEY_ACCOUNT_NAME] = it } ?: prefs.remove(KEY_ACCOUNT_NAME)
            prefs[KEY_INITIAL_SYNC] = true
            // Whole minutes are enough for display, and spare a disk write on most foreground polls.
            syncedAt?.let { prefs[KEY_LAST_SYNCED_AT] = (it - it % 60_000L).toString() }
        }
    }

    suspend fun clearWorkspaceBinding() {
        dataStore.edit { prefs ->
            prefs.remove(KEY_LAST_SYNCED_AT)
            prefs.remove(KEY_ACCOUNT_ID)
            prefs.remove(KEY_ACCOUNT_EMAIL)
            prefs.remove(KEY_ACCOUNT_NAME)
            prefs.remove(KEY_INITIAL_SYNC)
        }
    }
}

data class WorkspaceBinding(
    val accountId: String? = null,
    val email: String? = null,
    val displayName: String? = null,
    val initialSyncCompleted: Boolean = false
) {
    val isBound: Boolean get() = !accountId.isNullOrBlank() && initialSyncCompleted
}

data class SettingsState(
    val weekStart: Int,
    val use24h: Boolean,
    val showCompletedToday: Boolean,
    val lastSyncedAt: Long?,
    val analyticsEnabled: Boolean,
    val todaySortMode: String = "MANUAL",
    val todayGroupMode: String = "NONE"
)
