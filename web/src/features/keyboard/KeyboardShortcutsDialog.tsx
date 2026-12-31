import { ChoiceDialog } from "../../shared/ui/ChoiceDialog";
import { shortcutSections } from "../../lib/webShortcuts";

export function KeyboardShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <ChoiceDialog
      title="Keyboard shortcuts"
      description="These are the shortcuts currently supported in the web app."
      onClose={onClose}
    >
      <div className="space-y-5">
        {shortcutSections.map((section) => (
          <section key={section.title}>
            <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[#9F7B63]">
              {section.title}
            </p>
            <div className="mt-3 space-y-2">
              {section.items.map((item) => (
                <div
                  key={`${section.title}-${item.keys}`}
                  className="flex items-start justify-between gap-4 rounded-[16px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-3"
                >
                  <span className="text-sm font-semibold text-[#1E2D2F]">
                    {item.keys}
                  </span>
                  <span className="text-sm text-right text-[#6D5C50]">
                    {item.description}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </ChoiceDialog>
  );
}
