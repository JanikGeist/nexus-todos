import { todayUtc } from "../common/date";

/** Minimal shape the reminder formatter needs from a due/overdue todo row. */
export interface ReminderTodo {
  title: string;
  dueDate: Date;
  priority: number;
}

/** Max number of todo lines listed in the body before collapsing into a footer. */
const MAX_LINES = 8;

export interface ReminderContent {
  title: string;
  body: string;
  dueToday: number;
  overdue: number;
}

/** Whole days `dueDate` sits before today (>= 1 for overdue rows). */
function daysOverdue(dueDate: Date, today: Date): number {
  return Math.round((today.getTime() - dueDate.getTime()) / 86_400_000);
}

/**
 * Builds the morning reminder title + multi-line body from a user's open todos
 * that are due today or earlier. The title splits the due-today and overdue
 * counts; the body itemizes the todos (overdue lines annotated with their age),
 * capped at MAX_LINES with an "…and N more" footer.
 */
export function formatReminder(
  todos: ReminderTodo[],
  now: Date = new Date(),
): ReminderContent {
  const today = todayUtc(now);
  const overdueTodos = todos.filter(
    (t) => t.dueDate.getTime() < today.getTime(),
  );
  const dueTodayTodos = todos.filter(
    (t) => t.dueDate.getTime() === today.getTime(),
  );

  const overdue = overdueTodos.length;
  const dueToday = dueTodayTodos.length;

  const title = buildTitle(dueToday, overdue);

  const sections: string[] = [];
  let remaining = MAX_LINES;

  if (overdue > 0) {
    const lines = overdueTodos
      .slice(0, remaining)
      .map((t) => `• ${t.title} (${daysOverdue(t.dueDate, today)}d overdue)`);
    remaining -= lines.length;
    sections.push(["Overdue:", ...lines].join("\n"));
  }

  if (dueToday > 0 && remaining > 0) {
    const lines = dueTodayTodos.slice(0, remaining).map((t) => `• ${t.title}`);
    sections.push(["Today:", ...lines].join("\n"));
  }

  const hidden = overdue + dueToday - Math.min(overdue + dueToday, MAX_LINES);

  let body = sections.join("\n\n");
  if (hidden > 0) body += `\n\n…and ${hidden} more`;

  return { title, body, dueToday, overdue };
}

function buildTitle(dueToday: number, overdue: number): string {
  if (dueToday > 0 && overdue > 0) {
    return `${dueToday} due today · ${overdue} overdue`;
  }
  if (dueToday > 0) {
    return `${dueToday} todo${dueToday === 1 ? "" : "s"} due today`;
  }
  return `${overdue} todo${overdue === 1 ? "" : "s"} overdue`;
}
