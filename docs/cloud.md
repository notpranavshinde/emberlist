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
  "changes": {},
  "removed": { "reminders": ["example-id"] }
}
```

An envelope contains `revision`, `reset`, `payload` and `removed`. Payload uses schema 1 metadata and five arrays named projects, sections, tasks, reminders and locations. Upserts contain complete rows including deletion markers. Omitted collections in a mutation are unchanged. Hard deletions use arrays of IDs in `removed`.

Writers lock the workspace row. Each effective commit advances its revision once. A matching retry returns current changes since the original base. Reusing a UUID for different content returns 409 `mutation_id_reused`. A stale write returns 409 `revision_conflict`. Pull the latest data, reapply pending field edits and submit a new UUID. A retry after a lost response must use the original body and UUID.

A write accepts 4 MiB plus 64 KiB for JSON framing. The workspace holds up to 4 MiB of row data and 20,000 rows overall, at most 10,000 per collection. Successful writes prune receipts older than 30 days and hard-deletion records older than 90 days. Soft-deleted rows persist until explicitly removed.

## Cutover

1. Bring the old clients up to date and retain the original cloud file and Android private backup. If your current version offers JSON export, save a copy before upgrading. Keep exports private. Stop editing on previous versions.
2. Back up PostgreSQL, apply migrations and deploy both web and API. Sign back in on the most current account-bound device first. Its cache can initialize a revision-zero database. For a fresh install with a JSON backup, use Settings ? Cloud sync ? Import JSON on web before any edits. The server rejects imports once a revision exists. Android has no manual import button. Signing out on Android clears device-private backups.
3. Use Settings ? Cloud sync ? Export JSON on web to save a portable copy. Check counts, tasks, locations, recurrence and reminders before connecting another device. A new client without a confirmed baseline prefers a nonempty cloud workspace. Independently edited caches are not automatically merged at initial setup.
4. Keep the export and old cloud file until verified. Restoring a database with older revisions requires resetting client baselines after saving any unsent edits. Avoid running two deployments against different data sources.
