# Release tasks

- [ ] Take a private JSON export from the most current device. Back up the hosted database before migrating.
- [ ] Set the owner subject, OAuth clients, database URLs and origin from [server setup](web/README.md). Retire obsolete integration secrets.
- [ ] Apply migrations and deploy the API and web bundle together. Migrate the most current device first.
- [ ] Smoke-test owner login, two-device edits, recurring completion and sign-out against the deployed API.
- [ ] Verify database restore and the [release checklist](web/docs/security/launch-checklist.md).

## Android Release

- [ ] Repair ambiguous Compose selectors and activity startup handling so `connectedAndroidTest` passes reliably on physical devices.
- [ ] Update the Play Store Data Safety declaration for resettable anonymous product analytics before the next Android release.

## Security Follow-up

- [ ] Upgrade React Router when a release fixes `GHSA-qwww-vcr4-c8h2`; Emberlist uses client-only `HashRouter` and does not enable the affected RSC/Server Action mode.
