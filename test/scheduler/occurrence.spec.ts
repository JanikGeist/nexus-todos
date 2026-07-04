import {
  computeOccurrences,
  type RecurrenceRule,
} from "../../src/scheduler/occurrence";
import { formatDay, toDateOnly } from "../../src/common/date";

function run(
  rule: Partial<RecurrenceRule> &
    Pick<RecurrenceRule, "frequency" | "startDate">,
  from: string,
  to: string,
): string[] {
  const full: RecurrenceRule = {
    interval: 1,
    byWeekday: [],
    dayOfMonth: null,
    endDate: null,
    ...rule,
  };
  return computeOccurrences(full, toDateOnly(from), toDateOnly(to)).map(
    formatDay,
  );
}

describe("computeOccurrences", () => {
  describe("DAILY", () => {
    it("returns every day when interval is 1", () => {
      expect(
        run(
          { frequency: "DAILY", startDate: toDateOnly("2026-07-01") },
          "2026-07-01",
          "2026-07-05",
        ),
      ).toEqual([
        "2026-07-01",
        "2026-07-02",
        "2026-07-03",
        "2026-07-04",
        "2026-07-05",
      ]);
    });

    it("skips days according to interval", () => {
      expect(
        run(
          {
            frequency: "DAILY",
            interval: 2,
            startDate: toDateOnly("2026-07-01"),
          },
          "2026-07-01",
          "2026-07-05",
        ),
      ).toEqual(["2026-07-01", "2026-07-03", "2026-07-05"]);
    });

    it("never returns dates before startDate", () => {
      expect(
        run(
          { frequency: "DAILY", startDate: toDateOnly("2026-07-03") },
          "2026-07-01",
          "2026-07-04",
        ),
      ).toEqual(["2026-07-03", "2026-07-04"]);
    });

    it("respects endDate", () => {
      expect(
        run(
          {
            frequency: "DAILY",
            startDate: toDateOnly("2026-07-01"),
            endDate: toDateOnly("2026-07-02"),
          },
          "2026-07-01",
          "2026-07-05",
        ),
      ).toEqual(["2026-07-01", "2026-07-02"]);
    });
  });

  describe("WEEKLY", () => {
    it("returns only the configured weekdays (Mon/Wed/Fri)", () => {
      // byWeekday 1=Mon, 3=Wed, 5=Fri
      expect(
        run(
          {
            frequency: "WEEKLY",
            byWeekday: [1, 3, 5],
            startDate: toDateOnly("2026-07-06"),
          },
          "2026-07-06",
          "2026-07-12",
        ),
      ).toEqual(["2026-07-06", "2026-07-08", "2026-07-10"]);
    });

    it("honors a two-week interval", () => {
      // Mondays: 07-06 (week 0), 07-13 (week 1, skipped), 07-20 (week 2)
      expect(
        run(
          {
            frequency: "WEEKLY",
            interval: 2,
            byWeekday: [1],
            startDate: toDateOnly("2026-07-06"),
          },
          "2026-07-06",
          "2026-07-21",
        ),
      ).toEqual(["2026-07-06", "2026-07-20"]);
    });
  });

  describe("MONTHLY", () => {
    it("returns the configured day each month", () => {
      expect(
        run(
          {
            frequency: "MONTHLY",
            dayOfMonth: 15,
            startDate: toDateOnly("2026-07-01"),
          },
          "2026-07-01",
          "2026-09-30",
        ),
      ).toEqual(["2026-07-15", "2026-08-15", "2026-09-15"]);
    });

    it("skips months where the day does not exist", () => {
      // day 31 exists in Jul and Aug but not Sep
      expect(
        run(
          {
            frequency: "MONTHLY",
            dayOfMonth: 31,
            startDate: toDateOnly("2026-07-01"),
          },
          "2026-07-01",
          "2026-09-30",
        ),
      ).toEqual(["2026-07-31", "2026-08-31"]);
    });

    it("honors a two-month interval", () => {
      expect(
        run(
          {
            frequency: "MONTHLY",
            interval: 2,
            dayOfMonth: 10,
            startDate: toDateOnly("2026-07-10"),
          },
          "2026-07-01",
          "2026-10-31",
        ),
      ).toEqual(["2026-07-10", "2026-09-10"]);
    });
  });
});
