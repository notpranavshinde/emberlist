import type { SyncPayload } from "../../types/sync";
import type { QuickAddContext } from "../../lib/quickAddDrafts";
import { describeQuickAddContext } from "./quickAddLabels";

export function BulkPreview({
  payload,
  context,
  lines,
}: {
  payload: SyncPayload;
  context: QuickAddContext;
  lines: string[];
}) {
  return (
    <section className="mt-4 rounded-[20px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[#1E2D2F]">
            {`Bulk add preview · ${lines.length} tasks`}
          </p>
          <p className="mt-1 text-sm text-[#6D5C50]">
            Each line will be parsed as its own task. You can also combine the
            pasted list into one task.
          </p>
        </div>
        {context.defaultDueToday || context.defaultProjectId ? (
          <span className="rounded-full bg-[var(--app-surface)] px-3 py-1 text-xs font-semibold text-[#9F7B63]">
            {describeQuickAddContext(payload, context)}
          </span>
        ) : null}
      </div>

      <div className="mt-4 rounded-[18px] border border-[#E7DDD4] bg-[var(--app-surface)] px-4 py-3 text-sm text-[#6D5C50]">
        <p className="font-medium text-[#1E2D2F]">First task preview</p>
        <p className="mt-2">{lines[0]}</p>
      </div>
    </section>
  );
}
