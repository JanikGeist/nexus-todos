import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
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
