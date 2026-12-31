import { useEffect, useState } from "react";
import {
  isAnalyticsEnabled,
  setAnalyticsEnabled as persistAnalyticsEnabled,
} from "../../lib/analytics";
import { readStoredWeekStartsOn } from "../../lib/storedPreferences";
import {
  getDefaultWebDisplayPreferences,
  setGlobalWebDisplayPreferences,
  type WeekStartsOn,
} from "../../lib/webPreferences";
import { setStoredItem } from "../../lib/webStorage";
import { useStoredBoolean } from "../../shared/useStoredBoolean";

export type Preferences = ReturnType<typeof usePreferences>;

export function usePreferences() {
  const [showCompletedToday, setShowCompletedToday] = useStoredBoolean(
    "emberlist.showCompletedToday",
    true,
  );
  const [showSelectionButtons, setShowSelectionButtons] = useStoredBoolean(
    "emberlist.showSelectionButtons",
    false,
  );
  const [use24HourTime, setUse24HourTime] = useStoredBoolean(
    "emberlist.use24HourTime",
    getDefaultWebDisplayPreferences().use24HourTime,
  );
  const [weekStartsOn, setWeekStartsOn] = useState<WeekStartsOn>(() =>
    readStoredWeekStartsOn(
      "emberlist.weekStartsOn",
      getDefaultWebDisplayPreferences().weekStartsOn,
    ),
  );
  const [analyticsEnabled, setAnalyticsEnabled] = useState(isAnalyticsEnabled);

  useEffect(() => {
    setStoredItem("emberlist.weekStartsOn", String(weekStartsOn));
    setGlobalWebDisplayPreferences({ weekStartsOn, use24HourTime });
  }, [use24HourTime, weekStartsOn]);

  useEffect(() => {
    persistAnalyticsEnabled(analyticsEnabled);
  }, [analyticsEnabled]);

  return {
    showCompletedToday,
    toggleShowCompletedToday: () => setShowCompletedToday((value) => !value),
    showSelectionButtons,
    toggleShowSelectionButtons: () =>
      setShowSelectionButtons((value) => !value),
    use24HourTime,
    toggleUse24HourTime: () => setUse24HourTime((value) => !value),
    weekStartsOn,
    setWeekStartsOn,
    analyticsEnabled,
    toggleAnalyticsEnabled: () => setAnalyticsEnabled((value) => !value),
  };
}
