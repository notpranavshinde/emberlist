import { useState } from "react";
import { HashRouter } from "react-router";
import { isPublicMarketingPath } from "./app/routeMetadata";
import { useWorkspaceApp } from "./app/useWorkspaceApp";
import { WorkspaceProviders } from "./app/WorkspaceProviders";
import { WorkspaceShell } from "./app/WorkspaceShell";
import { CloudAccountGate, RecoveryScreen } from "./features/cloud";
import { LoadingScreen } from "./shared/ui/LoadingScreen";

/** Decides whether the workspace can open. The router and pages start once it can. */
function App() {
  const app = useWorkspaceApp();
  const { sync, workspace, payload, taskActions, projectActions } = app;
  const { bootState, bootError, session, isOnline, isSyncing } = workspace;
  const [isResettingCache, setIsResettingCache] = useState(false);

  async function resetLocalCache() {
    setIsResettingCache(true);
    try {
      await sync.load(true);
    } finally {
      setIsResettingCache(false);
    }
  }

  if (bootState === "loading") {
    return <LoadingScreen label="Loading your workspace..." />;
  }

  if (bootState === "error") {
    return (
      <RecoveryScreen
        message={bootError ?? "Failed to load local workspace."}
        onRetry={() => void sync.load()}
        onResetLocalCache={() => void resetLocalCache()}
        isResetting={isResettingCache}
      />
    );
  }

  const binding = workspace.snapshot?.metadata.binding ?? null;
  const mismatch =
    binding && session && binding.accountId !== session.accountId
      ? session
      : null;
  const hashPath = window.location.hash.split("?")[0].slice(1) || "/";
  if (!isPublicMarketingPath(hashPath) && (mismatch || !binding)) {
    return (
      <CloudAccountGate
        isOnline={isOnline}
        isWorking={isSyncing}
        error={app.cloud.lastSyncError}
        accessDenied={workspace.accessDenied}
        mismatch={mismatch}
        cachedEmail={binding?.email ?? null}
        onConnect={() => void sync.request(mismatch ? "reconnect" : "connect")}
        onDiscardAndSwitch={() => {
          if (window.confirm(
            "Discard this browser's cached workspace and load the currently signed-in Google account? Unsynced changes in this browser will be permanently lost.",
          )) void sync.request("discard");
        }}
      />
    );
  }

  if (!payload) {
    return (
      <RecoveryScreen
        message="Local workspace is unavailable."
        onRetry={() => void sync.load()}
        onResetLocalCache={() => void resetLocalCache()}
        isResetting={isResettingCache}
      />
    );
  }

  return (
    <HashRouter>
      <WorkspaceProviders
        payload={payload}
        taskActions={taskActions}
        projectActions={projectActions}
      >
        <WorkspaceShell app={app} />
      </WorkspaceProviders>
    </HashRouter>
  );
}

export default App;
