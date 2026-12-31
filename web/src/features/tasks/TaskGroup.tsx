import { type ReactNode, type DragEvent, useState } from "react";
import { TaskListBlock, type TaskListBlockProps } from "./TaskListBlock";

export function TaskGroup({
  title,
  overdue = false,
  subtitle,
  collapsible = false,
  defaultCollapsed = false,
  collapsed,
  onCollapsedChange,
  headerActions,
  dropTargetState,
  ...listProps
}: TaskListBlockProps & {
  title: string;
  overdue?: boolean;
  subtitle?: string;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  headerActions?: ReactNode;
  dropTargetState?: {
    active: boolean;
    hint: string;
    onDragOver: (event: DragEvent<HTMLElement>) => void;
    onDragLeave: (event: DragEvent<HTMLElement>) => void;
    onDrop: (event: DragEvent<HTMLElement>) => void;
  };
}) {
  const { tasks } = listProps;
  const [localCollapsed, setLocalCollapsed] = useState(defaultCollapsed);
  const isCollapsed = collapsible && (collapsed ?? localCollapsed);
  const setCollapsed = onCollapsedChange ?? setLocalCollapsed;

  return (
    <section className="rounded-[18px] bg-transparent">
      <div
        className={`mb-2 rounded-[18px] px-3 py-2 transition ${dropTargetState?.active ? "bg-[#FFF1EB] ring-1 ring-inset ring-[#EE6A3C]" : ""}`}
        onDragOver={dropTargetState?.onDragOver}
        onDragLeave={dropTargetState?.onDragLeave}
        onDrop={dropTargetState?.onDrop}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <h3 className={`text-base font-semibold ${overdue ? "text-[#b13829]" : "text-[#312b27]"}`}>
                {title}
              </h3>
              <span className="text-xs font-medium text-[#706762]">
                {tasks.length} task{tasks.length === 1 ? "" : "s"}
              </span>
            </div>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-[#8a8076]">{subtitle}</p>
            ) : null}
            {dropTargetState?.active ? (
              <p className="mt-1 text-xs font-semibold uppercase tracking-[0.2em] text-[#B64B28]">
                {dropTargetState.hint}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {headerActions}
            {collapsible && tasks.length > 0 ? (
              <button
                type="button"
                aria-expanded={!isCollapsed}
                onClick={() => setCollapsed(!isCollapsed)}
                className="rounded-full border border-[#e7ddd4] bg-[var(--app-surface)] px-3 py-1 text-xs font-semibold text-[#6d5c50] transition hover:bg-[#fbf7f3]"
              >
                {title.toLowerCase() === "completed today"
                  ? isCollapsed
                    ? "Show completed"
                    : "Hide completed"
                  : isCollapsed
                    ? `Show ${title.toLowerCase()}`
                    : `Hide ${title.toLowerCase()}`}
              </button>
            ) : null}
          </div>
        </div>
      </div>
      {!isCollapsed ? (
        <TaskListBlock {...listProps} />
      ) : null}
    </section>
  );
}
