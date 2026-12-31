import type { Priority } from "../../types/sync";

export function priorityCircleClasses(priority: Priority): string {
  switch (priority) {
    case "P1":
      return "border-[#d1453b] hover:text-[#d1453b] hover:border-[#d1453b]";
    case "P2":
      return "border-[#d97706] hover:text-[#d97706] hover:border-[#d97706]";
    case "P3":
      return "border-[#2563eb] hover:text-[#2563eb] hover:border-[#2563eb]";
    case "P4":
    default:
      return "border-[#c9c3bd] hover:text-[#c9c3bd] hover:border-[#a79f97]";
  }
}
