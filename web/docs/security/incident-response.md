# Incident response

Disable affected API traffic before investigating suspected exposure. Rotate compromised database and OAuth credentials, update both database URLs, and rotate the web session secret to invalidate cookies. Remove an affected Android client ID from the allowlist. Keep diagnostic data access-controlled and free of task content.

For suspected data corruption stop writes, preserve a database backup, restore into an isolated database and compare against a private export. Reset stale client baselines before resuming writes. Check [release gates](launch-checklist.md).
