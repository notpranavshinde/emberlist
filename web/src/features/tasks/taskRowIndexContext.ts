import { createContext } from "react";
import { buildTaskRowIndex } from "../../lib/taskRowIndex";

export const TaskRowIndexContext = createContext(
  buildTaskRowIndex({ projects: [], sections: [], reminders: [] }),
);
