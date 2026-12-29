# Emberlist

A personal task manager for Android and the web. The owner signs in with Google. PostgreSQL holds the shared workspace. Room and IndexedDB cache it for fast views and optimistic edits.

## Features

- Inbox, Today, Upcoming, Search, projects, sections, lists, and boards
- Natural-language task entry for dates, deadlines, priorities, projects, recurrence, and reminders
- Subtasks, bulk task entry, multi-select actions, and undo
- Recurring due dates and deadlines
- Android reminder notifications with complete, snooze, and open actions
- JSON export and import
- Seven-file retention for private Android backups

## Cloud setup

See [the server setup](web/README.md) for the database, Google OAuth clients and environment. The [workspace protocol](docs/cloud.md) covers revisions, conflict handling, live updates and migration. The web app and Android must target the same API.

Before switching, bring your old clients up to date and keep a private copy of the latest data. The first account-bound client can seed an empty database. Verify the result before opening a second device. The new clients do not read or delete the old Google Drive file.

Activity history stays out of cloud sync. Android manual backups can include it. Android OS backup and device transfer exclude tasks, locations, account bindings and private snapshots.

## Android development

Requirements:

- JDK 17
- Android SDK 34
- Android Studio or Gradle

Windows:

```powershell
.\gradlew.bat :app:compileDebugKotlin
.\gradlew.bat test
.\gradlew.bat installDebug
```

macOS and Linux:

```bash
./gradlew :app:compileDebugKotlin
./gradlew test
./gradlew installDebug
```

Android 8.0 (API 26) is the minimum supported version. Debug and release builds use different signing keys and cannot update one another in place.

## Verification

Run the checks in [AGENTS.md](AGENTS.md). Run the PostgreSQL integration suite with a disposable database as described in [web/README.md](web/README.md). See [release tasks](TODO.md) and [security notes](web/docs/security/threat-model.md).
