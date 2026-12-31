export function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-[18px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-3">
      <span className="text-sm font-medium text-[#6D5C50]">{label}</span>
      <span className="text-sm font-semibold text-[#1E2D2F]">{value}</span>
    </div>
  );
}
