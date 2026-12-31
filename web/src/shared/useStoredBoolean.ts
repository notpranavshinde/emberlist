import { useEffect, useState } from "react";
import { readStoredBoolean } from "../lib/storedPreferences";
import { setStoredItem } from "../lib/webStorage";

/** A boolean preference kept in this browser. */
export function useStoredBoolean(key: string, fallback: boolean) {
  const [value, setValue] = useState(() => readStoredBoolean(key, fallback));

  useEffect(() => {
    setStoredItem(key, JSON.stringify(value));
  }, [key, value]);

  return [value, setValue] as const;
}
