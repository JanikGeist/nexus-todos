import {
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsDateOnly } from "../../common/is-date-only.decorator";

export class CreateTodoDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  /** The day this todo is assigned to (YYYY-MM-DD). Omit for a backlog item. */
  @ApiPropertyOptional({
    type: String,
    format: "date",
    description:
      "Day the todo is due (YYYY-MM-DD). Today's date comes from nexus_whoami (days are Europe/Berlin). Omit for a backlog item.",
  })
  @IsOptional()
  @IsDateOnly()
  dueDate?: string;

  /** Severity rank: 1=Low, 2=Medium, 3=High, 4=Urgent. */
  @ApiPropertyOptional({ type: "integer" })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(4)
  priority?: number;

  @ApiPropertyOptional({ type: [String], format: "uuid" })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID("4", { each: true })
  labelIds?: string[];
}
