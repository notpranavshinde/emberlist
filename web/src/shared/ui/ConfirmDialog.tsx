import { ChoiceDialog } from "./ChoiceDialog";

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onClose,
  onConfirm,
  tone = "primary",
  disabled = false,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: () => void;
  tone?: "primary" | "destructive";
  disabled?: boolean;
}) {
  return (
    <ChoiceDialog
      title={title}
      description={description}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] px-4 py-2 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={onConfirm}
            className={`rounded-full px-4 py-2 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-70 ${
              tone === "destructive"
                ? "bg-[#B64B28] hover:bg-[#9e4122]"
                : "bg-[#EE6A3C] hover:bg-[#d75e33]"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      }
    />
  );
}
