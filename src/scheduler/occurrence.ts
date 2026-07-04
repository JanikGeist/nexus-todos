import { addDays } from "../common/date";

export type Frequency = "DAILY" | "WEEKLY" | "MONTHLY";

export interface RecurrenceRule {
  frequency: Frequency;
  interval: number;
  /** Weekdays 0=Sunday … 6=Saturday. Used by WEEKLY. */
  byWeekday: number[];
  /** Day of month 1-31. Used by MONTHLY. */
  dayOfMonth: number | null;
  /** UTC-midnight start date (inclusive). */
  startDate: Date;
  /** UTC-midnight end date (inclusive), or null for open-ended. */
  endDate: Date | null;
}

/** Whole days from `a` to `b` (both UTC-midnight). */
function diffDays(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** UTC-midnight Sunday of the week containing `d`. */
function weekAnchor(d: Date): Date {
  return addDays(d, -d.getUTCDay());
}

/** Whole months from `a` to `b`. */
function diffMonths(a: Date, b: Date): number {
  return (
    (b.getUTCFullYear() - a.getUTCFullYear()) * 12 +
    (b.getUTCMonth() - a.getUTCMonth())
  );
}

function matchesRule(rule: RecurrenceRule, day: Date): boolean {
  if (day < rule.startDate) return false;
  if (rule.endDate && day > rule.endDate) return false;

  switch (rule.frequency) {
    case "DAILY":
      return diffDays(rule.startDate, day) % rule.interval === 0;

    case "WEEKLY": {
      if (!rule.byWeekday.includes(day.getUTCDay())) return false;
      const weekDelta =
        diffDays(weekAnchor(rule.startDate), weekAnchor(day)) / 7;
      return weekDelta % rule.interval === 0;
    }

    case "MONTHLY": {
      if (rule.dayOfMonth === null) return false;
      if (day.getUTCDate() !== rule.dayOfMonth) return false;
      return diffMonths(rule.startDate, day) % rule.interval === 0;
    }
  }
}

/**
 * Returns the occurrence dates (UTC midnight) that fall within
 * [rangeStart, rangeEnd] inclusive. Iterates day by day, so the caller must
 * keep the range bounded (the materializer uses a small rolling window).
 */
export function computeOccurrences(
  rule: RecurrenceRule,
  rangeStart: Date,
  rangeEnd: Date,
): Date[] {
  const out: Date[] = [];
  for (let day = rangeStart; day <= rangeEnd; day = addDays(day, 1)) {
    if (matchesRule(rule, day)) out.push(day);
  }
  return out;
}
