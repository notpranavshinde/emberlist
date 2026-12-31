import { useState } from "react";

export type QuickAddMenu = "priority" | "project";

type QuickAddPanels = {
  openMenu: QuickAddMenu | null;
  projectQuery: string;
  showDueDialog: boolean;
  showReminders: boolean;
  showAdvanced: boolean;
  showBulkChoices: boolean;
};

const CLOSED_PANELS: QuickAddPanels = {
  openMenu: null,
  projectQuery: "",
  showDueDialog: false,
  showReminders: false,
  showAdvanced: false,
  showBulkChoices: false,
};

export type QuickAddPanelState = ReturnType<typeof useQuickAddPanels>;

export function useQuickAddPanels() {
  const [panels, setPanels] = useState(CLOSED_PANELS);

  return {
    ...panels,
    update: (patch: Partial<QuickAddPanels>) =>
      setPanels((current) => ({ ...current, ...patch })),
    toggleMenu: (menu: QuickAddMenu) =>
      setPanels((current) => ({
        ...current,
        openMenu: current.openMenu === menu ? null : menu,
      })),
    closeMenu: (menu: QuickAddMenu) =>
      setPanels((current) =>
        current.openMenu === menu ? { ...current, openMenu: null } : current,
      ),
    closeAll: () => setPanels(CLOSED_PANELS),
  };
}
