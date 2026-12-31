import { createContext, useContext } from "react";
import type { SyncPayload } from "../types/sync";

export const WorkspacePayloadContext = createContext<SyncPayload | null>(null);
export const TodayStartContext = createContext(0);

export function useWorkspacePayload(): SyncPayload {
  const payload = useContext(WorkspacePayloadContext);
  if (!payload) throw new Error("Workspace data is unavailable here.");
  return payload;
}

/** Start of the current local day. Changes at midnight and when the time zone changes. */
export function useTodayStart(): number {
  return useContext(TodayStartContext);
}
