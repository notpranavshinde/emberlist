import { useCallback, useEffect, useRef, useState } from "react";
import { resolveBannerAutoDismissMs } from "../../lib/banner";
import type { Banner, ShowBanner } from "./banner";

export function useBanners() {
  const [banner, setBanner] = useState<Banner | null>(null);
  const lastIdRef = useRef(0);

  const showBanner = useCallback<ShowBanner>((tone, message, options) => {
    lastIdRef.current += 1;
    setBanner({ id: lastIdRef.current, tone, message, ...options });
  }, []);
  const dismissBanner = useCallback(() => setBanner(null), []);

  useEffect(() => {
    const autoDismissMs = resolveBannerAutoDismissMs(banner);
    if (!banner || autoDismissMs === null) return;
    const timeoutId = window.setTimeout(() => {
      setBanner((current) => (current?.id === banner.id ? null : current));
    }, autoDismissMs);
    return () => window.clearTimeout(timeoutId);
  }, [banner]);

  return { banner, showBanner, dismissBanner };
}
