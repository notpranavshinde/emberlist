import type { ReactNode } from "react";
import { format } from "date-fns";
import { Folder, RefreshCw } from "lucide-react";
import { getCloudStatus, type CloudControls } from "../features/cloud";
import type { TodayViewData } from "../lib/workspace";
import { useTodayStart } from "../shared/workspaceContext";
import { getSyncButton } from "./syncButton";

export function WorkspaceHeader({
  title,
  today,
  cloud,
  showSyncOnDesktop,
  onOpenProjects,
  children,
}: {
  title: string;
  /** Set on the Today page, which shows the date and how much is open. */
  today: TodayViewData | null;
  cloud: CloudControls;
  showSyncOnDesktop: boolean;
  onOpenProjects: () => void;
  children: ReactNode;
}) {
  const todayStartMs = useTodayStart();
  const { isOnline, isSyncing, lastSyncError } = cloud;
  const { Icon: SyncIcon, label: syncLabel } = getSyncButton(cloud);

  return (
    <header className="sticky top-0 z-20 border-b border-[var(--app-shell-border)] bg-white px-4 sm:px-6 lg:px-8 2xl:px-12">
      <div className={`mx-auto flex w-full items-center justify-between gap-3 ${today ? "today-heading max-w-[850px]" : "max-w-[1600px] py-4"}`}>
        <div className="min-w-0">
          {today ? (
            <p className="text-sm font-medium text-[#74655d]">{format(todayStartMs, "EEEE, MMMM d")}</p>
          ) : null}
          <h1 className="truncate text-2xl font-bold tracking-tight text-[#292522] sm:text-3xl">
            {title}
          </h1>
          {today ? (
            <p className="mt-1 text-sm text-[#625a54]" aria-live="polite">
              {today.today.length + today.overdue.length} open
              {today.overdue.length > 0 && (
                <span className="font-medium text-[#b13829]"> · {today.overdue.length} overdue</span>
              )}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label="Projects"
            onClick={onOpenProjects}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#ece7e3] bg-[var(--app-surface)] px-3 py-2 text-sm font-semibold text-[#2b2b2b] transition hover:bg-[var(--app-surface-soft)] lg:hidden"
          >
            <Folder size={16} />
            <span className="hidden sm:inline">Projects</span>
          </button>
          <button
            aria-label={syncLabel}
            title={lastSyncError && isOnline ? lastSyncError : getCloudStatus(cloud).detail}
            onClick={cloud.onSync}
            disabled={isSyncing}
            className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#ece7e3] bg-[var(--app-surface)] px-3 py-2 text-sm font-semibold text-[#2b2b2b] transition hover:bg-[var(--app-surface-soft)] disabled:cursor-not-allowed disabled:opacity-70 md:px-4 ${
              showSyncOnDesktop ? "lg:flex" : "lg:hidden"
            }`}
          >
            {isSyncing ? (
              <RefreshCw size={16} className="animate-spin" />
            ) : (
              <SyncIcon size={16} />
            )}
            <span className={isOnline && !lastSyncError ? "hidden sm:inline" : "text-xs sm:text-sm"}>
              {syncLabel}
            </span>
          </button>
        </div>
      </div>
      {children}
    </header>
  );
}
