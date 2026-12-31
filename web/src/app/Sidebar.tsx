import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Folder,
  Home,
  ListTodo,
  Plus,
  RefreshCw,
  Search,
  Settings,
} from "lucide-react";
import { NavLink } from "react-router";
import {
  getCloudStatus,
  getWorkspaceIdentity,
  StatusPill,
  type CloudControls,
} from "../features/cloud";
import { useTaskActions } from "../features/tasks";
import type { getNavigationCounts } from "../lib/workspace";
import { useStoredBoolean } from "../shared/useStoredBoolean";
import type { Project } from "../types/sync";
import { getSyncButton } from "./syncButton";
import { RailLink } from "./NavigationLinks";

export function Sidebar({
  isCollapsed,
  onToggleCollapsed,
  projects,
  counts,
  todayCount,
  cloud,
  onCreateProject,
}: {
  isCollapsed: boolean;
  onToggleCollapsed: () => void;
  projects: Project[];
  counts: ReturnType<typeof getNavigationCounts>;
  todayCount: number;
  cloud: CloudControls;
  onCreateProject: () => void;
}) {
  const { openQuickAdd } = useTaskActions();
  const [areProjectsCollapsed, setAreProjectsCollapsed] = useStoredBoolean(
    "emberlist.projectsCollapsed",
    false,
  );
  const favoriteProjects = projects.filter((project) => project.favorite);
  const regularProjects = projects.filter((project) => !project.favorite);

  const renderProjectLink = (project: Project) => (
    <RailLink
      key={project.id}
      to={`/project/${project.id}`}
      icon={Folder}
      label={project.name}
      count={counts.projects.get(project.id) ?? 0}
      compact
      tint={project.color}
    />
  );

  return (
    <aside
      className={`hidden h-screen shrink-0 overscroll-contain border-r border-[var(--app-shell-border)] bg-[var(--app-shell-bg-sidebar)] py-3 transition-[width,padding] duration-200 lg:flex lg:flex-col lg:overflow-y-auto ${isCollapsed ? "w-16 px-2" : "w-[clamp(16rem,19vw,19rem)] px-3"}`}
    >
      <div
        className={`flex items-center rounded-[16px] py-2 ${isCollapsed ? "justify-center px-0" : "justify-between px-2"}`}
      >
        {!isCollapsed ? (
          <NavLink to="/today" className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <img src="/logo.svg" alt="" className="size-8 rounded-lg" />
            Emberlist
          </NavLink>
        ) : null}
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label={isCollapsed ? "Open sidebar" : "Close sidebar"}
          title={isCollapsed ? "Open sidebar" : "Close sidebar"}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#6D5C50] transition hover:bg-[var(--app-surface)] hover:text-[#1E2D2F]"
        >
          {isCollapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
        </button>
      </div>

      <button
        onClick={() => openQuickAdd()}
        className={`mt-4 flex h-11 items-center gap-2 rounded-xl bg-[#c8432c] text-sm font-semibold text-white shadow-sm transition hover:bg-[#ad3622] ${isCollapsed ? "justify-center" : "px-3"}`}
        title="Add task (Q)"
        aria-label="Add task"
      >
        <Plus size={19} />
        {!isCollapsed && (
          <>
            Add task
            <kbd className="ml-auto rounded border border-white/40 px-1.5 text-xs">Q</kbd>
          </>
        )}
      </button>

      <nav className="mt-3 space-y-0.5">
        <RailLink to="/search" icon={Search} label="Search" collapsed={isCollapsed} />
        <RailLink to="/inbox" icon={ListTodo} label="Inbox" count={counts.inbox} collapsed={isCollapsed} />
        <RailLink to="/today" icon={Home} label="Today" count={todayCount} collapsed={isCollapsed} />
        <RailLink to="/upcoming" icon={Calendar} label="Upcoming" collapsed={isCollapsed} />
        <RailLink to="/settings" icon={Settings} label="Settings" collapsed={isCollapsed} />
      </nav>

      {favoriteProjects.length ? (
        <div className={`mt-8 ${isCollapsed ? "hidden" : ""}`}>
          <p className="px-3 text-xs font-semibold text-[#7e7a76]">
            Favorites
          </p>
          <div className="mt-2 space-y-0.5">
            {favoriteProjects.map(renderProjectLink)}
          </div>
        </div>
      ) : null}

      <div
        className={`mt-8 flex items-center justify-between px-3 ${isCollapsed ? "hidden" : ""}`}
      >
        <button
          type="button"
          onClick={() => setAreProjectsCollapsed((value) => !value)}
          aria-expanded={!areProjectsCollapsed}
          aria-controls="sidebar-project-list"
          className="flex min-w-0 items-center gap-1.5 rounded-md text-left text-[#5f5b57] transition hover:text-[#1E2D2F]"
        >
          {areProjectsCollapsed ? (
            <ChevronRight size={14} />
          ) : (
            <ChevronDown size={14} />
          )}
          <span className="text-sm font-semibold">
            My Projects
          </span>
        </button>
        <button
          type="button"
          onClick={onCreateProject}
          className="flex h-7 w-7 items-center justify-center rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] text-[#6D5C50] transition hover:border-[#EE6A3C]/40 hover:bg-[var(--app-surface-soft)] hover:text-[#1E2D2F]"
          title="Create project"
          aria-label="Create project"
        >
          <Plus size={14} />
        </button>
      </div>
      {!areProjectsCollapsed ? (
        <div
          id="sidebar-project-list"
          className={`mt-2 space-y-0.5 ${isCollapsed ? "hidden" : ""}`}
        >
          {regularProjects.map(renderProjectLink)}
        </div>
      ) : null}

      <div className="flex-1" />
      <SidebarAccount cloud={cloud} isHidden={isCollapsed} />

      <div
        className={`mt-3 flex items-center justify-center gap-3 px-2 pb-1 text-xs text-[#736862] ${isCollapsed ? "hidden" : ""}`}
      >
        <NavLink to="/privacy" className="transition hover:text-[#7d6d62]">
          Privacy
        </NavLink>
        <span aria-hidden="true">·</span>
        <NavLink to="/terms" className="transition hover:text-[#7d6d62]">
          Terms
        </NavLink>
      </div>
    </aside>
  );
}

function SidebarAccount({
  cloud,
  isHidden,
}: {
  cloud: CloudControls;
  isHidden: boolean;
}) {
  const { session, isOnline, isSyncing, hasPendingLocalChanges, lastSyncError } =
    cloud;
  const status = getCloudStatus(cloud);
  const identity = getWorkspaceIdentity(session);
  const { Icon: SyncIcon, label: syncLabel } = getSyncButton(cloud);

  return (
    <div
      data-onboarding-target="sidebar-cloud-sync"
      className={`mt-6 border-t border-[var(--app-shell-border)] px-2 pt-4 ${isHidden ? "hidden" : ""}`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#f5ddc8] text-[#853c24]">{identity.initial}</span>
          <span className="truncate">{identity.label}</span>
        </span>
        <StatusPill label={status.label} tone={status.tone} />
      </div>
      <p className="mt-2 text-xs leading-5 text-[#6f655d] [overflow-wrap:anywhere]">
        {!isOnline || hasPendingLocalChanges || lastSyncError
          ? lastSyncError && isOnline ? lastSyncError : status.detail
          : session?.email ?? "Sign in to sync across devices."}
      </p>
      <button
        onClick={cloud.onSync}
        disabled={isSyncing || !isOnline}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--app-shell-border)] bg-white px-3 py-2 text-sm font-semibold transition hover:bg-[var(--app-surface-soft)] disabled:opacity-70"
      >
        {isSyncing ? (
          <RefreshCw size={16} className="animate-spin" />
        ) : (
          <SyncIcon size={16} />
        )}
        <span>
          {session || isSyncing || !isOnline ? syncLabel : "Sign in with Google"}
        </span>
      </button>
      {session ? (
        <button
          onClick={cloud.onDisconnect}
          disabled={isSyncing || !isOnline}
          className="mt-1 w-full rounded-lg px-4 py-1.5 text-xs text-[#695e57] transition hover:bg-[var(--app-surface)]"
        >
          Sign out
        </button>
      ) : null}
    </div>
  );
}
