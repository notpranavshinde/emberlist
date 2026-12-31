import type { ComponentType, CSSProperties } from "react";
import { NavLink } from "react-router";

export function RailLink({
  to,
  icon: Icon,
  label,
  compact = false,
  count,
  tint,
  collapsed = false,
}: {
  to: string;
  icon: ComponentType<{
    size?: number;
    className?: string;
    style?: CSSProperties;
  }>;
  label: string;
  compact?: boolean;
  count?: number;
  tint?: string;
  collapsed?: boolean;
}) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `flex items-center rounded-[10px] px-3 py-2 text-sm transition ${
          isActive
            ? "bg-[#fbe3d8] font-semibold text-[#a93120]"
            : "text-[#4f4a45] hover:bg-[#f7f3ef]"
        } ${compact ? "py-1.5" : ""} ${collapsed ? "h-10 justify-center px-0 py-0" : "gap-3"}`
      }
      title={collapsed ? label : undefined}
    >
      <Icon
        size={16}
        className={tint ? "" : undefined}
        style={tint ? { color: tint } : undefined}
      />
      <span className={`truncate ${collapsed ? "hidden" : ""}`}>{label}</span>
      {typeof count === "number" && !collapsed ? (
        <span className="ml-auto text-xs tabular-nums text-[#716761]">{count}</span>
      ) : null}
    </NavLink>
  );
}

export function BottomLink({
  to,
  icon: Icon,
  label,
}: {
  to: string;
  icon: ComponentType<{ size?: number; className?: string }>;
  label: string;
}) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `flex flex-col items-center justify-center gap-1 rounded-[18px] px-2 py-2 text-[11px] font-semibold transition ${
          isActive ? "bg-[#fbe3d8] text-[#a93120]" : "text-[#695d56]"
        }`
      }
    >
      <Icon size={18} />
      <span>{label}</span>
    </NavLink>
  );
}
