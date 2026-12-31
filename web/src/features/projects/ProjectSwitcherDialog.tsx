import { useRef, useState, useMemo, useEffect } from "react";
import type { Project } from "../../types/sync";
import { getNavigationCounts } from "../../lib/workspace";
import { ChoiceDialog } from "../../shared/ui/ChoiceDialog";
import { Field } from "../../shared/ui/Field";

export function ProjectSwitcherDialog({
  projects,
  counts,
  onClose,
  onOpenProject,
  onCreateProject,
}: {
  projects: Project[];
  counts: ReturnType<typeof getNavigationCounts>;
  onClose: () => void;
  onOpenProject: (projectId: string) => void;
  onCreateProject: (name: string) => Promise<string | null>;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const filteredProjects = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return projects;
    return projects.filter((project) =>
      project.name.toLowerCase().includes(normalizedQuery),
    );
  }, [projects, query]);
  const canCreate =
    query.trim().length > 0 &&
    !projects.some(
      (project) =>
        project.name.localeCompare(query.trim(), undefined, {
          sensitivity: "base",
        }) === 0,
    );
  const boundedActiveIndex = filteredProjects.length
    ? Math.min(activeIndex, filteredProjects.length - 1)
    : 0;
  const highlightedProject = filteredProjects[boundedActiveIndex] ?? null;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const lowerKey = event.key.toLowerCase();
      if (
        (event.metaKey || event.ctrlKey || event.altKey) &&
        event.key !== "Enter"
      )
        return;

      if (event.key === "ArrowDown" || lowerKey === "j") {
        if (!filteredProjects.length) return;
        event.preventDefault();
        setActiveIndex((current) =>
          Math.min(current + 1, filteredProjects.length - 1),
        );
        return;
      }

      if (event.key === "ArrowUp" || lowerKey === "k") {
        if (!filteredProjects.length) return;
        event.preventDefault();
        setActiveIndex((current) => Math.max(current - 1, 0));
        return;
      }

      if (event.key !== "Enter" || isSubmitting) return;
      event.preventDefault();

      const exactMatch = projects.find(
        (project) =>
          project.name.localeCompare(query.trim(), undefined, {
            sensitivity: "base",
          }) === 0,
      );
      if (exactMatch) {
        onOpenProject(exactMatch.id);
        onClose();
        return;
      }

      if (highlightedProject) {
        onOpenProject(highlightedProject.id);
        onClose();
        return;
      }

      if (!canCreate) return;
      setIsSubmitting(true);
      void onCreateProject(query.trim())
        .then((projectId) => {
          if (projectId) {
            onOpenProject(projectId);
          }
          onClose();
        })
        .finally(() => setIsSubmitting(false));
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    canCreate,
    filteredProjects,
    highlightedProject,
    isSubmitting,
    onClose,
    onCreateProject,
    onOpenProject,
    projects,
    query,
  ]);

  return (
    <ChoiceDialog
      title="Open project"
      description="Type to filter projects, use arrow keys or J/K to move, then press Enter to open. If nothing matches, pressing Enter creates a new project."
      onClose={onClose}
    >
      <div className="space-y-4">
        <Field label="Project name">
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            placeholder="Search or create a project"
            className="w-full rounded-[18px] border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-3 text-sm outline-none transition focus:border-[#EE6A3C]"
          />
        </Field>
        <div className="max-h-[320px] space-y-2 overflow-y-auto pr-1">
          {filteredProjects.map((project, index) => (
            <button
              key={project.id}
              type="button"
              onClick={() => {
                onOpenProject(project.id);
                onClose();
              }}
              className={`flex w-full items-center justify-between rounded-[18px] border px-4 py-3 text-left text-sm transition ${
                index === boundedActiveIndex
                  ? "border-[#EE6A3C] bg-[#FFF3EE] text-[#1E2D2F]"
                  : "border-[#E7DDD4] bg-[var(--app-surface-soft)] text-[#1E2D2F] hover:bg-[var(--app-surface)]"
              }`}
            >
              <span className="font-semibold">{project.name}</span>
              <span className="text-xs text-[#6D5C50]">
                {counts.projects.get(project.id) ?? 0} active
              </span>
            </button>
          ))}
          {!filteredProjects.length ? (
            <div className="rounded-[18px] border border-dashed border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-5 text-sm text-[#6D5C50]">
              {canCreate
                ? `Press Enter to create "${query.trim()}".`
                : "No matching projects."}
            </div>
          ) : null}
        </div>
      </div>
    </ChoiceDialog>
  );
}
