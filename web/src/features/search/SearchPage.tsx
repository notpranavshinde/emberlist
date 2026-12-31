import { useLocation, useNavigate } from "react-router";
import {
  useRef,
  useState,
  useDeferredValue,
  useMemo,
  useEffect,
} from "react";
import { Search } from "lucide-react";
import {
  useTodayStart,
  useWorkspacePayload,
} from "../../shared/workspaceContext";
import type { Task } from "../../types/sync";
import {
  type SearchFilter,
  createTaskSearch,
  getActiveProjects,
} from "../../lib/workspace";
import {
  useTaskActions,
  useTaskRowActions,
  useTaskSelection,
  TaskSelectionToolbar,
  TaskGroup,
  TaskSelectionDialog,
} from "../tasks";
import { OverflowMenu } from "../../shared/ui/OverflowMenu";
import { TaskGroupGrid } from "../../shared/ui/TaskGroupGrid";
import { trackProductEvent } from "../../lib/analytics";
import { SEARCH_FILTERS } from "./searchFilters";
import { ChoiceDialog } from "../../shared/ui/ChoiceDialog";

export function SearchPage({
  showSelectionButtons,
  forcedFilter,
}: {
  showSelectionButtons: boolean;
  forcedFilter?: SearchFilter;
}) {
  const payload = useWorkspacePayload();
  const { openQuickAdd, archiveTask, deleteTasks } = useTaskActions();
  const location = useLocation();
  const navigate = useNavigate();
  const todayStartMs = useTodayStart();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [userFilters, setUserFilters] = useState<Set<SearchFilter>>(new Set());
  const [isMobileFilterDialogOpen, setIsMobileFilterDialogOpen] =
    useState(false);
  const deferredQuery = useDeferredValue(query);
  const filters = useMemo(() => {
    if (forcedFilter) {
      const next = new Set<SearchFilter>([forcedFilter]);
      userFilters.forEach((filter) => {
        if (filter !== "ALL" && filter !== forcedFilter) {
          next.add(filter);
        }
      });
      return next;
    }

    if (userFilters.size === 0) {
      return new Set<SearchFilter>(["ALL"]);
    }

    const next = new Set<SearchFilter>();
    userFilters.forEach((filter) => {
      if (filter !== "ALL") {
        next.add(filter);
      }
    });
    return next.size ? next : new Set<SearchFilter>(["ALL"]);
  }, [forcedFilter, userFilters]);
  const activeFilterCount = filters.has("ALL") ? 0 : filters.size;
  const showingArchived = filters.has("ARCHIVED");
  const search = useMemo(() => createTaskSearch(payload), [payload]);
  const { open: results, completed: completedResults, archived: archivedResults } = useMemo(
    () => search(deferredQuery, filters, todayStartMs),
    [deferredQuery, filters, search, todayStartMs],
  );
  const projects = useMemo(() => getActiveProjects(payload), [payload]);
  const selection = useTaskSelection(results, !showingArchived);
  const renderOpenTaskActions = useTaskRowActions();

  function toggleFilter(filter: SearchFilter) {
    if (forcedFilter && filter === forcedFilter) return;

    setUserFilters((current) => {
      const next = new Set(current);
      if (filter === "ALL") {
        return new Set();
      }

      if (next.has(filter)) {
        next.delete(filter);
      } else {
        next.add(filter);
      }

      return next;
    });
  }

  useEffect(() => {
    const focusToken = (location as { state?: { focusSearchToken?: number } })
      .state?.focusSearchToken;
    if (!focusToken) return;
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [location]);

  function renderTaskRowActions(task: Task) {
    if (task.status === "ARCHIVED") {
      return (
        <OverflowMenu
          label={`More actions for ${task.title}`}
          items={[
            {
              label: "Edit",
              onSelect: () => openQuickAdd({ editTaskId: task.id }),
            },
            {
              label: "Activity",
              onSelect: () => navigate(`/task/${task.id}/activity`),
            },
            {
              label: "Unarchive",
              onSelect: () => void archiveTask(task.id),
            },
            {
              label: "Delete",
              tone: "destructive",
              onSelect: () => void deleteTasks([task.id]),
            },
          ]}
        />
      );
    }
    return renderOpenTaskActions(task);
  }

  return (
    <div
      className="space-y-6"
      data-task-selection-mode={selection.selectionMode ? "true" : undefined}
    >
      {!showingArchived ? (
        <TaskSelectionToolbar
          selection={selection}
          showSelectionButtons={showSelectionButtons}
        />
      ) : null}

      <TaskGroupGrid>
      <section className="rounded-[28px] border border-[#E1D5CA] bg-[var(--app-surface)] p-5 shadow-sm">
        <div className="flex items-center gap-3 rounded-[22px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-3">
          <Search size={18} className="text-[#9F7B63]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && query.trim()) {
                const count = results.length + completedResults.length + archivedResults.length;
                trackProductEvent("search_used", {
                  resultCountBucket: count === 0 ? "0" : count === 1 ? "1" : count <= 5 ? "2_to_5" : "6_plus",
                });
              }
            }}
            placeholder="Search tasks, projects, and notes"
            className="w-full bg-transparent text-sm outline-none placeholder:text-[#9F7B63]"
          />
        </div>
        <div className="mt-4 md:hidden">
          <button
            type="button"
            onClick={() => setIsMobileFilterDialogOpen(true)}
            className="inline-flex items-center rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-2 text-sm font-semibold text-[#6D5C50] transition hover:bg-[var(--app-surface)]"
          >
            Filters
            {activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </button>
        </div>
        <div className="mt-4 hidden flex-wrap gap-2 md:flex">
          {SEARCH_FILTERS.map((filter) => {
            const active =
              filter.value === "ALL"
                ? !forcedFilter && userFilters.size === 0
                : filters.has(filter.value);
            return (
              <button
                key={filter.value}
                onClick={() => toggleFilter(filter.value)}
                disabled={forcedFilter === filter.value}
                className={`rounded-full px-3 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-[#EE6A3C] text-white"
                    : "border border-[#E1D5CA] bg-[var(--app-surface-soft)] text-[#6D5C50] hover:bg-[var(--app-surface)]"
                } ${forcedFilter === filter.value ? "cursor-default opacity-90" : ""}`}
              >
                {filter.label}
              </button>
            );
          })}
        </div>
      </section>
      </TaskGroupGrid>


      <TaskGroupGrid>
      {!showingArchived ? (
        <TaskGroup
          title="Results"
          tasks={results}
          emptyMessage="No open tasks match this search yet."
          {...selection.rowProps}
          rowActions={renderTaskRowActions}
        />
      ) : null}

      {archivedResults.length || forcedFilter === "ARCHIVED" ? (
        <TaskGroup
          title="Archived"
          tasks={archivedResults}
          emptyMessage="No archived tasks match this search."
          reorderable={false}
          rowActions={renderTaskRowActions}
        />
      ) : null}

      {completedResults.length ? (
        <TaskGroup
          title="Completed"
          tasks={completedResults}
          emptyMessage="No completed tasks match this search."
          reorderable={false}
          rowActions={renderTaskRowActions}
          collapsible
          defaultCollapsed
        />
      ) : null}
      </TaskGroupGrid>

      <TaskSelectionDialog
        selection={selection}
        destinations={projects}
      />

      {isMobileFilterDialogOpen ? (
        <ChoiceDialog
          title="Search filters"
          description="Pick the filters you want to apply."
          onClose={() => setIsMobileFilterDialogOpen(false)}
        >
          <div className="space-y-2">
            {SEARCH_FILTERS.map((filter) => {
              const active =
                filter.value === "ALL"
                  ? !forcedFilter && userFilters.size === 0
                  : filters.has(filter.value);
              const disabled = forcedFilter === filter.value;
              return (
                <label
                  key={filter.value}
                  className={`flex items-center justify-between rounded-[18px] border px-4 py-3 text-sm transition ${
                    active
                      ? "border-[#F3B7A4] bg-[#FFF5F1] text-[#B64B28]"
                      : "border-[#E1D5CA] bg-[var(--app-surface-soft)] text-[#1E2D2F]"
                  } ${disabled ? "opacity-80" : ""}`}
                >
                  <span className="font-medium">{filter.label}</span>
                  <input
                    type="checkbox"
                    checked={active}
                    disabled={disabled}
                    onChange={() => toggleFilter(filter.value)}
                    className="h-4 w-4 accent-[#EE6A3C]"
                  />
                </label>
              );
            })}
          </div>
        </ChoiceDialog>
      ) : null}
    </div>
  );
}
