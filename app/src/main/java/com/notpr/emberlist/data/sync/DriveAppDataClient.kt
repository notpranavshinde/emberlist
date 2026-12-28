package com.notpr.emberlist.data.sync

import com.google.api.client.googleapis.javanet.GoogleNetHttpTransport
import com.google.api.client.http.ByteArrayContent
import com.google.api.client.http.GenericUrl
import com.google.api.client.http.HttpRequest
import com.google.api.client.http.HttpResponse
import com.google.api.client.http.HttpTransport
import com.google.api.client.json.gson.GsonFactory
import com.google.api.services.drive.Drive
import com.google.api.services.drive.model.File
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive

data class DriveFileRef(
    val id: String,
    val modifiedTimeMs: Long? = null
)

data class DriveRevision(val version: String, val etag: String)

class DriveRevisionConflict : IOException("The Drive workspace changed during sync.")

class UnsupportedDriveSchema : IOException("Remote sync data is from a newer app version.")

interface DriveAppDataClient {
    suspend fun listSyncFiles(name: String): List<DriveFileRef>
    suspend fun readRevision(fileId: String): DriveRevision
    suspend fun downloadPayload(fileId: String): SyncPayload
    suspend fun createPayload(name: String, payload: SyncPayload): String
    suspend fun updatePayload(fileId: String, revision: DriveRevision, payload: SyncPayload)
}

class GoogleDriveAppDataClient internal constructor(
    accessToken: String,
    transport: HttpTransport
) : DriveAppDataClient {
    constructor(accessToken: String) : this(accessToken, GoogleNetHttpTransport.newTrustedTransport())
    private val requestFactory = transport.createRequestFactory { request ->
        request.headers.authorization = "Bearer $accessToken"
        request.connectTimeout = 15_000
        request.readTimeout = 30_000
        request.numberOfRetries = 0
        request.isLoggingEnabled = false
        request.followRedirects = false
    }
    private val service = Drive.Builder(transport, GsonFactory.getDefaultInstance(), requestFactory.initializer)
        .setApplicationName("Emberlist")
        .build()

    override suspend fun listSyncFiles(name: String): List<DriveFileRef> = withContext(Dispatchers.IO) {
        buildList {
            var nextPage: String? = null
            do {
                val page = service.files().list()
                    .setSpaces("appDataFolder")
                    .setQ("name = '$name' and trashed = false")
                    .setFields("nextPageToken,files(id,modifiedTime)")
                    .setPageToken(nextPage)
                    .execute()
                page.files.orEmpty().forEach { file ->
                    file.id?.let { add(DriveFileRef(it, file.modifiedTime?.value)) }
                }
                nextPage = page.nextPageToken
            } while (nextPage != null)
        }
    }

    override suspend fun readRevision(fileId: String): DriveRevision = withContext(Dispatchers.IO) {
        // Drive v2 includes the ETag needed for atomic If-Match writes.
        val response = requestFactory.buildGetRequest(
            fileUrl("https://www.googleapis.com/drive/v2/files", fileId)
                .set("fields", "version,etag,labels/trashed")
        ).executeForWorkspace()
        val metadata = response.consume { syncPayloadJson.parseToJsonElement(parseAsString()) as JsonObject }
        val labels = metadata["labels"] as? JsonObject
        if (labels?.get("trashed")?.jsonPrimitive?.booleanOrNull == true) throw DriveRevisionConflict()
        val version = metadata["version"]?.jsonPrimitive?.contentOrNull
        val etag = metadata["etag"]?.jsonPrimitive?.contentOrNull
        if (version.isNullOrBlank() || etag.isNullOrBlank() || etag.startsWith("W/") || etag == "*") {
            throw IOException("Google Drive did not return a usable workspace revision.")
        }
        DriveRevision(version, etag)
    }

    override suspend fun downloadPayload(fileId: String): SyncPayload = withContext(Dispatchers.IO) {
        requestFactory.buildGetRequest(
            fileUrl("https://www.googleapis.com/drive/v3/files", fileId).set("alt", "media")
        ).executeForWorkspace().consume {
            val root = syncPayloadJson.parseToJsonElement(parseAsString()) as? JsonObject
                ?: throw SerializationException("Drive workspace must be a JSON object.")
            val schema = root["schemaVersion"]?.jsonPrimitive?.intOrNull
                ?: throw SerializationException("Drive workspace schema is missing or invalid.")
            if (schema > CURRENT_SYNC_SCHEMA_VERSION) throw UnsupportedDriveSchema()
            if (schema < 1 || SYNC_COLLECTIONS.any { it !in root }) {
                throw SerializationException("Drive workspace is missing required fields.")
            }
            syncPayloadJson.decodeFromJsonElement(SyncPayload.serializer(), root)
        }
    }

    override suspend fun createPayload(name: String, payload: SyncPayload): String = withContext(Dispatchers.IO) {
        val metadata = File().setName(name).setParents(listOf("appDataFolder")).setMimeType("application/json")
        val request = service.files().create(metadata, encode(payload)).setFields("id")
        request.mediaHttpUploader.isDirectUploadEnabled = true
        request.execute().id ?: throw IOException("Google Drive did not return the new workspace ID.")
    }

    override suspend fun updatePayload(fileId: String, revision: DriveRevision, payload: SyncPayload) {
        withContext(Dispatchers.IO) {
            val url = fileUrl("https://www.googleapis.com/upload/drive/v2/files", fileId)
                .set("uploadType", "media")
                .set("fields", "id")
            val request = requestFactory.buildPutRequest(url, encode(payload))
            request.headers.ifMatch = revision.etag
            request.executeForWorkspace().consume { Unit }
        }
    }

    private fun encode(payload: SyncPayload): ByteArrayContent =
        ByteArrayContent.fromString("application/json; charset=UTF-8", syncPayloadJson.encodeToString(payload))

    private fun fileUrl(base: String, id: String): GenericUrl =
        GenericUrl(base).apply { pathParts = pathParts + id }

    private fun HttpRequest.executeForWorkspace(): HttpResponse {
        throwExceptionOnExecuteError = false
        val response = execute()
        if (response.isSuccessStatusCode) return response
        response.disconnect()
        if (response.statusCode in setOf(404, 409, 412)) throw DriveRevisionConflict()
        throw IOException("Google Drive request failed (HTTP ${response.statusCode}).")
    }

    private inline fun <T> HttpResponse.consume(block: HttpResponse.() -> T): T =
        try {
            block()
        } finally {
            disconnect()
        }

    private companion object {
        val SYNC_COLLECTIONS = setOf("projects", "sections", "tasks", "reminders", "locations")
    }
}

internal val syncPayloadJson = Json {
    encodeDefaults = true
    ignoreUnknownKeys = true
}
