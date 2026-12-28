# Emberlist modernization plan

## Approach

Keep Room, IndexedDB, Drive sync and the existing clients. Replace one workflow at a time so each change can be tested against existing data, offline behavior, keyboard navigation and touch input. A separate client rewrite would require two new implementations of recurrence, reminders, account binding and merge repair before users could safely switch.

## First pass

| Owner | Responsibility | Acceptance checks |
| --- | --- | --- |
| Android UI | Build Today groups once, reuse the child index and render task rows through one path. Show the local date, counts, overdue items and selection actions. | Manual ordering, duplicate project names, expansion, selection and completion controls work together. |
| Android data presentation | Share project and section lookups and refresh the Today queries when local date or zone changes. | Test 23-hour and 25-hour days, date broadcasts, foreground refresh and observer cleanup. |
| Web workspace | Share keyboard selection and bulk dialogs across the five list views. Index row metadata and project groups. | Select All targets eligible visible tasks. Typing and open overlays retain their shortcuts. Orphaned sections leave tasks reachable. |
| Web navigation and design | Share a local day clock, Today results and badge counts. Index search once per snapshot. Load the public pages separately. Give Today a readable, responsive schedule. | Check desktop and phone widths, timed tasks, search, completion and reopening, selection, project views and public routes. |
| Integration | Refresh dependencies after the audit, run both verification suites, and review the implementation across clients. | Keep the lockfile reproducible, inspect audit results and document remaining failures. |

Android counts top-level tasks in Today. Web counts the dated tasks shown in its list, including independently dated subtasks. Preserve these existing differences until the two clients have an agreed subtask policy. A completed-today count includes tasks that were due on other days, so it does not measure the percentage of today's plan completed.

## Sync replacement

Drive remains the shared store. The workspace stays on schema 1. The browser transport now uses protocol 2, so deploy the API and browser bundle together. Cached browser writers receive HTTP 428 and need a reload. The new browser refuses to write through an older endpoint. Older Android builds access Drive directly and can still perform unconditional writes, so update all devices before relying on conflict protection.

| Stage | Android | Web |
| --- | --- | --- |
| Schedule | Room invalidations schedule delayed WorkManager jobs. Activation and reconnect can start one immediately. | One queue batches edits for 1.5 seconds with a 10-second maximum wait. Visible tabs check every five minutes. Transient failures back off from five seconds to five minutes. |
| Read | The authorized account and its token stay together for the run. | The API checks the browser's expected Google account against the authenticated session. |
| Merge | Read a consistent Room snapshot and merge by entity ID. | Read data and mutation generation in one IndexedDB transaction and repair recurrence before upload. |
| Write | Check the Drive version around the download. Use the strong ETag for an update. | Send the observed file ID and revision to the API. The API verifies them and updates Drive with the strong ETag. |
| Commit | Recheck Room in a transaction. Restart if it changed. Refresh affected reminder alarms after a successful commit. | Reconcile with the latest browser edits in the commit transaction. Acknowledge only the generation and contents confirmed on Drive. |

Both clients skip equivalent uploads and start again from fresh snapshots on a conflict. Newer timestamps win per entity. A deletion wins an equal timestamp for tasks, projects and sections. Other ties compare scalar values in ascending field-name order. The first unequal value decides the winner, with null below a present value and numbers compared numerically. Independent edits to different fields of the same entity can still conflict.

Drive permits duplicate names. Both clients recheck before and after creation and select the newest modification time, then the greatest file ID. A simultaneous first sync can leave a second file. Keep it for recovery. An unreadable workspace requires explicit replacement from a nonempty cache. A newer schema requires an app update.

### Release rehearsal

Use two isolated test accounts for account switching and two independent clients on the same test account for conflict checks. Complete one task offline, edit another on the second client, reconnect, then reload both. Repeat with an upload paused until the second client commits. Check that both edits survive, unchanged reloads do not write, and a save racing sign-out keeps the cache. Exercise real Drive authorization and conditional writes on Android and web before release.

## Next passes

1. **Web application boundaries.** Extract the quick-add editor and its draft state from App.tsx. Exercise edits, bulk paste, reminder preservation, shortcut focus and cancel before moving on to route modules. Measure the initial workspace bundle and time to first usable list before and after.
2. **Android list consistency.** Apply the Today projection pattern to remaining screens where profiling shows repeated work. Compare frame timing for scrolling, expanding and reordering on the same emulator and synthetic workspace. Exercise TalkBack, large text and landscape layout.
3. **Cross-client behavior.** Agree on the treatment of independently dated children and compare both clients against the same synthetic fixtures. Cover DST, recurring successors, deadlines, reminder cloning, deletion repair and backup boundaries before considering changes to persistent formats.

For each pass, keep the changes independently reversible and run the applicable checks in [the repository guide](../AGENTS.md). Record baseline and result on the same device and dataset. Selector timings alone do not measure end-to-end interaction latency.
