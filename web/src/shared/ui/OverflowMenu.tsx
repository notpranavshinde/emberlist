import { useState, useRef, useEffect } from "react";
import { MoreHorizontal } from "lucide-react";

export function OverflowMenu({
  label,
  items,
  compact = false,
}: {
  label: string;
  compact?: boolean;
  items: Array<{
    label: string;
    onSelect: () => void;
    tone?: "default" | "destructive";
  }>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [openDirection, setOpenDirection] = useState<"down" | "up">("down");
  const [horizontalAlign, setHorizontalAlign] = useState<"left" | "right">(
    "right",
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  function updateMenuPosition() {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estimatedMenuHeight = items.length * 42 + 18;
    const estimatedMenuWidth = 220;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const spaceRight = window.innerWidth - rect.left;
    const spaceLeft = rect.right;
    setOpenDirection(
      spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow
        ? "up"
        : "down",
    );
    setHorizontalAlign(
      spaceRight < estimatedMenuWidth && spaceLeft > spaceRight
        ? "right"
        : "left",
    );
  }

  function stopTriggerEvent(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
  }

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current?.contains(event.target as Node | null)) return;
      setIsOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setIsOpen(false);
    };

    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, items.length]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        data-task-row-menu-trigger="true"
        onMouseDown={stopTriggerEvent}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setIsOpen((current) => {
            const next = !current;
            if (!current && next) {
              updateMenuPosition();
            }
            return next;
          });
        }}
        className={`flex items-center justify-center rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] text-[#6D5C50] transition hover:bg-[var(--app-surface-soft)] ${compact ? "h-8 w-8" : "h-10 w-10"}`}
      >
        <MoreHorizontal size={16} />
      </button>
      {isOpen ? (
        <div
          data-overlay-dialog="true"
          className={`absolute z-20 max-h-[min(320px,calc(100vh-32px))] min-w-[220px] max-w-[min(280px,calc(100vw-24px))] overflow-y-auto rounded-[18px] border border-[#E1D5CA] bg-[var(--app-surface)] p-1.5 shadow-xl ${
            horizontalAlign === "right" ? "right-0" : "left-0"
          } ${openDirection === "up" ? "bottom-full mb-2" : "top-full mt-2"}`}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              onMouseDown={stopTriggerEvent}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setIsOpen(false);
                item.onSelect();
              }}
              className={`flex w-full items-center rounded-[14px] px-3 py-2.5 text-left text-sm font-medium transition ${
                item.tone === "destructive"
                  ? "text-[#B64B28] hover:bg-[#FFF1EB]"
                  : "text-[#1E2D2F] hover:bg-[var(--app-surface-soft)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
