import { type IsoDay, isIsoDay } from "./clocks";

/**
 * The group a task falls in on the Tools page (A21): pure, from the task's own facts and today's date as a plain day in the
 * company's time zone. No clock and no time zone is read here. A task with no due date is never overdue, today or later: it is
 * its own group, and a done task is "done" whatever its due date.
 */
export type TaskGroup = "overdue" | "today" | "later" | "done" | "no-date";

export const TASK_GROUPS: readonly TaskGroup[] = ["overdue", "today", "later", "no-date", "done"];

export interface TaskFacts {
  /** The due day, YYYY-MM-DD, or null when the task has none (never a zero date). */
  due: IsoDay | null;
  done: boolean;
}

export function taskGroup(task: TaskFacts, today: IsoDay): TaskGroup {
  if (!isIsoDay(today)) throw new RangeError(`Not a day: "${String(today)}"`);
  if (task.done) return "done";
  if (task.due === null) return "no-date";
  if (!isIsoDay(task.due)) throw new RangeError(`Not a day: "${String(task.due)}"`);
  // ISO days compare as text in calendar order.
  return task.due < today ? "overdue" : task.due === today ? "today" : "later";
}
