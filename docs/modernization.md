# Emberlist modernization plan

## Approach

See [the cloud API](cloud.md) for the storage model and cutover.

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

1. **Web application boundaries (done).** App.tsx went from 9,578 lines to a startup gate. Quick Add, each page and the shared state are now modules under `web/src/features`. See [the source layout](../web/README.md#browser-source-layout). The workspace bundle went from 243.6 to 233.0 kB (64.4 to 64.2 kB gzipped). Median time to the first Today row on reload went from about 710 to 615 ms, with 1,000 synthetic tasks in headless Chrome on one machine.
2. **Android list consistency.** Apply the Today projection pattern to remaining screens where profiling shows repeated work. Compare frame timing for scrolling, expanding and reordering on the same emulator and synthetic workspace. Exercise TalkBack, large text and landscape layout.
3. **Cross-client behavior.** Agree on the treatment of independently dated children and compare both clients against the same synthetic fixtures. Cover DST, recurring successors, deadlines, reminder cloning, deletion repair and backup boundaries before considering changes to persistent formats.

For each pass, keep the changes independently reversible and run the applicable checks in [the repository guide](../AGENTS.md). Record baseline and result on the same device and dataset. Selector timings alone do not measure end-to-end interaction latency.
