package com.notpr.emberlist

import com.google.api.client.testing.http.MockHttpTransport
import com.google.api.client.testing.http.MockLowLevelHttpRequest
import com.google.api.client.testing.http.MockLowLevelHttpResponse
import com.notpr.emberlist.data.sync.DriveRevision
import com.notpr.emberlist.data.sync.DriveRevisionConflict
import com.notpr.emberlist.data.sync.GoogleDriveAppDataClient
import com.notpr.emberlist.data.sync.SyncPayload
import com.notpr.emberlist.data.sync.UnsupportedDriveSchema
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class GoogleDriveAppDataClientTest {
    @Test
    fun parsesFileVersionAndStrongEtag() = runBlocking {
        val transport = Transport("""{"version":"123","etag":"\"etag-123\"","labels":{"trashed":false}}""")

        assertEquals(DriveRevision("123", "\"etag-123\""), transport.client.readRevision("workspace"))
        assertEquals("GET", transport.method)
        assertTrue(transport.request.url.contains("/drive/v2/files/workspace"))
    }

    @Test
    fun updateSendsReadEtagAndMapsPreconditionFailureToRetryableConflict() = runBlocking {
        val transport = Transport(content = "{}", statusCode = 412)
        val revision = DriveRevision("123", "\"etag-123\"")
        val result = runCatching { transport.client.updatePayload("workspace", revision, SyncPayload()) }

        assertTrue(result.exceptionOrNull() is DriveRevisionConflict)
        assertEquals("PUT", transport.method)
        assertEquals(revision.etag, transport.request.getFirstHeaderValue("If-Match"))
        assertTrue(transport.request.url.contains("/upload/drive/v2/files/workspace"))
    }

    @Test
    fun futureSchemaIsRejectedBeforeAttemptingToDecodeItsContents() = runBlocking {
        val transport = Transport("""{"schemaVersion":999,"tasks":{"unexpected":"format"}}""")
        val result = runCatching { transport.client.downloadPayload("workspace") }

        assertTrue(result.exceptionOrNull() is UnsupportedDriveSchema)
    }

    private class Transport(content: String, statusCode: Int = 200) : MockHttpTransport() {
        val client = GoogleDriveAppDataClient("test-token", this)
        lateinit var method: String
        lateinit var request: MockLowLevelHttpRequest
        private val response = MockLowLevelHttpResponse()
            .setContentType("application/json")
            .setStatusCode(statusCode)
            .setContent(content)

        override fun buildRequest(method: String, url: String): MockLowLevelHttpRequest {
            this.method = method
            return MockLowLevelHttpRequest(url).setResponse(response).also { request = it }
        }
    }
}
