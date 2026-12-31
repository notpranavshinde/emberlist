import { Bell, CalendarDays, MoreHorizontal, X, type LucideIcon } from "lucide-react";
import { formatTaskDate } from "../../lib/taskDates";
import { PriorityMenu } from "./PriorityMenu";
import { hasOverrides } from "./quickAddDraft";
import { renderReminderLabel } from "./quickAddLabels";
import type { QuickAddDraftState } from "./useQuickAddDraft";
import type { QuickAddPanelState } from "./useQuickAddPanels";

export function QuickAddToolbar({
  quickAdd,
  panels,
}: {
  quickAdd: QuickAddDraftState;
  panels: QuickAddPanelState;
}) {
  const { draft, overrides, updateOverrides } = quickAdd;
  const { dueAt, allDay, priority, reminders } = draft;
  const emptyDueLabel = quickAdd.isEditMode ? "No date" : "Today";

  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => panels.update({ showDueDialog: true, openMenu: null })}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E1D5CA] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs font-medium text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
      >
        <CalendarDays size={14} className="text-[#4E9A57]" />
        <span>
          {dueAt !== null ? formatTaskDate(dueAt, allDay) : emptyDueLabel}
        </span>
        {dueAt !== null ? (
          <span
            role="button"
            tabIndex={-1}
            onClick={(event) => {
              event.stopPropagation();
              updateOverrides({ due: { at: null, allDay: false } });
            }}
            className="rounded-full p-0.5 text-[#8A8076] transition hover:bg-[#F1ECE7] hover:text-[#1E2D2F]"
          >
            <X size={12} />
          </span>
        ) : null}
      </button>

      <PriorityMenu
        priority={priority}
        override={overrides.priority}
        isOpen={panels.openMenu === "priority"}
        onToggle={() => panels.toggleMenu("priority")}
        onClose={() => panels.closeMenu("priority")}
        onSelect={(nextPriority) => {
          updateOverrides({ priority: nextPriority });
          panels.closeMenu("priority");
        }}
      />

      <ToggleChip
        icon={Bell}
        label={reminders.length ? renderReminderLabel(reminders) : "Reminders"}
        isActive={panels.showReminders || reminders.length > 0}
        onClick={() => panels.update({ showReminders: !panels.showReminders })}
      />
      <ToggleChip
        icon={MoreHorizontal}
        label="More"
        isActive={panels.showAdvanced || hasOverrides(overrides)}
        onClick={() =>
          panels.update({ showAdvanced: !panels.showAdvanced, openMenu: null })
        }
      />
    </div>
  );
}

function ToggleChip({
  icon: Icon,
  label,
  isActive,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
        isActive
          ? "border-[#F3B7A4] bg-[#FFF5F1] text-[#B64B28] hover:bg-[#FDE9E1]"
          : "border-[#E1D5CA] bg-[var(--app-surface)] text-[#1E2D2F] hover:bg-[var(--app-surface-soft)]"
      }`}
    >
      <Icon
        size={14}
        className={isActive ? "text-[#B64B28]" : "text-[#6D5C50]"}
      />
      <span>{label}</span>
    </button>
  );
}
