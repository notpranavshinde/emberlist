import { X } from "lucide-react";
import { bannerClasses, type Banner } from "./banner";

export function BannerBar({
  banner,
  isRunning,
  onAction,
  onSecondaryAction,
  onDismiss,
}: {
  banner: Banner;
  isRunning: boolean;
  onAction: () => void;
  onSecondaryAction: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      className={`mx-auto mb-3 flex w-full max-w-[850px] items-start justify-between gap-3 rounded-lg px-4 py-3 text-sm ${bannerClasses(banner.tone)}`}
    >
      <p>{banner.message}</p>
      <div className="flex items-center gap-2">
        {banner.actionLabel && banner.onAction ? (
          <button
            type="button"
            onClick={onAction}
            disabled={isRunning}
            className="rounded-md border border-black/10 bg-[var(--app-surface)]/70 px-3 py-1 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRunning ? `${banner.actionLabel}...` : banner.actionLabel}
          </button>
        ) : null}
        {banner.secondaryActionLabel && banner.onSecondaryAction ? (
          <button
            type="button"
            onClick={onSecondaryAction}
            disabled={isRunning}
            className="rounded-md border border-black/10 bg-[var(--app-surface)]/50 px-3 py-1 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {banner.secondaryActionLabel}
          </button>
        ) : null}
        <button
          onClick={onDismiss}
          className="rounded-lg p-1 transition hover:bg-black/5"
          aria-label="Dismiss status message"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
