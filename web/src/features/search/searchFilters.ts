import type { SearchFilter } from "../../lib/workspace";

export const SEARCH_FILTERS: Array<{ label: string; value: SearchFilter }> = [
  { label: "All", value: "ALL" },
  { label: "Overdue", value: "OVERDUE" },
  { label: "Today", value: "TODAY" },
  { label: "This week", value: "THIS_WEEK" },
  { label: "High priority", value: "HIGH_PRIORITY" },
  { label: "Inbox", value: "INBOX" },
  { label: "No due", value: "NO_DUE" },
  { label: "Has deadline", value: "HAS_DEADLINE" },
  { label: "Recurring", value: "RECURRING" },
  { label: "Has reminder", value: "HAS_REMINDER" },
  { label: "Archived", value: "ARCHIVED" },
];
