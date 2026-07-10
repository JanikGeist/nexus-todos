import { formatReminder } from "../../src/scheduler/reminder-format";

const now = new Date("2026-07-06T06:00:00Z");
const today = new Date("2026-07-06T00:00:00Z");
const daysAgo = (n: number) => new Date(Date.UTC(2026, 6, 6 - n)); // 2026-07-06 minus n days

describe("formatReminder", () => {
  it("splits the title when both due-today and overdue exist", () => {
    const { title, dueToday, overdue } = formatReminder(
      [
        { title: "A", dueDate: today, priority: 2 },
        { title: "B", dueDate: daysAgo(3), priority: 2 },
      ],
      now,
    );
    expect(title).toBe("1 due today · 1 overdue");
    expect(dueToday).toBe(1);
    expect(overdue).toBe(1);
  });

  it("pluralizes the due-today-only title", () => {
    expect(
      formatReminder(
        [
          { title: "A", dueDate: today, priority: 2 },
          { title: "B", dueDate: today, priority: 2 },
        ],
        now,
      ).title,
    ).toBe("2 todos due today");
  });

  it("uses the overdue-only title with singular form", () => {
    expect(
      formatReminder([{ title: "A", dueDate: daysAgo(2), priority: 2 }], now)
        .title,
    ).toBe("1 todo overdue");
  });

  it("annotates overdue lines with their age", () => {
    const { body } = formatReminder(
      [{ title: "Submit report", dueDate: daysAgo(3), priority: 2 }],
      now,
    );
    expect(body).toContain("Overdue:");
    expect(body).toContain("• Submit report (3d overdue)");
  });

  it("caps the list at 8 lines with a footer for the rest", () => {
    const todos = Array.from({ length: 11 }, (_, i) => ({
      title: `T${i}`,
      dueDate: today,
      priority: 2,
    }));
    const { body } = formatReminder(todos, now);
    const bulletLines = body.split("\n").filter((l) => l.startsWith("• "));
    expect(bulletLines).toHaveLength(8);
    expect(body).toContain("…and 3 more");
  });
});
