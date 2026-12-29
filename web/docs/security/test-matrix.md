# Security test matrix

| Surface | Required checks |
| --- | --- |
| OAuth | State mismatch, expiration, unsafe return paths, unexpected subject, old session rejection and logout |
| Workspace | Wrong owner or Android client, missing or mismatched account header, origin rejection, invalid JSON, oversize bodies and no-store headers |
| PostgreSQL | Fresh schema, upgrade, competing commits, lost-response replay, rollback, pruning and reset, incremental deletes and live notification |
| Clients | Pending edits survive retries, cross-tab edits, sign-out, mismatched binding, cold bootstrap and reconnect |
| Release | Real Google web and Android sign-in, one edit in each direction, recurring completion, private export and database recovery |
| Privacy | No credentials or content in logs, event streams or analytics. Stats remains independently authenticated. |

Run [the server checks](../../README.md) and [Android checks](../../../AGENTS.md).
