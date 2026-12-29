package com.notpr.emberlist

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.notpr.emberlist.data.settings.SettingsRepository
import java.io.File
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class SettingsRepositoryTest {
    private lateinit var file: File
    private lateinit var scope: TestScope
    private lateinit var dataStore: DataStore<Preferences>
    private lateinit var repository: SettingsRepository

    @Before
    fun setUp() {
        file = File.createTempFile("emberlist-settings", ".preferences_pb").apply { delete() }
        scope = TestScope(UnconfinedTestDispatcher())
        dataStore = PreferenceDataStoreFactory.create(scope = scope, produceFile = { file })
        repository = SettingsRepository(dataStore)
    }

    @After
    fun tearDown() {
        scope.cancel()
        file.delete()
    }

    @Test
    fun todayOrganizationPreferencesArePersisted() = runBlocking {
        repository.updateTodaySortMode("PRIORITY")
        repository.updateTodayGroupMode("PROJECT")

        val settings = repository.settings.first()
        assertEquals("PRIORITY", settings.todaySortMode)
        assertEquals("PROJECT", settings.todayGroupMode)
    }

    @Test
    fun accountLinkedByAnEarlierVersionIsStillRecognized() = runBlocking {
        dataStore.edit {
            it[stringPreferencesKey("drive_account_id")] = "account-1"
            it[stringPreferencesKey("drive_account_email")] = "person@example.com"
            it[booleanPreferencesKey("drive_initial_sync_completed")] = true
        }

        val binding = repository.workspaceBinding.first()
        assertTrue(binding.isBound)
        assertEquals("account-1", binding.accountId)
        assertEquals("person@example.com", binding.email)

        repository.clearWorkspaceBinding()
        assertFalse(repository.workspaceBinding.first().isBound)
    }
}
