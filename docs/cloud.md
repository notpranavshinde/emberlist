# Cloud workspace

PostgreSQL is authoritative. Android and web cache the workspace and the last confirmed revision separately. An edit updates the UI immediately. The client sends only changed entities and deletion IDs. All five collections share a revision so a task, its successor and reminders can commit together.

## API

Both clients send `x-emberlist-account-id` with their Google subject to `/api/workspace`. A web request uses the encrypted session cookie. Browser writes also require the matching Origin. Android sends a short-lived Google bearer token. The server verifies the application, owner and account binding. See [configuration](../web/README.md).

- `GET` returns a full snapshot with `reset: true`. Revision zero means a new empty server.
- `GET ?since=N` returns a delta. A cursor ahead of the server or below the retained history floor gets a full reset.
- `GET ?events=1` returns a short-lived authenticated event stream. A ready or changed event prompts an incremental read. A 204 disables streaming. Foreground polling recovers missed events.
- `POST` accepts a JSON mutation and returns the same envelope as a pull since its base. This example removes a reminder.

```json
{
  "baseRevision": 7,
  "mutationId": "57f02777-5358-4492-918d-58cd52f1cb87",
  "timeZone": "America/Phoenix",
  "changes": {},
  "removed": { "reminders": ["example-id"] }
}
```

An envelope contains `revision`, `reset`, `payload` and `removed`. Payload uses schema 1 metadata and five arrays named projects, sections, tasks, reminders and locations. Upserts contain complete rows including deletion markers. The server can return changes to collections omitted by the client, including reminders created by task completion. Hard deletions use arrays of IDs in `removed`.

Writers lock the workspace row. Each effective commit advances its revision once. A matching retry returns current changes since the original base. Reusing a UUID for different content returns 409 `mutation_id_reused`. A stale write returns 409 `revision_conflict`. Pull the latest data, reapply pending field edits and submit a new UUID. A retry after a lost response must use the original body and UUID.

A write accepts 4 MiB plus 64 KiB for JSON framing. The workspace holds up to 4 MiB of row data and 20,000 rows overall, at most 10,000 per collection. Successful writes prune receipts older than 30 days and hard-deletion records older than 90 days. Soft-deleted rows persist until explicitly removed.

## Completion and recurrence

Normal writes include the device's IANA `timeZone` when the upload is prepared. Save it with the mutation for retries, even if the device changes zones. An initial transfer of existing data or a JSON import omits the zone, so newly inserted completed rows remain history. A transition of an existing live task to `COMPLETED` requires a zone and an integer `completedAt` in epoch milliseconds.

Clients optimistically change the selected task. They send its complete row with `status`, `completedAt` and `updatedAt` set, plus any independent edits. Reopening sets `status` to `OPEN` and `completedAt` to null. Completing forever also clears both recurrence rules at completion. While offline, related changes wait for sync. Undo before upload can cancel a pending completion entirely.

Under the workspace lock, the server compares the previous status to the submitted status. A new task completed offline also counts as a completion when the upload includes a zone. Repeated writes to an already completed task do not advance the series. The server applies all effects in the same revision and returns them in the normal delta.

- Complete direct open children only. A cascaded completion does not generate its own occurrence.
- Advance each valid due or deadline rule from the later of its scheduled day and the local completion day. Retain the scheduled wall time across daylight saving changes. A deadline without its own rule follows the due date by its original offset, measured in calendar days for all-day deadlines. Invalid or non-advancing rules yield no date.
- Create one open task if either date advances. Copy enabled, persistent reminders. Keep location and relative reminders, shift fixed alarms by the change in due time (or deadline for deadline-only tasks), and skip snoozes. The original retains its reminder definitions.
- On reopen, restore unchanged children completed by that operation. Soft-delete the untouched generated occurrence and remove its copied reminders by ID. Preserve a later edit to the occurrence, its children or its reminders, and keep its link to avoid creating another copy on re-completion.

Migration 004 stores these IDs and the effect revision privately in PostgreSQL. They are outside schema 1 exports. Older or imported completions have no recorded effects, so reopening them leaves other tasks alone. Neither client searches for duplicates or recreates missing tasks by title or date.

For an existing cloud installation, finish syncing old clients and take backups before upgrading. Apply migration 004 before serving the updated API and upgrade both clients together. Older clients generate their own occurrences and cannot submit new completions to the updated API.

## Cutover

1. Bring the old clients up to date and retain the original cloud file and Android private backup. If your current version offers JSON export, save a copy before upgrading. Keep exports private. Stop editing on previous versions.
2. Back up PostgreSQL, apply migrations and deploy both web and API. Sign back in on the most current account-bound device first. Its cache can initialize a revision-zero database. For a fresh install with a JSON backup, use Settings ? Cloud sync ? Import JSON on web before any edits. The server rejects imports once a revision exists. Android has no manual import button. Signing out on Android clears device-private backups.
3. Use Settings ? Cloud sync ? Export JSON on web to save a portable copy. Check counts, tasks, locations, recurrence and reminders before connecting another device. A new client without a confirmed baseline prefers a nonempty cloud workspace. Independently edited caches are not automatically merged at initial setup.
4. Keep the export and old cloud file until verified. Restoring a database with older revisions requires resetting client baselines after saving any unsent edits. Avoid running two deployments against different data sources.
