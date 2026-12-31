import { type CloudStatusTone, statusPillClasses } from "./cloudStatus";

export function StatusPill({ label, tone }: { label: string; tone: CloudStatusTone }) {
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusPillClasses(tone)}`}
    >
      {label}
    </span>
  );
}
