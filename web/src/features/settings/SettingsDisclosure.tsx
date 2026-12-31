import { type ReactNode, useState } from "react";
import { ChevronDown } from "lucide-react";

export function SettingsDisclosure({
  title,
  description,
  defaultOpen = false,
  children,
}: {
  title: string;
  description: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <section className="rounded-[28px] border border-[#E1D5CA] bg-[var(--app-surface)] p-5 shadow-sm">
      <button
        type="button"
        onClick={() => setIsOpen((value) => !value)}
        className="flex w-full items-start justify-between gap-4 text-left"
        aria-expanded={isOpen}
      >
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[#9F7B63]">
            {title}
          </p>
          <p className="mt-2 text-sm leading-6 text-[#6D5C50]">{description}</p>
        </div>
        <ChevronDown
          size={18}
          className={`mt-1 shrink-0 text-[#9F7B63] transition-transform ${isOpen ? "rotate-180" : ""}`}
        />
      </button>
      {isOpen ? <div className="mt-4 space-y-4">{children}</div> : null}
    </section>
  );
}
