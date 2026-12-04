import { ApiPropertyOptional } from "@nestjs/swagger";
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
  @ApiPropertyOptional({
    type: String,
    format: "date",
    description:
      "Exact due day (YYYY-MM-DD), not together with from/to. Today's date comes from nexus_whoami (days are Europe/Berlin).",
  })
  @IsOptional()
  @IsDateOnly()
  day?: string;

  /** Range start (inclusive, YYYY-MM-DD). */
  @ApiPropertyOptional({
    type: String,
    format: "date",
    description:
      "First due day of a range (YYYY-MM-DD, inclusive). Today's date comes from nexus_whoami (days are Europe/Berlin).",
  })
  @IsOptional()
  @IsDateOnly()
  from?: string;

  /** Range end (inclusive, YYYY-MM-DD). */
  @ApiPropertyOptional({
    type: String,
    format: "date",
    description:
      "Last due day of a range (YYYY-MM-DD, inclusive). Today's date comes from nexus_whoami (days are Europe/Berlin).",
  })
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
  @ApiPropertyOptional({
    type: String,
    format: "date",
    description:
      "Only todos finished on or after this day (YYYY-MM-DD); implies DONE. Today's date comes from nexus_whoami (days are Europe/Berlin).",
  })
  @IsOptional()
  @IsDateOnly()
  completedFrom?: string;

  /** Only todos finished on or before this Europe/Berlin day (YYYY-MM-DD, inclusive). Implies DONE. */
  @ApiPropertyOptional({
    type: String,
    format: "date",
    description:
      "Only todos finished on or before this day (YYYY-MM-DD, inclusive); implies DONE. Today's date comes from nexus_whoami (days are Europe/Berlin).",
  })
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
