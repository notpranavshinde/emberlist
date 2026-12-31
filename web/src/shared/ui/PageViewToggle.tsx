export function PageViewToggle({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex rounded-full border border-[#DED4CA] bg-[var(--app-surface-soft)] p-1 shadow-sm"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition sm:text-sm ${
              active
                ? "bg-[var(--app-surface)] text-[#B64B28] shadow-sm"
                : "text-[#74685F] hover:text-[#2D2926]"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
