/** Id of a priority definition (lib/priority.ts): a built-in key such as "red", or one the user made. */
export type Priority = string;
export type Status = "todo" | "doing";

export type RepeatEnd =
  | { type: "never" }
  | { type: "date"; date: string }
  | { type: "count"; count: number };

export interface Repeat {
  unit: "day" | "week" | "month" | "year";
  /** every N units (1 = every day/week/...) */
  interval: number;
  /** unit=week: 0=Sunday..6=Saturday. Empty/undefined = same weekday as the due date. */
  weekdays?: number[];
  /** unit=month: 'date' = same day of month, 'nth' = Nth weekday, 'last' = last day of month */
  monthMode?: "date" | "nth" | "last";
  dayOfMonth?: number;
  /** monthMode=nth: 1..4 or -1 (last) */
  nth?: number;
  nthWeekday?: number;
  end?: RepeatEnd;
  /**
   * Set while an unfinished occurrence has been carried to a later day (see lib/rollover.ts): the day it was really scheduled for.
   * The next occurrence is worked out from it, so the rhythm never moves. Cleared when the task is ticked off or its date is changed by hand.
   */
  anchor?: string;
}

export interface Space {
  id: string;
  name: string;
  color: string;
  sort: number;
  note: string;
  updated_at: number;
  deleted: boolean;
}

/** One line of the checklist inside a task. */
export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export interface Task {
  id: string;
  space_id: string;
  title: string;
  /** any number of priorities; empty = none. Order of the list does not matter. */
  priorities: Priority[];
  /** legacy single priority, kept on the server for older app versions. The client strips it. */
  priority?: string;
  status: Status;
  done: boolean;
  done_at: number | null;
  /** YYYY-MM-DD, or null = no due date */
  due_date: string | null;
  note: string;
  /** the checklist of small steps inside the task, in the order shown */
  subtasks: Subtask[];
  labels: string[];
  repeat: Repeat | null;
  /** how many occurrences of a recurring task were completed so far */
  repeat_count: number;
  sort: number;
  created_at: number;
  updated_at: number;
  deleted: boolean;
}

export interface Attachment {
  id: string;
  /** The id of the task, or of the note, it belongs to. */
  task_id: string;
  mime: string;
  /** File name of a document (notes); photos have none. */
  name?: string;
  size: number;
  created_at: number;
  updated_at: number;
  deleted: boolean;
}

/** One note. A space (or the dashboard, `space_id` = "dashboard") can have any number; its title is the first line of `text`. */
export interface Note {
  id: string;
  space_id: string;
  text: string;
  created_at: number;
  updated_at: number;
  deleted: boolean;
  /** Hand-made position (1 = top). 0 or missing: not placed by hand yet, so it sits above the placed ones, newest edit first. */
  sort?: number;
}

export interface Setting {
  key: string;
  value: unknown;
  updated_at: number;
}

export type TableName = "spaces" | "tasks" | "attachments" | "notes" | "settings";

export interface SyncPayload {
  spaces?: Space[];
  tasks?: Task[];
  attachments?: Attachment[];
  notes?: Note[];
  settings?: Setting[];
}
