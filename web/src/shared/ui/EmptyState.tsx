export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-[28px] border border-dashed border-[#D9CABC] bg-[var(--app-surface)] px-6 py-10 text-center shadow-sm">
      <p className="text-lg font-semibold text-[#1E2D2F]">{title}</p>
      <p className="mt-2 text-sm leading-6 text-[#6D5C50]">{description}</p>
    </div>
  );
}
