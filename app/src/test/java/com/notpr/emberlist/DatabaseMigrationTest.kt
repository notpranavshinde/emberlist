package com.notpr.emberlist

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.notpr.emberlist.data.EmberlistDatabase
import java.io.File
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class DatabaseMigrationTest {
    @Test
    fun version6WorkspaceKeepsItsTasksAndStartsWithoutABaseline() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val file = context.getDatabasePath("migration-test.db").apply { parentFile?.mkdirs() }
        SQLiteDatabase.openOrCreateDatabase(file, null).use { old ->
            createSchema(old, version = 6)
            old.execSQL(
                "INSERT INTO tasks (id, title, description, priority, allDay, deadlineAllDay, status, `order`, " +
                    "createdAt, updatedAt) VALUES ('t1', 'Keep me', '', 'P1', 1, 0, 'OPEN', 0, 1, 1)"
            )
        }

        // Room validates the migrated tables against the current entities when it opens the file.
        val db = Room.databaseBuilder(context, EmberlistDatabase::class.java, file.name)
            .addMigrations(EmberlistDatabase.MIGRATION_6_7)
            .build()
        try {
            assertEquals("Keep me", db.taskDao().getAll().single().title)
            assertNull(db.workspaceDao().state())
        } finally {
            db.close()
        }
    }

    private fun createSchema(db: SQLiteDatabase, version: Int) {
        val schema = File("schemas/${EmberlistDatabase::class.java.name}/$version.json").readText()
        val database = Json.parseToJsonElement(schema).jsonObject.getValue("database").jsonObject
        for (entity in database.getValue("entities").jsonArray.map { it.jsonObject }) {
            val table = entity.getValue("tableName").jsonPrimitive.content
            val indices = entity["indices"]?.jsonArray.orEmpty().map { it.jsonObject }
            for (definition in listOf(entity) + indices) {
                db.execSQL(definition.getValue("createSql").jsonPrimitive.content.replace("\${TABLE_NAME}", table))
            }
        }
        db.version = version
    }
}
