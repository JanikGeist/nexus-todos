import { registerDecorator, type ValidationOptions } from "class-validator";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * True when `value` is a calendar date in strict `YYYY-MM-DD` form. Unlike
 * `@IsDateString()`, this rejects full ISO datetimes (which would break
 * `toDateOnly()`), and it rejects impossible dates like `2026-02-31` by
 * round-tripping through UTC midnight.
 */
export function isDateOnly(value: unknown): boolean {
  if (typeof value !== "string" || !DATE_ONLY.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return false;
  return d.toISOString().slice(0, 10) === value;
}

/** Validates a strict `YYYY-MM-DD` date string (no time component). */
export function IsDateOnly(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      name: "isDateOnly",
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: unknown) => isDateOnly(value),
        defaultMessage: () =>
          `${propertyName} must be a valid date in YYYY-MM-DD format`,
      },
    });
  };
}
