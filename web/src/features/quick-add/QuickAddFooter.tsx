import type { SyncPayload } from "../../types/sync";
import { ProjectMenu } from "./ProjectMenu";
import type { QuickAddDraftState } from "./useQuickAddDraft";
import type { QuickAddPanelState } from "./useQuickAddPanels";

export function QuickAddFooter({
  payload,
  quickAdd,
  panels,
  isSaving,
  onAddAnother,
  onClose,
}: {
  payload: SyncPayload;
  quickAdd: QuickAddDraftState;
  panels: QuickAddPanelState;
  isSaving: boolean;
  onAddAnother: () => void;
  onClose: () => void;
}) {
  const { bulkLines, isEditMode } = quickAdd;
  const isDisabled = isSaving || !quickAdd.hasInput;

  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-[#E7DDD4] pt-4 sm:flex-row sm:items-center sm:justify-between">
      <ProjectMenu
        payload={payload}
        draft={quickAdd.draft}
        query={panels.projectQuery}
        isOpen={panels.openMenu === "project"}
        onToggle={() => panels.toggleMenu("project")}
        onClose={() => panels.closeMenu("project")}
        onQueryChange={(projectQuery) => panels.update({ projectQuery })}
        onSelect={(projectId, sectionId) => {
          quickAdd.updateOverrides({ projectId, sectionId });
          panels.closeMenu("project");
        }}
      />

      <div className="flex flex-wrap justify-end gap-2.5">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-[#E1D5CA] bg-[var(--app-surface)] px-3 py-2 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isDisabled}
          className="rounded-lg bg-[#EE6A3C] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#d75e33] disabled:cursor-not-allowed disabled:opacity-70"
        >
          {getSubmitLabel(isEditMode, isSaving, bulkLines.length)}
        </button>
        {!isEditMode ? (
          <button
            type="button"
            disabled={isDisabled || bulkLines.length > 1}
            onClick={onAddAnother}
            className="rounded-lg border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-2 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)] disabled:cursor-not-allowed disabled:opacity-70"
          >
            {isSaving ? "Creating..." : "Create & add another"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function getSubmitLabel(
  isEditMode: boolean,
  isSaving: boolean,
  taskCount: number,
): string {
  if (isEditMode) return isSaving ? "Saving..." : "Save changes";
  if (isSaving) return "Creating...";
  return taskCount > 1 ? `Review ${taskCount} tasks` : "Create task";
}
