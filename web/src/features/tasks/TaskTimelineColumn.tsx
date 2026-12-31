import type { ReactNode } from "react";

export function TaskTimelineColumn({ children }: { children: ReactNode }) {
  return <div className="w-full space-y-4">{children}</div>;
}
