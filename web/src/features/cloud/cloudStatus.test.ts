import { describe, expect, it } from "vitest";
import { getCloudStatus, type CloudState } from "./cloudStatus";

const synced: CloudState = {
  session: { accountId: "account", email: "sam@example.com", name: null },
  lastSyncError: null,
  hasPendingLocalChanges: false,
  isOnline: true,
  isSyncing: false,
  lastCloudSyncAt: 1_710_000_000_000,
};

describe("getCloudStatus", () => {
  it("reports the most important state first", () => {
    const label = (state: Partial<CloudState>) =>
      getCloudStatus({ ...synced, ...state }).label;

    expect(label({})).toBe("Synced");
    expect(label({ hasPendingLocalChanges: true })).toBe("Pending");
    expect(label({ hasPendingLocalChanges: true, lastSyncError: "x" })).toBe("Attention");
    expect(label({ lastSyncError: "x", isOnline: false })).toBe("Offline");
    expect(label({ isOnline: false, isSyncing: true })).toBe("Syncing");
    expect(label({ lastCloudSyncAt: null })).toBe("Connected");
    expect(label({ session: null })).toBe("Ready");
  });
});
