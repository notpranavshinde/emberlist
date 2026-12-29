package com.notpr.emberlist.data.sync

import com.notpr.emberlist.data.model.TaskEntity
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.descriptors.elementNames
import kotlinx.serialization.json.JsonNull
import org.junit.Assert.assertEquals
import org.junit.Test

@OptIn(ExperimentalSerializationApi::class)
class SyncPayloadSerializationTest {
    @Test
    fun wireRowsIncludeNullAndDefaultFields() {
        val row = SyncPayload(tasks = listOf(task())).toWorkspace()[TASKS].getValue("t1")

        assertEquals(TaskEntity.serializer().descriptor.elementNames.toSet(), row.keys)
        assertEquals(JsonNull, row["deletedAt"])
    }
}
