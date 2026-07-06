/**
 * Converts a "YYYY-MM-DD" day string to a UTC-midnight Date, matching the
 * semantics of Prisma `@db.Date` columns (which store a date with no time zone
 * and are read back as UTC midnight).
 */
export function toDateOnly(day: string): Date {
  const d = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) {
    // Defense-in-depth: DTO validation (@IsDateOnly) should already have
    // rejected anything that isn't strict YYYY-MM-DD before we get here.
    throw new RangeError(`Invalid date-only value: ${day}`);
  }
  return d;
}

/** Today as a UTC-midnight Date. */
export function todayUtc(now: Date = new Date()): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

/** Adds a whole number of days to a UTC-midnight Date, returning a new Date. */
export function addDays(date: Date, days: number): Date {
  const d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/** Formats a Date as "YYYY-MM-DD" in UTC. */
export function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
