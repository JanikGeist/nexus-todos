/** Serializes weekdays to a sorted CSV string for storage; null when empty. */
export function encodeWeekdays(days: number[] | undefined): string | null {
  if (!days || days.length === 0) return null;
  return [...new Set(days)].sort((a, b) => a - b).join(",");
}

/** Parses the stored CSV weekday string back into a number array. */
export function decodeWeekdays(csv: string | null): number[] {
  if (!csv) return [];
  return csv
    .split(",")
    .map((s) => Number.parseInt(s, 10))
    .filter((n) => Number.isInteger(n));
}
