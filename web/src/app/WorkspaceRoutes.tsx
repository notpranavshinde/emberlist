import { Navigate, Route, Routes } from "react-router";
import { TaskActivityPage } from "../features/activity";
import { InboxPage } from "../features/inbox";
import { ProjectPage } from "../features/projects";
import { SearchPage } from "../features/search";
import { SettingsPage } from "../features/settings";
import { TodayPage } from "../features/today";
import { UpcomingPage } from "../features/upcoming";
import type { TodayViewData } from "../lib/workspace";
import { LegacyTaskRouteRedirect } from "./LegacyTaskRouteRedirect";
import type { WorkspaceApp } from "./useWorkspaceApp";

export function WorkspaceRoutes({
  app: { activity, cloud, onboarding, preferences },
  todayViewData,
}: {
  app: WorkspaceApp;
  todayViewData: TodayViewData;
}) {
  const { showCompletedToday, showSelectionButtons } = preferences;

  return (
    <Routes>
      <Route path="/" element={<Navigate to="/today" replace />} />
      <Route
        path="/today"
        element={
          <TodayPage
            data={todayViewData}
            isOnboarding={onboarding.isActive}
            onOpenOnboardingTask={onboarding.openTask}
            onSkipOnboarding={onboarding.skip}
            showCompletedToday={showCompletedToday}
            showSelectionButtons={showSelectionButtons}
          />
        }
      />
      <Route
        path="/upcoming"
        element={
          <UpcomingPage
            overdue={todayViewData.overdue}
            showSelectionButtons={showSelectionButtons}
          />
        }
      />
      <Route
        path="/search"
        element={<SearchPage showSelectionButtons={showSelectionButtons} />}
      />
      <Route
        path="/search/no-due"
        element={
          <SearchPage
            showSelectionButtons={showSelectionButtons}
            forcedFilter="NO_DUE"
          />
        }
      />
      <Route
        path="/search/archived"
        element={
          <SearchPage
            showSelectionButtons={showSelectionButtons}
            forcedFilter="ARCHIVED"
          />
        }
      />
      <Route path="/browse" element={<Navigate to="/today" replace />} />
      <Route
        path="/inbox"
        element={<InboxPage showSelectionButtons={showSelectionButtons} />}
      />
      <Route
        path="/project/:projectId"
        element={<ProjectPage showSelectionButtons={showSelectionButtons} />}
      />
      <Route path="/task/:taskId" element={<LegacyTaskRouteRedirect />} />
      <Route
        path="/task/:taskId/activity"
        element={
          <TaskActivityPage
            entries={activity.entries}
            history={activity.history}
          />
        }
      />
      <Route
        path="/settings"
        element={<SettingsPage cloud={cloud} preferences={preferences} />}
      />
    </Routes>
  );
}
