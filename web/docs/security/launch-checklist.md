# Release checks

- [ ] Back up the database and export the workspace. Verify restoration in isolation.
- [ ] Verify owner subject, Android app IDs, web callback and pinned origin. Remove retired credentials.
- [ ] Apply migrations. Confirm only the intended database role can read workspace tables.
- [ ] Run web CI, PostgreSQL integration tests, Android unit tests and emulator coverage.
- [ ] Exercise [the test matrix](test-matrix.md) with synthetic data before cutover.
- [ ] Check rate limits, headers, redacted logs and the privacy page. Verify reconnect after a listener failure.
- [ ] After cutover verify the owner's task counts and alerts on both clients.
