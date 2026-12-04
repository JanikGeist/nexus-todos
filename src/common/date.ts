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

const BERLIN = "Europe/Berlin";
const berlinParts = new Intl.DateTimeFormat("en-US", {
  timeZone: BERLIN,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

/** Europe/Berlin's offset from UTC at `instant`, in milliseconds. */
function berlinOffsetMs(instant: Date): number {
  const p = Object.fromEntries(
    berlinParts
      .formatToParts(instant)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<string, number>;
  const asUtc = Date.UTC(
    p["year"]!,
    p["month"]! - 1,
    p["day"]!,
    p["hour"]!,
    p["minute"]!,
    p["second"]!,
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * The instant a Europe/Berlin calendar day ("YYYY-MM-DD") begins. The clocks
 * change at 01:00 UTC, never between local midnight and the UTC midnight this
 * starts from, so the offset at that UTC midnight is the one in force at
 * Berlin's midnight.
 */
export function berlinDayStart(day: string): Date {
  const utcMidnight = toDateOnly(day);
  return new Date(utcMidnight.getTime() - berlinOffsetMs(utcMidnight));
}

/** The first instant after a Europe/Berlin calendar day (the next day's start). */
export function berlinDayEnd(day: string): Date {
  return berlinDayStart(formatDay(addDays(toDateOnly(day), 1)));
}
