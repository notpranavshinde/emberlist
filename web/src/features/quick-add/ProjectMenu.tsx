import { useDeferredValue, useEffect, useMemo, useRef } from "react";
import { Check, ChevronDown, Folder } from "lucide-react";
import type { SyncPayload } from "../../types/sync";
import {
  type TaskDraft,
  getActiveProjects,
  getProjectSections,
} from "../../lib/workspace";
import { describeQuickAddLocation } from "./quickAddLabels";
import { useOutsideMouseDown } from "./useOutsideMouseDown";

type ProjectOptionsProps = {
  payload: SyncPayload;
  draft: TaskDraft;
  query: string;
  onQueryChange: (query: string) => void;
  onSelect: (projectId: string | null, sectionId: string | null) => void;
};

export function ProjectMenu({
  isOpen,
  onToggle,
  onClose,
  ...options
}: ProjectOptionsProps & {
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  useOutsideMouseDown(menuRef, onClose);

  return (
    <div ref={menuRef} className="relative self-start">
      <button
        type="button"
        onClick={onToggle}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E1D5CA] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs font-medium text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
      >
        <Folder size={14} className="text-[#6D5C50]" />
        <span>{describeQuickAddLocation(options.payload, options.draft)}</span>
        <ChevronDown size={14} className="text-[#8A8076]" />
      </button>
      {isOpen ? <ProjectOptions {...options} /> : null}
    </div>
  );
}

function ProjectOptions({
  payload,
  draft,
  query,
  onQueryChange,
  onSelect,
}: ProjectOptionsProps) {
  const queryRef = useRef<HTMLInputElement | null>(null);
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());
  const projects = useMemo(
    () =>
      getActiveProjects(payload, true).filter((project) =>
        project.name.toLowerCase().includes(deferredQuery),
      ),
    [deferredQuery, payload],
  );

  useEffect(() => {
    window.setTimeout(() => queryRef.current?.focus(), 0);
  }, []);

  return (
    <div className="absolute left-0 top-[calc(100%+10px)] z-20 w-[320px] rounded-[20px] border border-[#E1D5CA] bg-[var(--app-surface)] p-3 shadow-xl">
      <input
        ref={queryRef}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder="Type a project name"
        className="w-full rounded-[14px] border border-[#D7C5B7] bg-[var(--app-surface)] px-3 py-2 text-sm outline-none transition focus:border-[#EE6A3C]"
      />
      <div className="mt-3 max-h-64 space-y-1 overflow-y-auto">
        <ProjectOption
          label="Inbox"
          isSelected={draft.projectId === null}
          onSelect={() => onSelect(null, null)}
        />
        <div className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-[0.2em] text-[#9F7B63]">
          My Projects
        </div>
        {projects.map((project) => (
          <div key={project.id} className="space-y-1">
            <ProjectOption
              label={project.name}
              isSelected={
                draft.projectId === project.id && draft.sectionId === null
              }
              onSelect={() => onSelect(project.id, null)}
            />
            {draft.projectId === project.id
              ? getProjectSections(payload, project.id).map((section) => (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => onSelect(project.id, section.id)}
                    className={`ml-4 flex w-[calc(100%-1rem)] items-center justify-between rounded-[14px] px-3 py-2 text-left text-sm transition ${
                      draft.sectionId === section.id
                        ? "bg-[#FFF1EB] text-[#B64B28]"
                        : "text-[#6D5C50] hover:bg-[var(--app-surface-soft)]"
                    }`}
                  >
                    <span>{section.name}</span>
                    {draft.sectionId === section.id ? (
                      <Check size={14} className="text-[#EE6A3C]" />
                    ) : null}
                  </button>
                ))
              : null}
          </div>
        ))}
        {!projects.length ? (
          <div className="rounded-[14px] border border-dashed border-[#E1D5CA] px-3 py-4 text-sm text-[#6D5C50]">
            No matching projects.
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ProjectOption({
  label,
  isSelected,
  onSelect,
}: {
  label: string;
  isSelected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-center justify-between rounded-[14px] px-3 py-2 text-left text-sm font-medium transition ${
        isSelected
          ? "bg-[var(--app-surface-soft)] text-[#1E2D2F]"
          : "text-[#1E2D2F] hover:bg-[var(--app-surface-soft)]"
      }`}
    >
      <span>{label}</span>
      {isSelected ? <Check size={14} className="text-[#EE6A3C]" /> : null}
    </button>
  );
}
