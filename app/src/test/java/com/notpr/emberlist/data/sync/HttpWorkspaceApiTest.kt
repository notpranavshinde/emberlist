package com.notpr.emberlist.data.sync

import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HttpWorkspaceApiTest {
    private val server = StubServer()
    private val api = HttpWorkspaceApi("google-subject", "token-1", server.origin)

    @After
    fun tearDown() = server.close()

    @Test
    fun pullsAFullWorkspaceAndADelta() = runBlocking {
        server.reply(200, envelope(revision = 3, reset = true))
        val full = api.pull(null)
        assertEquals("GET /api/workspace HTTP/1.1", server.requestLine)
        assertEquals("Bearer token-1", server.headers["authorization"])
        assertEquals("google-subject", server.headers["x-emberlist-account-id"])
        assertEquals(3L, full.revision)
        assertTrue(full.reset)

        server.reply(200, envelope(revision = 4, reset = false, removed = """{"reminders":["r1"]}"""))
        val delta = api.pull(3)
        assertEquals("GET /api/workspace?since=3 HTTP/1.1", server.requestLine)
        assertFalse(delta.reset)
        assertEquals(setOf("r1"), delta.changes.removed[REMINDERS])
    }

    @Test
    fun acceptsRowsThatOmitOptionalFields() = runBlocking {
        val row = """{"id":"t1","title":"Old client","description":"","projectId":null,"sectionId":null,
            "priority":"P4","dueAt":null,"allDay":true,"status":"OPEN","completedAt":null,"parentTaskId":null,
            "locationId":null,"locationTriggerType":null,"order":0,"createdAt":1,"updatedAt":1}"""
        server.reply(200, envelope(revision = 1, reset = true, tasks = "[$row]"))

        assertEquals(task(title = "Old client"), api.pull(null).applyTo(Workspace()).toPayload().tasks.single())
    }

    @Test
    fun postsOnlyTheChangedRowsWithEveryField() = runBlocking {
        server.reply(200, envelope(revision = 8, reset = false))
        val changes = WorkspaceChanges(
            SyncPayload(tasks = listOf(task("b"), task("a"))).toWorkspace(),
            mapOf(REMINDERS to setOf("r2", "r1"), TASKS to emptySet())
        )

        api.push(WorkspaceMutation("mutation-1", 7, changes, "America/Phoenix"))

        assertEquals("POST /api/workspace HTTP/1.1", server.requestLine)
        assertTrue(server.headers.getValue("content-type").startsWith("application/json"))
        val body = Json.parseToJsonElement(server.body).jsonObject
        assertEquals(setOf("baseRevision", "mutationId", "changes", "removed", "timeZone"), body.keys)
        assertEquals("America/Phoenix", body.getValue("timeZone").jsonPrimitive.content)
        assertEquals("7", body.getValue("baseRevision").jsonPrimitive.content)
        assertEquals("mutation-1", body.getValue("mutationId").jsonPrimitive.content)
        assertEquals(setOf("tasks"), body.getValue("changes").jsonObject.keys)
        val tasks = body.getValue("changes").jsonObject.getValue("tasks") as JsonArray
        assertEquals(listOf("a", "b"), tasks.map { it.jsonObject.getValue("id").jsonPrimitive.content })
        assertEquals(JsonNull, tasks[0].jsonObject["dueAt"])
        assertEquals("""{"reminders":["r1","r2"]}""", body.getValue("removed").toString())
        assertEquals(2, tasks.jsonArray.size)
    }

    @Test
    fun seedAndLegacyUploadsOmitTheZone() = runBlocking {
        server.reply(200, envelope(revision = 1, reset = false))
        api.push(WorkspaceMutation("seed", 0, WorkspaceChanges()))
        assertFalse("timeZone" in Json.parseToJsonElement(server.body).jsonObject)
    }

    @Test
    fun mapsErrorsToRecoverableOutcomes() = runBlocking {
        val mutation = WorkspaceMutation("mutation-1", 0, WorkspaceChanges())
        suspend fun failure(status: Int, body: String): Throwable? {
            server.reply(status, body)
            return runCatching { api.push(mutation) }.exceptionOrNull()
        }

        assertTrue(failure(409, """{"error":"revision_conflict"}""") is WorkspaceConflict)
        assertTrue(failure(409, """{"error":"mutation_id_reused"}""") is WorkspaceRejected)
        assertTrue(failure(400, """{"error":"invalid_request","message":"Bad title"}""") is WorkspaceRejected)
        assertTrue(failure(401, """{"error":"signed_out"}""") is WorkspaceUnauthorized)
        // These can succeed later with the same upload.
        for ((status, body) in listOf(
            409 to """{"error":"account_mismatch","message":"Sign in again"}""",
            403 to """{"error":"owner_required"}""",
            429 to "",
            503 to "<html>",
            302 to ""
        )) {
            assertEquals(WorkspaceException::class, failure(status, body)!!::class)
        }
    }

    @Test
    fun rejectsIncompleteAndNewerWorkspaces() = runBlocking {
        server.reply(200, """{"revision":1,"reset":true,"payload":{"schemaVersion":1,"tasks":[]},"removed":{}}""")
        assertTrue(runCatching { api.pull(null) }.exceptionOrNull() is SerializationException)

        server.reply(200, """{"revision":1,"reset":true,"payload":{"schemaVersion":2,"tasks":{}},"removed":{}}""")
        assertTrue(runCatching { api.pull(null) }.exceptionOrNull()?.message.orEmpty().contains("newer version"))
    }

    @Test
    fun reportsEachServerEventAndMissingEventSupport() = runBlocking {
        var events = 0
        server.reply(200, "retry: 1500\ndata: ready\n\ndata: changed\n\n", "text/event-stream")
        assertTrue(api.listen { events++ })
        assertEquals("GET /api/workspace?events=1 HTTP/1.1", server.requestLine)
        assertEquals(2, events)

        server.reply(204, "")
        assertFalse(api.listen { events++ })
        assertEquals(2, events)
    }

    @Test
    fun cancellingTheEventStreamClosesTheConnection() = runBlocking {
        val ready = CompletableDeferred<Unit>()
        server.reply(200, "data: ready\n\n", "text/event-stream", keepOpen = true)
        val listener = launch(Dispatchers.Default) { api.listen { ready.complete(Unit) } }
        withTimeout(5_000) { ready.await() }

        withTimeout(5_000) { listener.cancelAndJoin() }
    }

    private fun envelope(revision: Int, reset: Boolean, tasks: String = "[]", removed: String = "{}") =
        """{"revision":$revision,"reset":$reset,"payload":{"schemaVersion":1,"exportedAt":0,"deviceId":"cloud",
            "payloadId":"x","source":"cloud","projects":[],"sections":[],"tasks":$tasks,"reminders":[],
            "locations":[]},"removed":$removed}"""
}

