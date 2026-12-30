package com.notpr.emberlist.data.sync

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** [changes] are relative to the requested revision, or the whole workspace when [reset] is true. */
internal data class WorkspaceEnvelope(val revision: Long, val reset: Boolean, val changes: WorkspaceChanges) {
    fun applyTo(confirmed: Workspace): Workspace = (if (reset) Workspace() else confirmed) + changes
}

/** An upload that stays the same until the server accepts or rejects it, so a retry is safe. */
internal data class WorkspaceMutation(
    val id: String,
    val baseRevision: Long,
    val changes: WorkspaceChanges,
    val timeZone: String? = null
)

/** A failure with a message for the user. */
internal open class WorkspaceException(message: String) : IOException(message)
internal class WorkspaceConflict : WorkspaceException("The workspace changed during sync.")
internal class WorkspaceUnauthorized : WorkspaceException("Google sign-in expired. Reconnect your account.")

/** The server did not apply the upload and never will. */
internal class WorkspaceRejected(message: String) : WorkspaceException(message)

internal interface WorkspaceApi {
    suspend fun pull(since: Long?): WorkspaceEnvelope
    suspend fun push(mutation: WorkspaceMutation): WorkspaceEnvelope

    /** Runs [onEvent] for each server event until the stream ends. Returns false if the server has no event stream. */
    suspend fun listen(onEvent: () -> Unit): Boolean
}

/** docs/cloud.md defines this contract. */
internal class HttpWorkspaceApi(
    private val accountId: String,
    private val accessToken: String,
    private val origin: String = "https://emberlist.dev"
) : WorkspaceApi {
    override suspend fun pull(since: Long?): WorkspaceEnvelope =
        request(if (since == null) "" else "?since=$since", body = null)

    override suspend fun push(mutation: WorkspaceMutation): WorkspaceEnvelope = request("", encode(mutation))

    override suspend fun listen(onEvent: () -> Unit): Boolean = coroutineScope {
        val connection = open("?events=1", accept = "text/event-stream", readTimeoutMs = EVENT_READ_TIMEOUT_MS)
        // Reads block their thread. Closing the socket is the only way to cancel one.
        val closeOnCancel = launch(Dispatchers.IO, start = CoroutineStart.UNDISPATCHED) {
            try {
                awaitCancellation()
            } finally {
                withContext(NonCancellable + Dispatchers.IO) { connection.disconnect() }
            }
        }
        try {
            withContext(Dispatchers.IO) {
                val status = connection.responseCode
                if (status == 204) return@withContext false
                if (status != 200) throw failure(status, connection.errorText())
                connection.inputStream.bufferedReader().useLines { lines ->
                    lines.filter { it.startsWith("data:") }.forEach { _ -> onEvent() }
                }
                true
            }
        } catch (error: IOException) {
            ensureActive() // Closing the socket on cancellation also ends the read with an error.
            throw error
        } finally {
            closeOnCancel.cancel()
        }
    }

    private fun open(query: String, accept: String, readTimeoutMs: Int): HttpURLConnection {
        val connection = URL("$origin/api/workspace$query").openConnection() as HttpURLConnection
        // A redirect could carry the access token to another host.
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = 15_000
        connection.readTimeout = readTimeoutMs
        connection.setRequestProperty("Authorization", "Bearer $accessToken")
        connection.setRequestProperty("x-emberlist-account-id", accountId)
        connection.setRequestProperty("Accept", accept)
        return connection
    }

    private suspend fun request(query: String, body: String?): WorkspaceEnvelope = withContext(Dispatchers.IO) {
        val connection = open(query, accept = "application/json", readTimeoutMs = 30_000)
        try {
            if (body != null) {
                val bytes = body.toByteArray()
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setFixedLengthStreamingMode(bytes.size)
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                connection.outputStream.use { it.write(bytes) }
            }
            val status = connection.responseCode
            if (status != 200) throw failure(status, connection.errorText())
            decode(connection.inputStream.bufferedReader().use { it.readText() })
        } finally {
            connection.disconnect()
        }
    }

    private fun HttpURLConnection.errorText(): String =
        errorStream?.bufferedReader()?.use { it.readText() }.orEmpty()

    private fun failure(status: Int, body: String): WorkspaceException {
        val error = runCatching { syncDecoder.parseToJsonElement(body).jsonObject }.getOrNull()
        val code = (error?.get("error") as? JsonPrimitive)?.contentOrNull
        val message = (error?.get("message") as? JsonPrimitive)?.contentOrNull
        return when {
            status == 401 -> WorkspaceUnauthorized()
            status == 403 -> WorkspaceException(message ?: "This Google account cannot open this Emberlist workspace.")
            code == "revision_conflict" -> WorkspaceConflict()
            code == "mutation_id_reused" || status in setOf(400, 413, 415, 422) ->
                WorkspaceRejected(message ?: "The server rejected these changes (HTTP $status).")
            else -> WorkspaceException(message ?: "Emberlist sync is unavailable (HTTP $status).")
        }
    }

    private fun decode(body: String): WorkspaceEnvelope {
        val wire = syncDecoder.decodeFromString(WireEnvelope.serializer(), body)
        val schema = wire.payload["schemaVersion"]?.jsonPrimitive?.intOrNull
            ?: throw SerializationException("The workspace schema is missing.")
        if (schema > CURRENT_SYNC_SCHEMA_VERSION) {
            throw WorkspaceException("This workspace needs a newer version of Emberlist.")
        }
        if (wire.revision < 0 || schema < 1 || SYNC_COLLECTIONS.any { it !in wire.payload }) {
            throw SerializationException("The workspace response is incomplete.")
        }
        return WorkspaceEnvelope(
            wire.revision,
            wire.reset,
            WorkspaceChanges(workspaceOf(wire.payload), wire.removed.mapValues { it.value.toSet() })
        )
    }

    private fun encode(mutation: WorkspaceMutation): String = JsonObject(
        buildMap {
            put("baseRevision", JsonPrimitive(mutation.baseRevision))
            put("mutationId", JsonPrimitive(mutation.id))
            mutation.timeZone?.let { put("timeZone", JsonPrimitive(it)) }
            put("changes", collections { mutation.changes.rows[it].toSortedMap().values.toList() })
            put("removed", collections { mutation.changes.removed[it].orEmpty().sorted().map(::JsonPrimitive) })
        }
    ).toString()

    private fun collections(entries: (String) -> List<JsonElement>) =
        JsonObject(SYNC_COLLECTIONS.associateWith { JsonArray(entries(it)) }.filterValues { it.isNotEmpty() })

    @Serializable
    private data class WireEnvelope(
        val revision: Long,
        val reset: Boolean,
        val payload: JsonObject,
        val removed: Map<String, List<String>> = emptyMap()
    )

    private companion object {
        /** The server ends each stream after about 45 seconds. */
        const val EVENT_READ_TIMEOUT_MS = 60_000
    }
}
