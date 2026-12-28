package com.notpr.emberlist.data.sync

import android.content.Context

interface SyncPayloadStore {
    suspend fun exportSyncPayload(context: Context): SyncPayload

    suspend fun applySyncedPayloadIfUnchanged(
        context: Context,
        expected: SyncPayload,
        synced: SyncPayload
    ): Boolean
}
