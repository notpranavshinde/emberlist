import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { endOfDay } from "date-fns";
import {
  Calendar,
  Home,
  ListTodo,
  Plus,
  Search,
  Settings,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { CloudConnectDialog } from "../features/cloud";
import {
  KeyboardShortcutsDialog,
  useGlobalShortcuts,
} from "../features/keyboard";
import { BannerBar, useBannerActions } from "../features/notifications";
import {
  ProjectSwitcherDialog,
  useProjectActions,
} from "../features/projects";
import { getQuickAddContext, QuickAddDialog } from "../features/quick-add";
import {
  FocusedTaskActionDialog,
  useFocusedTaskAction,
  useTaskActions,
} from "../features/tasks";
import { trackProductEvent } from "../lib/analytics";
import { analyticsRouteName } from "../lib/analyticsCategories";
import { shouldDismissBannerOnNavigation } from "../lib/banner";
import {
  getActiveProjects,
  getNavigationCounts,
  getTodayViewData,
} from "../lib/workspace";
import { LoadingScreen } from "../shared/ui/LoadingScreen";
import { TextInputDialog } from "../shared/ui/TextInputDialog";
import { useStoredBoolean } from "../shared/useStoredBoolean";
import {
  useTodayStart,
  useWorkspacePayload,
} from "../shared/workspaceContext";
import { BottomLink } from "./NavigationLinks";
import {
  getRouteTitle,
  isPublicMarketingPath,
  updateRouteMetadata,
} from "./routeMetadata";
import { Sidebar } from "./Sidebar";
import type { WorkspaceApp } from "./useWorkspaceApp";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { WorkspaceRoutes } from "./WorkspaceRoutes";

const PublicSite = lazy(() => import("../components/PublicSite"));

export function WorkspaceShell({ app }: { app: WorkspaceApp }) {
  const { banners, cloud, connectDialog, quickAdd } = app;
  const { banner, showBanner, dismissBanner } = banners;
  const payload = useWorkspacePayload();
  const todayStartMs = useTodayStart();
  const taskActions = useTaskActions();
  const { createProject } = useProjectActions();
  const location = useLocation();
  const navigate = useNavigate();
  const { pathname } = location;

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useStoredBoolean(
    "emberlist.sidebarCollapsed",
    false,
  );
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isProjectSwitcherOpen, setIsProjectSwitcherOpen] = useState(false);
  // Null while the dialog is closed.
  const [newProjectName, setNewProjectName] = useState<string | null>(null);
  const focusedTask = useFocusedTaskAction();
  const bannerActions = useBannerActions(banner, showBanner);

  const todayViewData = useMemo(
    () =>
      getTodayViewData(payload, todayStartMs, endOfDay(todayStartMs).getTime()),
    [payload, todayStartMs],
  );
  const projects = useMemo(() => getActiveProjects(payload), [payload]);
  const counts = useMemo(
    () => getNavigationCounts(payload.tasks),
    [payload.tasks],
  );
  const quickAddContext = useMemo(
    () => ({ ...getQuickAddContext(pathname, payload), ...quickAdd.overrides }),
    [pathname, payload, quickAdd.overrides],
  );
  const isTodayPage = pathname === "/today" || pathname === "/today/";
  const title = getRouteTitle(pathname, payload);

  useEffect(() => {
    trackProductEvent("screen_viewed", { route: analyticsRouteName(pathname) });
  }, [pathname]);

  useEffect(() => {
    updateRouteMetadata(pathname, title);
  }, [pathname, title]);

  const previousLocationKeyRef = useRef(location.key);
  useEffect(() => {
    if (previousLocationKeyRef.current === location.key) return;
    previousLocationKeyRef.current = location.key;
    if (shouldDismissBannerOnNavigation(banner)) dismissBanner();
  }, [banner, dismissBanner, location.key]);

  useGlobalShortcuts({
    isHelpOpen,
    onHelpOpenChange: setIsHelpOpen,
    onOpenProjectSwitcher: () => setIsProjectSwitcherOpen(true),
    onOpenQuickAdd: () => taskActions.openQuickAdd(),
    onToggleSidebar: () => setIsSidebarCollapsed((value) => !value),
    onUndo:
      banner?.actionLabel && banner.onAction
        ? () => void bannerActions.runAction()
        : null,
    onFocusedTaskAction: focusedTask.openAction,
  });

  async function submitNewProject(value: string) {
    const name = value.trim();
    if (!name) return;
    const projectId = await createProject(name);
    setNewProjectName(null);
    if (projectId) navigate(`/project/${projectId}`);
  }

  if (isPublicMarketingPath(pathname)) {
    return (
      <Suspense fallback={<LoadingScreen label="Loading Emberlist" />}>
        <PublicSite />
      </Suspense>
    );
  }

  return (
    <div className="workspace min-h-screen bg-[var(--app-shell-bg)] text-[#202020] lg:h-screen lg:overflow-hidden">
      <div className="flex min-h-screen flex-col lg:h-screen lg:flex-row">
        <Sidebar
          isCollapsed={isSidebarCollapsed}
          onToggleCollapsed={() => setIsSidebarCollapsed((value) => !value)}
          projects={projects}
          counts={counts}
          todayCount={todayViewData.overdue.length + todayViewData.today.length}
          cloud={cloud}
          onCreateProject={() => setNewProjectName("")}
        />

        <div className="flex min-h-screen min-w-0 flex-1 flex-col lg:h-screen lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain">
          <WorkspaceHeader
            title={title}
            today={isTodayPage ? todayViewData : null}
            cloud={cloud}
            showSyncOnDesktop={isSidebarCollapsed}
            onOpenProjects={() => setIsProjectSwitcherOpen(true)}
          >
            {banner ? (
              <BannerBar
                banner={banner}
                isRunning={bannerActions.isRunning}
                onAction={() => void bannerActions.runAction()}
                onSecondaryAction={() =>
                  void bannerActions.runSecondaryAction()
                }
                onDismiss={dismissBanner}
              />
            ) : null}
          </WorkspaceHeader>

          <main className="flex-1 scroll-pb-32 px-3 pb-[calc(8.75rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-10 2xl:px-12 2xl:pt-8">
            <div className={`mx-auto w-full ${isTodayPage ? "max-w-[850px]" : "max-w-[1600px]"}`}>
              <WorkspaceRoutes app={app} todayViewData={todayViewData} />
            </div>
          </main>
        </div>
      </div>

      {pathname !== "/settings" ? (
        <button
          type="button"
          onClick={() => taskActions.openQuickAdd()}
          aria-label="Quick add"
          data-quick-add-fab
          className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[#dc4c3e] text-white shadow-[0_12px_30px_rgba(220,76,62,0.28)] transition hover:bg-[#c84335] lg:hidden"
        >
          <Plus size={22} />
        </button>
      ) : null}

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--app-shell-border)] bg-[color-mix(in_srgb,var(--app-shell-bg)_95%,transparent)] px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2 backdrop-blur lg:hidden">
        <div className="mx-auto grid max-w-xl grid-cols-5 gap-1">
          <BottomLink to="/today" icon={Home} label="Today" />
          <BottomLink to="/inbox" icon={ListTodo} label="Inbox" />
          <BottomLink to="/upcoming" icon={Calendar} label="Upcoming" />
          <BottomLink to="/search" icon={Search} label="Search" />
          <BottomLink to="/settings" icon={Settings} label="Settings" />
        </div>
      </nav>

      {quickAdd.isOpen ? (
        <QuickAddDialog
          payload={payload}
          context={quickAddContext}
          onClose={quickAdd.close}
          onCreateTask={taskActions.createTask}
          onCreateTaskRelative={taskActions.createTaskRelative}
          onSaveTask={taskActions.saveTask}
          onShowBanner={showBanner}
        />
      ) : null}

      {isHelpOpen ? (
        <KeyboardShortcutsDialog onClose={() => setIsHelpOpen(false)} />
      ) : null}

      {isProjectSwitcherOpen ? (
        <ProjectSwitcherDialog
          projects={projects}
          counts={counts}
          onClose={() => setIsProjectSwitcherOpen(false)}
          onOpenProject={(projectId) => navigate(`/project/${projectId}`)}
          onCreateProject={createProject}
        />
      ) : null}

      {newProjectName !== null ? (
        <TextInputDialog
          title="Create project"
          description="Create a project and open it immediately."
          label="Project name"
          value={newProjectName}
          onChange={setNewProjectName}
          onClose={() => setNewProjectName(null)}
          onSubmit={(value) => void submitNewProject(value)}
          submitLabel="Create project"
        />
      ) : null}

      {focusedTask.action ? (
        <FocusedTaskActionDialog
          key={focusedTask.action.mode}
          action={focusedTask.action}
          onClose={focusedTask.closeAction}
        />
      ) : null}

      {connectDialog.isOpen ? (
        <CloudConnectDialog
          onClose={connectDialog.close}
          onConnect={connectDialog.connect}
        />
      ) : null}
    </div>
  );
}
