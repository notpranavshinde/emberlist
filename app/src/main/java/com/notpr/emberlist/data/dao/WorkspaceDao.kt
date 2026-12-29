package com.notpr.emberlist.data.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import com.notpr.emberlist.data.model.SyncBaselineEntity
import com.notpr.emberlist.data.model.SyncOutboxEntity
import com.notpr.emberlist.data.model.SyncStateEntity

/** Sync bookkeeping, plus the hard deletes that only sync and backup import use. */
@Dao
interface WorkspaceDao {
    @Query("SELECT * FROM sync_state")
    suspend fun state(): SyncStateEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun saveState(state: SyncStateEntity)

    @Query("SELECT * FROM sync_baseline")
    suspend fun baseline(): List<SyncBaselineEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertBaseline(rows: List<SyncBaselineEntity>)

    @Query("DELETE FROM sync_baseline WHERE collection = :collection AND entityId = :id")
    suspend fun deleteBaseline(collection: String, id: String)

    @Query("SELECT * FROM sync_outbox")
    suspend fun outbox(): List<SyncOutboxEntity>

    @Insert
    suspend fun insertOutbox(rows: List<SyncOutboxEntity>)

    @Query("DELETE FROM sync_outbox")
    suspend fun clearOutbox()

    @Query("DELETE FROM sync_baseline")
    suspend fun clearBaseline()

    @Query("DELETE FROM sync_state")
    suspend fun clearState()

    @Transaction
    suspend fun clearSync() {
        clearOutbox()
        clearBaseline()
        clearState()
    }

    @Query("DELETE FROM projects WHERE id = :id")
    suspend fun deleteProject(id: String)

    @Query("DELETE FROM sections WHERE id = :id")
    suspend fun deleteSection(id: String)

    @Query("DELETE FROM tasks WHERE id = :id")
    suspend fun deleteTask(id: String)

    @Query("DELETE FROM locations WHERE id = :id")
    suspend fun deleteLocation(id: String)

    @Query("DELETE FROM projects")
    suspend fun clearProjects()

    @Query("DELETE FROM sections")
    suspend fun clearSections()

    @Query("DELETE FROM tasks")
    suspend fun clearTasks()

    @Query("DELETE FROM reminders")
    suspend fun clearReminders()

    @Query("DELETE FROM locations")
    suspend fun clearLocations()

    @Query("DELETE FROM activity_events")
    suspend fun clearActivity()

    /** Keeps the sync baseline, so the deletions still reach the server. */
    @Transaction
    suspend fun clearContent() {
        clearProjects()
        clearSections()
        clearTasks()
        clearReminders()
        clearLocations()
        clearActivity()
    }
}
