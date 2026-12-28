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

## Next passes

1. **Web application boundaries.** Extract the quick-add editor and its draft state from App.tsx. Exercise edits, bulk paste, reminder preservation, shortcut focus and cancel before moving on to route modules. Measure the initial workspace bundle and time to first usable list before and after.
2. **Sync coordination.** Separate the web lifecycle and retry effects from rendering. Resolve hook dependency warnings with tests for activation, reconnect, queued writes, account mismatch and stale responses. Keep the stats route isolated. Require a two-client offline edit and reconnect rehearsal before rollout.
3. **Android list consistency.** Apply the Today projection pattern to remaining screens where profiling shows repeated work. Compare frame timing for scrolling, expanding and reordering on the same emulator and synthetic workspace. Exercise TalkBack, large text and landscape layout.
4. **Cross-client behavior.** Agree on the treatment of independently dated children and compare both clients against the same synthetic fixtures. Cover DST, recurring successors, deadlines, reminder cloning, deletion repair and backup boundaries before considering changes to persistent formats.

For each pass, keep the changes independently reversible and run the applicable checks in [the repository guide](../AGENTS.md). Record baseline and result on the same device and dataset. Selector timings alone do not measure end-to-end interaction latency.
