import {
  type ReactNode,
  useRef,
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useLayoutEffect,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export function ChoiceDialog({
  title,
  description,
  children,
  footer,
  onClose,
  dialogClassName,
  childrenClassName,
  anchorRect,
}: {
  title: string;
  description: string;
  children?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  dialogClassName?: string;
  childrenClassName?: string;
  anchorRect?: DOMRect | null;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  function stopDialogEvent(event: ReactMouseEvent<HTMLDivElement>) {
    event.stopPropagation();
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const preferredTarget = dialog.querySelector<HTMLElement>(
      '[data-dialog-autofocus="true"]',
    );
    if (preferredTarget) {
      preferredTarget.focus();
      return;
    }
    const fallbackTarget = dialog.querySelector<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    );
    fallbackTarget?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!anchorRect) return;

    const dialog = dialogRef.current;
    if (!dialog) return;

    const positionDialog = () => {
      const viewportMargin = 16;
      const anchorGap = 8;
      const left = Math.min(
        Math.max(anchorRect.left, viewportMargin),
        Math.max(
          viewportMargin,
          window.innerWidth - dialog.offsetWidth - viewportMargin,
        ),
      );
      const top = Math.min(
        Math.max(anchorRect.bottom + anchorGap, viewportMargin),
        Math.max(
          viewportMargin,
          window.innerHeight - dialog.offsetHeight - viewportMargin,
        ),
      );

      dialog.style.left = `${left}px`;
      dialog.style.top = `${top}px`;
      dialog.style.visibility = "visible";
    };

    positionDialog();
    window.addEventListener("resize", positionDialog);
    return () => window.removeEventListener("resize", positionDialog);
  }, [anchorRect]);

  return createPortal(
    <div
      data-overlay-dialog="true"
      onMouseDown={stopDialogEvent}
      onClick={stopDialogEvent}
      className={`fixed inset-0 z-40 flex items-center justify-center bg-[#241b17]/35 px-4 py-6 ${anchorRect ? "items-start justify-start !bg-transparent" : ""}`}
    >
      <div
        ref={dialogRef}
        onMouseDown={stopDialogEvent}
        onClick={stopDialogEvent}
        style={
          anchorRect
            ? {
                position: "fixed",
                top: 16,
                left: 16,
                width: "calc(100vw - 32px)",
                maxHeight: "min(82vh, 760px)",
                visibility: "hidden",
              }
            : undefined
        }
        className={`flex max-h-[min(82vh,760px)] w-full ${dialogClassName ?? "max-w-lg"} flex-col overflow-hidden rounded-xl border border-[#E1D5CA] bg-[var(--app-surface)] p-4 shadow-xl`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-[#1E2D2F]">{title}</h3>
            <p className="mt-1 text-sm leading-6 text-[#6D5C50]">
              {description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-2 text-[#6D5C50] transition hover:bg-[var(--app-surface-soft)]"
          >
            <X size={16} />
          </button>
        </div>
        {children ? (
          <div
            className={`mt-4 overflow-y-auto pr-1 ${childrenClassName ?? ""}`}
          >
            {children}
          </div>
        ) : null}
        {footer ? <div className="mt-4 shrink-0">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
