import { useLocation } from "react-router";
import { formatDateTimeValue } from "../../lib/webPreferences";
import { getCloudStatus, type CloudControls } from "../cloud";
import { buildFeedbackMailto } from "./feedback";
import { TaskGroupGrid } from "../../shared/ui/TaskGroupGrid";
import { SettingsDisclosure } from "./SettingsDisclosure";
import { InfoRow } from "./InfoRow";
import { CacheBackups } from "./CacheBackups";
import type { Preferences } from "./usePreferences";

export function SettingsPage({
  cloud,
  preferences,
}: {
  cloud: CloudControls;
  preferences: Preferences;
}) {
  const location = useLocation();
  const cloudStatus = getCloudStatus(cloud);
  const {
    showCompletedToday,
    showSelectionButtons,
    weekStartsOn,
    use24HourTime,
    analyticsEnabled,
  } = preferences;
  const feedbackHref = buildFeedbackMailto(
    "Emberlist feedback",
    location.pathname,
    cloud.session,
  );
  const issueHref = buildFeedbackMailto(
    "Emberlist bug report",
    location.pathname,
    cloud.session,
  );
  return (
    <div className="space-y-6">
      <TaskGroupGrid>
        <SettingsDisclosure
          title="Cloud sync"
          description={cloudStatus.label}
          defaultOpen
        >
          <div className="space-y-3">
            <InfoRow
              label="Account"
              value={
                cloud.session?.email ?? "No Google account connected in this tab"
              }
            />
            <InfoRow
              label="Last sync"
              value={
                cloud.lastCloudSyncAt
                  ? formatDateTimeValue(cloud.lastCloudSyncAt)
                  : "No recent sync"
              }
            />
            {cloud.lastSyncError ? (
              <p className="rounded-[18px] bg-[#FFF1EB] px-4 py-3 text-sm leading-6 text-[#A24628]">
                Last error: {cloud.lastSyncError}
              </p>
            ) : null}
            <CacheBackups onImported={cloud.onSync} />
            <div className="flex flex-wrap gap-3 pt-2">
              {cloud.session ? (
                <button
                  onClick={cloud.onDisconnect}
                  disabled={cloud.isSyncing || !cloud.isOnline}
                  className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-3 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]"
                >
                  Sign out
                </button>
              ) : null}
            </div>
          </div>
        </SettingsDisclosure>

        <SettingsDisclosure
          title="Preferences"
          description="Display options for this browser."
          defaultOpen
        >
          <div className="space-y-4">
            <label className="flex items-center justify-between gap-4 rounded-[20px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-4">
              <span className="text-sm font-semibold text-[#1E2D2F]">
                Anonymous analytics
              </span>
              <input
                type="checkbox"
                checked={analyticsEnabled}
                onChange={preferences.toggleAnalyticsEnabled}
                className="h-5 w-5 accent-[#EE6A3C]"
              />
            </label>
            <label className="flex items-center justify-between gap-4 rounded-[20px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-4">
              <span className="text-sm font-semibold text-[#1E2D2F]">
                Show completed tasks in Today
              </span>
              <input
                type="checkbox"
                checked={showCompletedToday}
                onChange={preferences.toggleShowCompletedToday}
                className="h-5 w-5 accent-[#EE6A3C]"
              />
            </label>
            <label className="flex items-center justify-between gap-4 rounded-[20px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-4">
              <span className="text-sm font-semibold text-[#1E2D2F]">
                Show selection buttons
              </span>
              <input
                type="checkbox"
                checked={showSelectionButtons}
                onChange={preferences.toggleShowSelectionButtons}
                className="h-5 w-5 accent-[#EE6A3C]"
              />
            </label>
            <label className="flex items-center justify-between gap-4 rounded-[20px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-4">
              <span className="text-sm font-semibold text-[#1E2D2F]">
                Use 24-hour time
              </span>
              <input
                type="checkbox"
                checked={use24HourTime}
                onChange={preferences.toggleUse24HourTime}
                className="h-5 w-5 accent-[#EE6A3C]"
              />
            </label>
            <div className="rounded-[20px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-4">
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm font-semibold text-[#1E2D2F]">
                  Week starts on
                </p>
                <span className="text-sm font-semibold text-[#6D5C50]">
                  {weekStartsOn === 1 ? "Monday" : "Sunday"}
                </span>
              </div>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => preferences.setWeekStartsOn(0)}
                  className={`rounded-full px-4 py-3 text-sm font-semibold transition ${weekStartsOn === 0 ? "bg-[#EE6A3C] text-white" : "border border-[#E1D5CA] bg-[var(--app-surface)] text-[#1E2D2F] hover:bg-[#FFFDFC]"}`}
                >
                  Sunday
                </button>
                <button
                  type="button"
                  onClick={() => preferences.setWeekStartsOn(1)}
                  className={`rounded-full px-4 py-3 text-sm font-semibold transition ${weekStartsOn === 1 ? "bg-[#EE6A3C] text-white" : "border border-[#E1D5CA] bg-[var(--app-surface)] text-[#1E2D2F] hover:bg-[#FFFDFC]"}`}
                >
                  Monday
                </button>
              </div>
            </div>
          </div>
        </SettingsDisclosure>

        <SettingsDisclosure
          title="Feedback"
          description="Email us."
        >
          <div>
            <div className="flex flex-wrap gap-3">
              <a
                href={feedbackHref}
                className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-3 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]"
              >
                Send feedback
              </a>
              <a
                href={issueHref}
                className="rounded-full bg-[#EE6A3C] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#d75e33]"
              >
                Report issue
              </a>
            </div>
          </div>
        </SettingsDisclosure>
      </TaskGroupGrid>
    </div>
  );
}
