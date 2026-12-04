import { Type } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from "class-validator";
import { IsDateOnly } from "../../common/is-date-only.decorator";

export type Frequency = "DAILY" | "WEEKLY" | "MONTHLY";

// Optional fields use ValidateIf, not IsOptional: only undefined may skip
// validation, a null is a 400 (it would otherwise reach the database).
const notUndefined = (_: unknown, value: unknown) => value !== undefined;

export class CreateRecurringTodoDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: 255 })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title!: string;

  @ApiPropertyOptional({ type: String, maxLength: 5000, nullable: false })
  @ValidateIf(notUndefined)
  @IsString()
  @MaxLength(5000)
  description?: string;

  /** Severity rank: 1=Low, 2=Medium, 3=High, 4=Urgent (default 2). */
  @ApiPropertyOptional({
    type: "integer",
    minimum: 1,
    maximum: 4,
    nullable: false,
    description: "1 = Low, 2 = Medium, 3 = High, 4 = Urgent (default 2)",
  })
  @ValidateIf(notUndefined)
  @IsInt()
  @Min(1)
  @Max(4)
  priority?: number;

  @ApiProperty({
    type: String,
    enum: ["DAILY", "WEEKLY", "MONTHLY"],
    description:
      "DAILY needs nothing more; WEEKLY needs byWeekday; MONTHLY needs dayOfMonth",
  })
  @IsIn(["DAILY", "WEEKLY", "MONTHLY"])
  frequency!: Frequency;

  /** Repeat every N periods of the chosen frequency (default 1). */
  @ApiPropertyOptional({
    type: "integer",
    minimum: 1,
    maximum: 365,
    nullable: false,
    description:
      "Repeat every N days / weeks / months (default 1; 2 with WEEKLY is every other week)",
  })
  @ValidateIf(notUndefined)
  @IsInt()
  @Min(1)
  @Max(365)
  interval?: number;

  /** Days of week (0=Sunday … 6=Saturday). Required for WEEKLY. */
  @ApiPropertyOptional({
    type: "array",
    items: { type: "integer", minimum: 0, maximum: 6 },
    uniqueItems: true,
    nullable: false,
    description:
      "Weekdays, 0 = Sunday, 1 = Monday … 6 = Saturday. Required for WEEKLY (e.g. [1] every Monday, [1,3,5] Mon/Wed/Fri)",
  })
  @ValidateIf(notUndefined)
  @IsArray()
  @ArrayUnique()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  byWeekday?: number[];

  /** Day of month (1-31). Required for MONTHLY. */
  @ApiPropertyOptional({
    type: "integer",
    minimum: 1,
    maximum: 31,
    nullable: false,
    description:
      "Day of the month (1-31). Required for MONTHLY; months without that day (e.g. the 31st) are skipped",
  })
  @ValidateIf(notUndefined)
  @IsInt()
  @Min(1)
  @Max(31)
  dayOfMonth?: number;

  @ApiProperty({
    type: String,
    format: "date",
    description:
      "First day the rule may produce a todo (YYYY-MM-DD, Europe/Berlin; today's date comes from nexus_whoami)",
  })
  @IsDateOnly()
  startDate!: string;

  @ApiPropertyOptional({
    type: String,
    format: "date",
    description:
      "Last day (YYYY-MM-DD, not before startDate); leave out to repeat forever",
  })
  @IsOptional()
  @IsDateOnly()
  endDate?: string;

  @ApiPropertyOptional({
    type: [String],
    format: "uuid",
    nullable: false,
    description: "Ids from todos_labels; every generated todo gets them",
  })
  @ValidateIf(notUndefined)
  @IsArray()
  @ArrayUnique()
  @IsUUID("4", { each: true })
  labelIds?: string[];
}
