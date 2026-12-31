import type { ReactNode } from "react";

export function TaskGroupGrid({ children }: { children: ReactNode }) {
  return (
    <div
      className="grid items-start gap-4 2xl:gap-6"
      style={{
        gridTemplateColumns:
          "repeat(auto-fit, minmax(min(100%, 500px), 1fr))",
      }}
    >
      {children}
    </div>
  );
}
