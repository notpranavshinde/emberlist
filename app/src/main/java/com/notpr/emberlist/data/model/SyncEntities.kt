package com.notpr.emberlist.data.model

import androidx.room.Entity
import androidx.room.PrimaryKey

/** The account and server revision that the baseline belongs to. The table has at most one row. */
@Entity(tableName = "sync_state")
data class SyncStateEntity(
    @PrimaryKey val id: Int = 0,
    val accountId: String,
    val revision: Long,
    /** True until the first upload of an existing cache to an empty server workspace is confirmed. */
    val seeding: Boolean = false,
    /** Set while the outbox holds an upload without a known result. */
    val mutationId: String? = null
)

/** A row exactly as the server last confirmed it. */
@Entity(tableName = "sync_baseline", primaryKeys = ["collection", "entityId"])
data class SyncBaselineEntity(val collection: String, val entityId: String, val json: String)

/** An entity change or request metadata for an unfinished upload. A null [json] is a hard delete. */
@Entity(tableName = "sync_outbox", primaryKeys = ["collection", "entityId"])
data class SyncOutboxEntity(val collection: String, val entityId: String, val json: String?)
