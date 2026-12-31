import {
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import { useActivityHistory } from "../features/activity";
import type { CloudControls } from "../features/cloud";
import { useBanners } from "../features/notifications";
import { useOnboarding } from "../features/onboarding";
import { createProjectCommands } from "../features/projects";
import { useQuickAdd } from "../features/quick-add";
import { usePreferences } from "../features/settings";
import { createTaskCommands, type TaskActions } from "../features/tasks";
import {
  startOnboardingAnalyticsDelivery,
  trackOnboardingEvent,
  trackProductEvent,
} from "../lib/analytics";
import { analyticsErrorCategory } from "../lib/analyticsCategories";
import type { OnboardingExampleId } from "../lib/onboarding";
import { removeStoredItem, removeStoredItemsByPrefix } from "../lib/webStorage";
import { WorkspaceSync, type SyncNotice } from "../lib/workspaceSync";

export type WorkspaceApp = ReturnType<typeof useWorkspaceApp>;

/** Wires the features to one synced workspace. Each feature owns its own state. */
export function useWorkspaceApp() {
  const [sync] = useState(() => new WorkspaceSync());
  const workspace = useSyncExternalStore(sync.subscribe, sync.getSnapshot);
  const { bootState, isOnline, isSyncing, session, snapshot } = workspace;
  const payload = snapshot?.payload ?? null;

  const [isConnectDialogOpen, setIsConnectDialogOpen] = useState(false);
  const preferences = usePreferences();
  const banners = useBanners();
  const { showBanner, dismissBanner } = banners;
  const activity = useActivityHistory(sync, showBanner);
  const { history, clearHistory } = activity;
  const quickAdd = useQuickAdd();
  const onboarding = useOnboarding(bootState === "ready" ? payload : null);

  // Created once. The commands read the latest workspace when they run.
  const [projectActions] = useState(() =>
    createProjectCommands({ workspace: sync, history }),
  );
  const [taskActions] = useState<TaskActions>(() => ({
    ...createTaskCommands({
      workspace: sync,
      history,
      showBanner,
      onboarding: {
        isActive: onboarding.isActive,
        completeFirstTask: () => {
          onboarding.complete();
          quickAdd.close();
        },
      },
    }),
    openQuickAdd: quickAdd.open,
  }));

  useEffect(() => startOnboardingAnalyticsDelivery(), []);

  const onSyncNotice = useEffectEvent((notice: SyncNotice) => {
    switch (notice.type) {
      case "clear":
        removeStoredItem("emberlist.browserBackup");
        removeStoredItem("emberlist.activityEntries");
        removeStoredItemsByPrefix("emberlist.projectView.");
        clearHistory();
        onboarding.reset();
        dismissBanner();
        quickAdd.close();
        break;
      case "success":
        setIsConnectDialogOpen(false);
        showBanner("success", notice.message);
        break;
      case "error":
        showBanner("error", notice.message);
        break;
      case "backup":
        showBanner(
          "info",
          "This browser held different data than your hosted workspace. A private backup was kept.",
          {
            actionLabel: "View backup",
            persistOnNavigation: true,
            onAction: () => {
              window.location.hash = "#/settings";
            },
          },
        );
        break;
      case "analytics":
        trackProductEvent("sync_action", {
          action: "sync",
          result: notice.failure ? "failure" : "success",
          origin: notice.automatic ? "system" : "settings",
          ...(notice.failure && {
            errorCategory: analyticsErrorCategory(notice.failure),
          }),
        });
        break;
    }
  });

  useEffect(() => sync.start((notice) => onSyncNotice(notice)), [sync]);

  const cloud: CloudControls = {
    session,
    lastSyncError: workspace.lastSyncError ?? workspace.signInError,
    hasPendingLocalChanges: snapshot?.metadata.pending ?? false,
    isOnline,
    isSyncing,
    lastCloudSyncAt: workspace.lastCloudSyncAt,
    onSync: () => {
      if (!session && isOnline) setIsConnectDialogOpen(true);
      else void sync.request("manual");
    },
    onDisconnect: () => void sync.request("disconnect"),
  };

  return {
    sync,
    workspace,
    payload,
    cloud,
    preferences,
    banners,
    activity,
    quickAdd,
    taskActions,
    projectActions,
    onboarding: {
      isActive: onboarding.state?.status === "active",
      openTask: (prefill?: string, exampleKind?: OnboardingExampleId) => {
        if (exampleKind) {
          trackOnboardingEvent("onboarding_example_clicked", { exampleKind });
        } else {
          trackOnboardingEvent("onboarding_primary_clicked");
        }
        quickAdd.openForOnboarding(prefill);
      },
      skip: () => {
        onboarding.skip();
        quickAdd.close();
      },
    },
    connectDialog: {
      isOpen: isConnectDialogOpen,
      close: () => setIsConnectDialogOpen(false),
      connect: () => void sync.request("connect"),
    },
  };
}
