import { useCallback, useEffect, useRef, useState } from "react";
import { trackOnboardingEvent } from "../../lib/analytics";
import {
  completeOnboarding,
  dismissOnboarding,
  initializeOnboardingState,
  LEGACY_ONBOARDING_DISMISSED_KEY,
  LEGACY_ONBOARDING_STATE_KEY,
  ONBOARDING_STORAGE_KEY,
  onboardingElapsedBucket,
  type OnboardingState,
} from "../../lib/onboarding";
import { readStoredBoolean } from "../../lib/storedPreferences";
import {
  getStoredItem,
  removeStoredItem,
  setStoredItem,
} from "../../lib/webStorage";
import type { SyncPayload } from "../../types/sync";

function readStoredOnboarding(): unknown {
  try {
    return JSON.parse(getStoredItem(ONBOARDING_STORAGE_KEY) ?? "null");
  } catch {
    return null;
  }
}

/** Tracks the first-run welcome. Pass null until the workspace has loaded. */
export function useOnboarding(payload: SyncPayload | null) {
  const [state, setState] = useState<OnboardingState | null>(null);
  // Saves finish outside React, so they need the latest status before the next render.
  const stateRef = useRef(state);
  const hasTrackedViewRef = useRef(false);

  if (payload && !state) {
    setState(
      initializeOnboardingState({
        storedState: readStoredOnboarding(),
        legacyDismissed: readStoredBoolean(
          LEGACY_ONBOARDING_DISMISSED_KEY,
          false,
        ),
        legacyStatePresent: Boolean(getStoredItem(LEGACY_ONBOARDING_STATE_KEY)),
        payload,
      }),
    );
  }

  const update = useCallback((next: OnboardingState | null) => {
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    stateRef.current = state;
    if (!state) return;
    setStoredItem(ONBOARDING_STORAGE_KEY, JSON.stringify(state));
    removeStoredItem(LEGACY_ONBOARDING_DISMISSED_KEY);
    removeStoredItem(LEGACY_ONBOARDING_STATE_KEY);
  }, [state]);

  useEffect(() => {
    if (state?.status !== "active" || hasTrackedViewRef.current) return;
    hasTrackedViewRef.current = true;
    trackOnboardingEvent("onboarding_viewed");
  }, [state]);

  const isActive = useCallback(() => stateRef.current?.status === "active", []);

  const complete = useCallback(() => {
    const current = stateRef.current;
    if (current?.status !== "active") return;
    const now = Date.now();
    trackOnboardingEvent("onboarding_completed", {
      method: "first_task",
      elapsedBucket: onboardingElapsedBucket(current.startedAt, now),
    });
    update(completeOnboarding(current, "first_task", now));
  }, [update]);

  const skip = useCallback(() => {
    if (stateRef.current) update(dismissOnboarding(stateRef.current));
    trackOnboardingEvent("onboarding_skipped");
  }, [update]);

  const reset = useCallback(() => {
    removeStoredItem(ONBOARDING_STORAGE_KEY);
    update(null);
  }, [update]);

  return { state, isActive, complete, skip, reset };
}
