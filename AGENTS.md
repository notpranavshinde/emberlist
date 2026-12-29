# Emberlist
Personal, cloud-first task manager. Android (Kotlin/Room) and web (React/IndexedDB) share one PostgreSQL workspace API. Keep rules and authorization on the server. Local databases are account-bound caches. Preserve personal data, JSON export/import and unrelated edits. Never commit credentials, real user data or generated output. No production migration or deployment without explicit permission.

- Use subagents for large work with clear file ownership. Review the result.
- Keep the wire contract in docs/cloud.md and test changes across affected clients.
- Android: run .\gradlew.bat :app:compileDebugKotlin :app:testDebugUnitTest and exercise UI changes on an emulator when available.
- Web: from web/ run npm ci, npm audit --audit-level=high, npm run lint, npm test, npm run security:check and npm run build. Exercise UI changes with synthetic data at desktop and mobile widths.
- Report checks and limitations. Use disposable databases for integration tests.
