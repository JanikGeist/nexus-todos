import { Type } from "class-transformer";
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from "class-validator";

export class QueryTodosDto {
  /** Exact day filter (YYYY-MM-DD). Mutually usable with status/priority/labelId. */
  @IsOptional()
  @IsDateString()
  day?: string;

  /** Range start (inclusive, YYYY-MM-DD). */
  @IsOptional()
  @IsDateString()
  from?: string;

  /** Range end (inclusive, YYYY-MM-DD). */
  @IsOptional()
  @IsDateString()
  to?: string;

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
