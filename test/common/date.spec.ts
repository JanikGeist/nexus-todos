import { berlinDayEnd, berlinDayStart } from "../../src/common/date";

describe("Europe/Berlin day bounds", () => {
  it.each([
    // winter (CET, +01:00)
    ["2026-12-31", "2026-12-30T23:00:00.000Z", "2026-12-31T23:00:00.000Z"],
    // summer (CEST, +02:00)
    ["2026-07-06", "2026-07-05T22:00:00.000Z", "2026-07-06T22:00:00.000Z"],
    // the day the clocks go forward (23 hours long)
    ["2026-03-29", "2026-03-28T23:00:00.000Z", "2026-03-29T22:00:00.000Z"],
    // the day they go back (25 hours long)
    ["2026-10-25", "2026-10-24T22:00:00.000Z", "2026-10-25T23:00:00.000Z"],
    // the day before and after, to see the seams meet
    ["2026-03-28", "2026-03-27T23:00:00.000Z", "2026-03-28T23:00:00.000Z"],
    ["2026-03-30", "2026-03-29T22:00:00.000Z", "2026-03-30T22:00:00.000Z"],
  ])("%s begins at %s and ends at %s", (day, start, end) => {
    expect(berlinDayStart(day).toISOString()).toBe(start);
    expect(berlinDayEnd(day).toISOString()).toBe(end);
  });

  it("puts 23:30 UTC on New Year's Eve into the next Berlin day", () => {
    const at = new Date("2026-12-31T23:30:00Z").getTime();
    expect(at).toBeGreaterThanOrEqual(berlinDayStart("2027-01-01").getTime());
    expect(at).toBeLessThan(berlinDayEnd("2027-01-01").getTime());
    expect(at).toBeGreaterThanOrEqual(berlinDayEnd("2026-12-31").getTime());
  });
});
