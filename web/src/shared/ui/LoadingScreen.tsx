export function LoadingScreen({ label }: { label: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--app-shell-bg)] px-6">
      <div className="rounded-[28px] border border-[#E1D5CA] bg-[var(--app-surface)] px-6 py-5 text-sm font-medium text-[#6D5C50] shadow-sm">
        {label}
      </div>
    </div>
  );
}
