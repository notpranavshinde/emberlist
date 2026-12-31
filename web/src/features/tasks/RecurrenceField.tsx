import {
  getRecurrencePreset,
  type RecurrencePreset,
  getRuleForRecurrencePreset,
} from "../../lib/taskEditing";

export function RecurrenceField({
  label,
  value,
  onChange,
  description,
  autoLabel,
  onReset,
}: {
  label: string;
  value: string | null;
  onChange: (rule: string | null) => void;
  description?: string;
  autoLabel?: string;
  onReset?: () => void;
}) {
  const preset = getRecurrencePreset(value);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-[#1E2D2F]">{label}</span>
        {onReset ? (
          <button
            type="button"
            onClick={onReset}
            className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
          >
            Use parser
          </button>
        ) : null}
      </div>
      {autoLabel ? <p className="text-xs text-[#8A8076]">{autoLabel}</p> : null}
      <select
        value={preset}
        onChange={(event) => {
          const nextPreset = event.target.value as RecurrencePreset;
          if (nextPreset === "NONE") {
            onChange(null);
            return;
          }
          if (nextPreset === "CUSTOM") {
            onChange(preset === "CUSTOM" && value ? value : "FREQ=DAILY");
            return;
          }
          onChange(getRuleForRecurrencePreset(nextPreset));
        }}
        className="w-full rounded-[18px] border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-3 text-sm outline-none transition focus:border-[#EE6A3C]"
      >
        <option value="NONE">Does not repeat</option>
        <option value="DAILY">Every day</option>
        <option value="WEEKDAYS">Weekdays</option>
        <option value="WEEKLY">Every week</option>
        <option value="MONTHLY">Every month</option>
        <option value="YEARLY">Every year</option>
        <option value="CUSTOM">Custom rule</option>
      </select>
      {preset === "CUSTOM" ? (
        <input
          value={value ?? ""}
          onChange={(event) => onChange(event.target.value.trim() || null)}
          placeholder="FREQ=WEEKLY;INTERVAL=2"
          className="w-full rounded-[18px] border border-[#E1D5CA] bg-[var(--app-surface)] px-4 py-3 text-sm outline-none transition focus:border-[#EE6A3C]"
        />
      ) : null}
      {description ? (
        <p className="text-xs text-[#8A8076]">{description}</p>
      ) : null}
    </div>
  );
}
