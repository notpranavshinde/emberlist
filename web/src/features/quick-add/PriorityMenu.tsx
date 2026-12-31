import { useRef } from "react";
import { Check, ChevronDown, Flag } from "lucide-react";
import type { Priority } from "../../types/sync";
import { useOutsideMouseDown } from "./useOutsideMouseDown";

const PRIORITIES: Priority[] = ["P1", "P2", "P3", "P4"];

export function PriorityMenu({
  priority,
  override,
  isOpen,
  onToggle,
  onClose,
  onSelect,
}: {
  priority: Priority;
  override: Priority | undefined;
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSelect: (priority: Priority | undefined) => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  useOutsideMouseDown(menuRef, onClose);

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={onToggle}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E1D5CA] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs font-medium text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
      >
        <Flag size={14} className="text-[#6D5C50]" />
        <span>
          {priority === "P4" && override === undefined ? "Priority" : priority}
        </span>
        <ChevronDown size={14} className="text-[#8A8076]" />
      </button>
      {isOpen ? (
        <div className="absolute left-0 top-[calc(100%+8px)] z-20 w-36 rounded-xl border border-[#E1D5CA] bg-[var(--app-surface)] p-1.5 shadow-xl">
          {PRIORITIES.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onSelect(option)}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition ${
                priority === option
                  ? "bg-[#FFF1EB] text-[#B64B28]"
                  : "text-[#1E2D2F] hover:bg-[var(--app-surface-soft)]"
              }`}
            >
              <span>{option}</span>
              {priority === option ? <Check size={14} /> : null}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onSelect(undefined)}
            className="mt-1 flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
          >
            <span>Use parser</span>
            {override === undefined ? <Check size={14} /> : null}
          </button>
        </div>
      ) : null}
    </div>
  );
}
