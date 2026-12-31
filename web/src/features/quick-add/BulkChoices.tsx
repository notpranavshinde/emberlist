import type { QuickAddBulkMode } from "./quickAddSubmission";

export function BulkChoices({
  taskCount,
  isSaving,
  onCancel,
  onCreate,
}: {
  taskCount: number;
  isSaving: boolean;
  onCancel: () => void;
  onCreate: (mode: QuickAddBulkMode) => void;
}) {
  const isDisabled = isSaving || taskCount === 0;

  return (
    <section className="rounded-[22px] border border-[#F1C7B5] bg-[#FFF1EB] px-4 py-4">
      <p className="text-sm font-semibold text-[#A24628]">
        Add {taskCount} tasks?
      </p>
      <p className="mt-1 text-sm text-[#8A5A44]">
        Review the pasted list, then either combine it into one task or create
        one task per line.
      </p>
      <div className="mt-3 flex flex-wrap justify-end gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-[#E1D5CA] bg-[var(--app-surface)] px-3 py-2 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={isDisabled}
          onClick={() => onCreate("single")}
          className="rounded-lg border border-[#E1D5CA] bg-[var(--app-surface)] px-3 py-2 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)] disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isSaving ? "Adding..." : "Combine into 1 task"}
        </button>
        <button
          type="button"
          disabled={isDisabled}
          onClick={() => onCreate("many")}
          className="rounded-lg bg-[#EE6A3C] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#d75e33] disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isSaving ? "Adding..." : `Add all ${taskCount}`}
        </button>
      </div>
    </section>
  );
}
