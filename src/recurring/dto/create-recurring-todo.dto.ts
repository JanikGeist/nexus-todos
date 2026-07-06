import { Type } from "class-transformer";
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
} from "class-validator";
import { IsDateOnly } from "../../common/is-date-only.decorator";

export type Frequency = "DAILY" | "WEEKLY" | "MONTHLY";

export class CreateRecurringTodoDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(4)
  priority?: number;

  @IsIn(["DAILY", "WEEKLY", "MONTHLY"])
  frequency!: Frequency;

  /** Repeat every N periods of the chosen frequency (default 1). */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  interval?: number;

  /** Days of week (0=Sunday … 6=Saturday). Required for WEEKLY. */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  byWeekday?: number[];

  /** Day of month (1-31). Required for MONTHLY. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  dayOfMonth?: number;

  @IsDateOnly()
  startDate!: string;

  @IsOptional()
  @IsDateOnly()
  endDate?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID("4", { each: true })
  labelIds?: string[];
}
