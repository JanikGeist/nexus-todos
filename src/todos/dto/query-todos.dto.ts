import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { IsDateOnly } from "../../common/is-date-only.decorator";
import { PageQueryDto } from "../../common/page.dto";

export class QueryTodosDto extends PageQueryDto {
  /** Exact day filter (YYYY-MM-DD). Mutually usable with status/priority/labelId. */
  @IsOptional()
  @IsDateOnly()
  day?: string;

  /** Range start (inclusive, YYYY-MM-DD). */
  @IsOptional()
  @IsDateOnly()
  from?: string;

  /** Range end (inclusive, YYYY-MM-DD). */
  @IsOptional()
  @IsDateOnly()
  to?: string;

  /** true: only todos without a due day (the backlog); false: only dated ones. */
  @IsOptional()
  @Transform(({ value }) =>
    value === "true" ? true : value === "false" ? false : value,
  )
  @IsBoolean()
  undated?: boolean;

  /** Only todos finished on or after this Europe/Berlin day (YYYY-MM-DD). Implies DONE. */
  @IsOptional()
  @IsDateOnly()
  completedFrom?: string;

  /** Only todos finished on or before this Europe/Berlin day (YYYY-MM-DD, inclusive). Implies DONE. */
  @IsOptional()
  @IsDateOnly()
  completedTo?: string;

  /** Words to find in the title or the description (case and accent insensitive). */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/\S/, { message: "q must not be blank" })
  q?: string;

  @IsOptional()
  @IsIn(["OPEN", "DONE"])
  status?: "OPEN" | "DONE";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4)
  priority?: number;

  @IsOptional()
  @IsUUID("4")
  labelId?: string;
}
