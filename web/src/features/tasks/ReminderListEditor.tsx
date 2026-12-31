import { type ReminderEditorDraft, createReminderEditor } from "../../lib/taskEditing";
import { Field } from "../../shared/ui/Field";

export function ReminderListEditor({
  reminders,
  dueAt,
  onChange,
  autoLabel,
  onReset,
}: {
  reminders: ReminderEditorDraft[];
  dueAt: number | null;
  onChange: (nextEditors: ReminderEditorDraft[]) => void;
  autoLabel?: string;
  onReset?: () => void;
}) {
  const hasOffsetWithoutDue =
    dueAt === null && reminders.some((reminder) => reminder.mode === "OFFSET");

  return (
    <div className="space-y-3">
      {autoLabel || onReset ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-[#8A8076]">
            {autoLabel ?? "Using parser reminders."}
          </p>
          {onReset ? (
            <button
              type="button"
              onClick={onReset}
              className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
            >
              Use parser
            </button>
          ) : null}
        </div>
      ) : null}

      {reminders.length ? (
        <div className="space-y-3">
          {reminders.map((reminder) => (
            <div
              key={reminder.id}
              className="rounded-[20px] border border-[#E1D5CA] bg-[var(--app-surface)] px-4 py-4"
            >
              <div className="grid gap-3 md:grid-cols-[minmax(0,0.55fr)_minmax(0,0.45fr)_auto] md:items-end">
                <Field label="Reminder type">
                  <div className="flex flex-wrap gap-2">
                    {[
                      {
                        mode: "ABSOLUTE" as const,
                        label: "At a specific time",
                      },
                      { mode: "OFFSET" as const, label: "Before the due date" },
                    ].map((option) => (
                      <button
                        key={option.mode}
                        type="button"
                        onClick={() => {
                          const nextMode = option.mode;
                          onChange(
                            reminders.map((item) =>
                              item.id === reminder.id
                                ? {
                                    ...item,
                                    mode: nextMode,
                                    absoluteValue:
                                      nextMode === "ABSOLUTE" &&
                                      !item.absoluteValue
                                        ? createReminderEditor(null)
                                            .absoluteValue
                                        : item.absoluteValue,
                                    offsetMinutes:
                                      nextMode === "OFFSET"
                                        ? item.offsetMinutes || 30
                                        : item.offsetMinutes,
                                  }
                                : item,
                            ),
                          );
                        }}
                        className={`rounded-full border px-3 py-2 text-sm font-medium transition ${
                          reminder.mode === option.mode
                            ? "border-[#F3B7A4] bg-[#FFF5F1] text-[#B64B28]"
                            : "border-[#E1D5CA] bg-[var(--app-surface-soft)] text-[#1E2D2F] hover:bg-[var(--app-surface)]"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </Field>

                {reminder.mode === "ABSOLUTE" ? (
                  <Field label="When">
                    <input
                      type="datetime-local"
                      value={reminder.absoluteValue}
                      onChange={(event) => {
                        onChange(
                          reminders.map((item) =>
                            item.id === reminder.id
                              ? { ...item, absoluteValue: event.target.value }
                              : item,
                          ),
                        );
                      }}
                      className="w-full rounded-[18px] border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-3 text-sm outline-none transition focus:border-[#EE6A3C]"
                    />
                  </Field>
                ) : (
                  <Field label="Minutes before due">
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={reminder.offsetMinutes}
                      onChange={(event) => {
                        onChange(
                          reminders.map((item) =>
                            item.id === reminder.id
                              ? {
                                  ...item,
                                  offsetMinutes:
                                    Number.parseInt(
                                      event.target.value || "0",
                                      10,
                                    ) || 0,
                                }
                              : item,
                          ),
                        );
                      }}
                      className="w-full rounded-[18px] border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-3 text-sm outline-none transition focus:border-[#EE6A3C]"
                    />
                  </Field>
                )}

                <button
                  type="button"
                  onClick={() =>
                    onChange(
                      reminders.filter((item) => item.id !== reminder.id),
                    )
                  }
                  className="rounded-full border border-[#F3B7A4] bg-[#FFF5F1] px-4 py-3 text-sm font-semibold text-[#B64B28] transition hover:bg-[#FDE9E1]"
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-[18px] border border-dashed border-[#D9CABC] bg-[var(--app-surface-soft)] px-4 py-4 text-sm text-[#6D5C50]">
          No reminders yet.
        </div>
      )}

      {hasOffsetWithoutDue ? (
        <p className="rounded-[18px] border border-[#F1C7B5] bg-[#FFF1EB] px-4 py-3 text-sm text-[#A24628]">
          Relative reminders need a due date before they can be saved.
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => onChange([...reminders, createReminderEditor(dueAt)])}
        className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-2.5 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]"
      >
        Add reminder
      </button>
    </div>
  );
}
