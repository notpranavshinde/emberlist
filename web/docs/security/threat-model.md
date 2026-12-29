# Workspace trust boundaries

The browser and Android hold private task and location data locally. The server and PostgreSQL also process and store that content. Restrict database roles, transport and backups accordingly. The database must not be exposed to browsers through a public table API. See [owner authentication](adr-auth-architecture.md).

| Risk | Control and remaining exposure |
| --- | --- |
| Account confusion | Verify Google identity, configured owner and cache subject independently. Recheck binding before applying responses. |
| Cookie abuse | Encrypted host-only session, bounded lifetime, same-origin writes and no-store responses. XSS can still act as a signed-in user. |
| Lost or repeated writes | Row lock, base revision, atomic receipt and retry. Preserve pending edits on ambiguous network failures. |
| Missed events | Notifications contain no workspace content. Pull changes after reconnect and periodically while active. |
| Resource exhaustion | Rate limits, request and row limits, bounded stream lifetime. Distributed throttling needs Redis. |
| Content disclosure | No raw workspace data in logs or analytics. Protect database backups, exports and local caches. Sign-out does not remove cloud data. |

Device alarms and recurrence previews run on clients. Cloud writes validate row shapes. Clients remain responsible for consistent references and recurrence semantics.