/** Answers one request per connection with the latest reply. */
private class StubServer : AutoCloseable {
    private val socket = ServerSocket(0, 5, InetAddress.getLoopbackAddress())
    val origin = "http://${socket.inetAddress.hostAddress}:${socket.localPort}"
    @Volatile private var response = ""
    @Volatile private var keepOpen = false
    @Volatile var requestLine = ""
    @Volatile var headers = emptyMap<String, String>()
    @Volatile var body = ""

    init {
        thread(isDaemon = true) {
            while (!socket.isClosed) runCatching { socket.accept() }.getOrNull()?.use { client ->
                val input = client.getInputStream().bufferedReader(Charsets.ISO_8859_1)
                requestLine = input.readLine() ?: return@use
                headers = generateSequence { input.readLine()?.takeIf { it.isNotEmpty() } }
                    .associate { it.substringBefore(':').lowercase() to it.substringAfter(':').trim() }
                body = String(CharArray(headers["content-length"]?.toInt() ?: 0) { input.read().toChar() })
                client.getOutputStream().write(response.toByteArray())
                if (keepOpen) input.read()
            }
        }
    }

    fun reply(status: Int, body: String, contentType: String = "application/json", keepOpen: Boolean = false) {
        this.keepOpen = keepOpen
        val location = if (status == 302) "Location: https://example.invalid/\r\n" else ""
        response = "HTTP/1.1 $status Status\r\nContent-Type: $contentType\r\n$location" +
            (if (status == 204 || keepOpen) "" else "Content-Length: ${body.toByteArray().size}\r\n") +
            "Connection: close\r\n\r\n$body"
    }

    override fun close() = socket.close()
}
