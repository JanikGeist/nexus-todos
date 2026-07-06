import { isDateOnly } from "../../src/common/is-date-only.decorator";

describe("isDateOnly", () => {
  it.each(["2026-07-06", "2000-01-01", "2026-12-31", "2024-02-29"])(
    "accepts the strict date %s",
    (value) => {
      expect(isDateOnly(value)).toBe(true);
    },
  );

  it.each([
    "2026-07-06T12:30:00Z", // full ISO datetime — the bug this guards
    "2026-07-06T00:00:00.000Z",
    "2026-7-6", // not zero-padded
    "2026-02-31", // impossible calendar date
    "2026-13-01", // invalid month
    "2025-02-29", // not a leap year
    "not-a-date",
    "",
  ])("rejects %s", (value) => {
    expect(isDateOnly(value)).toBe(false);
  });

  it("rejects non-string values", () => {
    expect(isDateOnly(20260706 as unknown)).toBe(false);
    expect(isDateOnly(null)).toBe(false);
    expect(isDateOnly(undefined)).toBe(false);
  });
});
