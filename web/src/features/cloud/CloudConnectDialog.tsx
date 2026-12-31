import { ChoiceDialog } from "../../shared/ui/ChoiceDialog";

export function CloudConnectDialog({
  onClose,
  onConnect,
}: {
  onClose: () => void;
  onConnect: () => void;
}) {
  return (
    <ChoiceDialog
      title="Sign in to sync"
      description="Emberlist will switch to Google sign-in in this tab and then return you here."
      onClose={onClose}
      dialogClassName="max-w-2xl"
    >
      <div className="space-y-4">
        <p className="rounded-[22px] border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-5 py-4 text-sm leading-6 text-[#6D5C50]">
          Google confirms who you are using your name and email address. Your
          tasks are stored in Emberlist&apos;s hosted database.
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onConnect}
            data-dialog-autofocus="true"
            className="rounded-full bg-[#dc4c3e] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#c84335]"
          >
            Continue to Google
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-5 py-2.5 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]"
          >
            Not now
          </button>
        </div>
      </div>
    </ChoiceDialog>
  );
}
