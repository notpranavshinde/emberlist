import type { ReactNode } from "react";
import { RecurrenceField } from "../tasks";
import {
  type QuickAddOverrides,
  type ResolvedQuickAddDraft,
  hasOverrides,
  toggleDeadline,
} from "./quickAddDraft";
import type { QuickAddDraftState } from "./useQuickAddDraft";

export function AdvancedFields({
  quickAdd,
  todayStartMs,
}: {
  quickAdd: QuickAddDraftState;
  todayStartMs: number;
}) {
  const { draft, overrides, updateOverrides } = quickAdd;

  return (
    <section className="mt-4 rounded-[18px] border border-[#E1D5CA] bg-[var(--app-surface-soft)] p-3 sm:rounded-[22px] sm:p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-[#1E2D2F]">More options</p>
        </div>
        {hasOverrides(overrides) ? (
          <button
            type="button"
            onClick={quickAdd.clearOverrides}
            className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
          >
            Use parser values
          </button>
        ) : null}
      </div>

      <div className="mt-4 space-y-3 sm:space-y-4">
        <FieldCard>
          <DeadlineFields
            deadline={quickAdd.deadline}
            todayStartMs={todayStartMs}
            onChange={updateOverrides}
          />
        </FieldCard>
        <FieldCard>
          <RecurrenceField
            label="Repeat schedule"
            value={draft.recurringRule}
            onChange={(recurringRule) => updateOverrides({ recurringRule })}
            description="Set a repeat rule without relying only on the parser."
            onReset={
              overrides.recurringRule !== undefined
                ? () => updateOverrides({ recurringRule: undefined })
                : undefined
            }
          />
        </FieldCard>
        <FieldCard>
          <SubtaskFields
            text={quickAdd.subtaskText}
            count={quickAdd.subtaskLines.length}
            onChange={(subtaskText) => quickAdd.updateFields({ subtaskText })}
          />
        </FieldCard>
      </div>
    </section>
  );
}

function FieldCard({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-[14px] bg-[var(--app-surface)] p-3 sm:rounded-[18px] sm:border sm:border-[#E1D5CA] sm:p-4">
      {children}
    </div>
  );
}

function DeadlineFields({
  deadline,
  todayStartMs,
  onChange,
}: {
  deadline: ResolvedQuickAddDraft["deadline"];
  todayStartMs: number;
  onChange: (overrides: QuickAddOverrides) => void;
}) {
  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-[#1E2D2F]">Deadline</p>
          <p className="mt-1 text-sm text-[#6D5C50]">
            Track a separate deadline for the task.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange(toggleDeadline(deadline, todayStartMs))}
          className={`w-full rounded-full px-3 py-2 text-xs font-semibold transition sm:w-auto sm:py-1.5 ${
            deadline.enabled
              ? "bg-[#EE6A3C] text-white hover:bg-[#d75e33]"
              : "border border-[#E1D5CA] bg-[var(--app-surface)] text-[#1E2D2F] hover:bg-[var(--app-surface-soft)]"
          }`}
        >
          {deadline.enabled ? "Enabled" : "Add deadline"}
        </button>
      </div>
      {deadline.enabled ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
          <label className="inline-flex items-center gap-2 text-sm text-[#6D5C50]">
            <input
              type="checkbox"
              checked={deadline.allDay}
              onChange={(event) =>
                onChange({ deadlineAllDay: event.target.checked })
              }
              className="h-4 w-4 rounded border-[#D7C5B7] text-[#EE6A3C] focus:ring-[#EE6A3C]"
            />
            All day
          </label>
          <input
            type={deadline.allDay ? "date" : "datetime-local"}
            value={deadline.input}
            onChange={(event) =>
              onChange({ deadlineInput: event.target.value })
            }
            className="w-full rounded-[16px] border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-3 text-sm outline-none transition focus:border-[#EE6A3C]"
          />
        </div>
      ) : null}
    </>
  );
}

function SubtaskFields({
  text,
  count,
  onChange,
}: {
  text: string;
  count: number;
  onChange: (text: string) => void;
}) {
  return (
    <>
      <div>
        <p className="text-sm font-semibold text-[#1E2D2F]">Subtasks</p>
        <p className="mt-1 text-sm text-[#6D5C50]">
          Add one subtask per line. Quick Add parsing works here too.
        </p>
      </div>
      <textarea
        value={text}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        placeholder={"Draft outline\nCollect links\nSend final version"}
        className="mt-3 w-full rounded-[14px] border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-3 py-3 text-sm leading-6 outline-none transition focus:border-[#EE6A3C] sm:rounded-[16px] sm:px-4"
      />
      {count > 0 ? (
        <p className="mt-2 text-xs font-semibold text-[#8A8076]">
          {count} subtask
          {count === 1 ? "" : "s"} will be created with this task.
        </p>
      ) : null}
    </>
  );
}
