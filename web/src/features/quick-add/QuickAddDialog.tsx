import { useEffect, useEffectEvent, useRef } from "react";
import { X } from "lucide-react";
import type { SyncPayload } from "../../types/sync";
import type { QuickAddContext } from "../../lib/quickAddDrafts";
import { useTodayStart } from "../../shared/workspaceContext";
import { AdvancedFields } from "./AdvancedFields";
import { BulkChoices } from "./BulkChoices";
import { BulkPreview } from "./BulkPreview";
import { ParserFields } from "./ParserFields";
import { QuickAddDueDialog } from "./QuickAddDueDialog";
import { QuickAddFooter } from "./QuickAddFooter";
import { QuickAddToolbar } from "./QuickAddToolbar";
import { ReminderPanel } from "./ReminderPanel";
import { getQuickAddContextKey } from "./quickAddContext";
import { createDueOverride } from "./quickAddDraft";
import type { QuickAddHandlers } from "./quickAddSubmission";
import { useQuickAddDraft } from "./useQuickAddDraft";
import { useQuickAddKeyboard } from "./useQuickAddKeyboard";
import { useQuickAddPanels } from "./useQuickAddPanels";
import { useQuickAddSubmission } from "./useQuickAddSubmission";

export function QuickAddDialog({
  payload,
  context,
  onClose,
  ...handlers
}: QuickAddHandlers & {
  payload: SyncPayload;
  context: QuickAddContext;
  onClose: () => void;
}) {
  const todayStartMs = useTodayStart();
  const contextKey = getQuickAddContextKey(context);
  const loadedContextKeyRef = useRef(contextKey);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  function focusParser({ caretAtEnd = false } = {}) {
    window.setTimeout(() => {
      const parser = inputRef.current;
      if (!parser) return;
      parser.focus();
      if (caretAtEnd) {
        parser.setSelectionRange(parser.value.length, parser.value.length);
      }
    }, 0);
  }

  const quickAdd = useQuickAddDraft(payload, context, todayStartMs);
  const panels = useQuickAddPanels();
  const { isSaving, submit, submitBulk, resetAnchor } = useQuickAddSubmission({
    payload,
    context,
    todayStartMs,
    quickAdd,
    handlers,
    onShowBulkChoices: (showBulkChoices) => panels.update({ showBulkChoices }),
    onAddAnother: () => {
      quickAdd.clear();
      panels.closeAll();
      focusParser();
    },
    onClose,
  });
  useQuickAddKeyboard({
    isSaving,
    showBulkChoices: panels.showBulkChoices,
    onSubmit: (mode) => void submit(mode),
    onDismissBulkChoices: () => panels.update({ showBulkChoices: false }),
    onClose,
  });

  // Reset for a new context only. A background sync changes the payload while
  // the user types and must not discard their text.
  const loadContext = useEffectEvent(() => {
    if (loadedContextKeyRef.current !== contextKey) {
      loadedContextKeyRef.current = contextKey;
      quickAdd.reload();
      panels.closeAll();
      resetAnchor();
    }
    focusParser({ caretAtEnd: quickAdd.editTask !== null });
  });
  useEffect(() => {
    loadContext();
  }, [contextKey]);

  const { draft, input, isEditMode, bulkLines, overrides, updateOverrides } =
    quickAdd;
  const isOnboarding = context.origin === "onboarding";
  const createTitle = isOnboarding ? "Your first task" : "Create a task";

  return (
    <div
      data-overlay-dialog="true"
      className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-[#221E1C]/40 px-3 py-3 backdrop-blur-sm sm:items-center sm:px-4 sm:py-8"
    >
      <div className="flex max-h-[calc(100dvh-24px)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--app-shell-border)] bg-[var(--app-shell-bg-soft)] p-4 shadow-2xl sm:max-h-[min(88vh,900px)]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#9F7B63]">
              Quick add
            </p>
            <h3 className="mt-1 text-xl font-semibold text-[#1E2D2F]">
              {isEditMode ? "Edit task" : createTitle}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-[#E1D5CA] bg-[var(--app-surface)] p-1.5 text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
          >
            <X size={16} />
          </button>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit("close");
          }}
          className="mt-4 flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
            <section className="rounded-xl border border-[#E1D5CA] bg-[var(--app-surface)] p-4 shadow-sm">
              <ParserFields
                inputRef={inputRef}
                input={input}
                description={quickAdd.description}
                showExamples={isOnboarding && !quickAdd.hasInput}
                onInputChange={(nextInput) => {
                  quickAdd.updateFields({ input: nextInput });
                  panels.update({ showBulkChoices: false });
                }}
                onDescriptionChange={(description) =>
                  quickAdd.updateFields({ description })
                }
                onPickExample={(example) => {
                  quickAdd.updateFields({ input: example });
                  focusParser();
                }}
              />
              <QuickAddToolbar quickAdd={quickAdd} panels={panels} />
              {panels.showReminders ? (
                <ReminderPanel
                  editors={quickAdd.reminderEditors}
                  parsedReminders={quickAdd.parsedDraft.reminders}
                  dueAt={draft.dueAt}
                  isOverridden={overrides.reminderEditors !== undefined}
                  onChange={(reminderEditors) =>
                    updateOverrides({ reminderEditors })
                  }
                  onReset={() => updateOverrides({ reminderEditors: undefined })}
                />
              ) : null}
              {panels.showAdvanced ? (
                <AdvancedFields quickAdd={quickAdd} todayStartMs={todayStartMs} />
              ) : null}
              {!isEditMode && bulkLines.length > 1 ? (
                <BulkPreview
                  payload={payload}
                  context={context}
                  lines={bulkLines}
                />
              ) : null}
            </section>

            {panels.showBulkChoices ? (
              <BulkChoices
                taskCount={bulkLines.length}
                isSaving={isSaving}
                onCancel={() => panels.update({ showBulkChoices: false })}
                onCreate={(mode) => void submitBulk(mode)}
              />
            ) : null}
          </div>

          <QuickAddFooter
            payload={payload}
            quickAdd={quickAdd}
            panels={panels}
            isSaving={isSaving}
            onAddAnother={() => void submit("continue")}
            onClose={onClose}
          />
        </form>
      </div>

      {panels.showDueDialog ? (
        <QuickAddDueDialog
          draft={draft}
          todayStartMs={todayStartMs}
          onSelect={(dueAt) => {
            updateOverrides({ due: createDueOverride(dueAt) });
            panels.update({ showDueDialog: false });
          }}
          onClose={() => panels.update({ showDueDialog: false })}
        />
      ) : null}
    </div>
  );
}
