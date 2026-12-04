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

export class UpdateTodoDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title?: string;

  /** Pass null to clear the description. */
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  /** Pass null to move the todo back to the backlog (no due date). */
  @ApiPropertyOptional({
    type: String,
    format: "date",
    nullable: true,
    description:
      "Day the todo is due (YYYY-MM-DD), or null for the backlog. Today's date comes from nexus_whoami (days are Europe/Berlin).",
  })
  @IsOptional()
  @IsDateOnly()
  dueDate?: string | null;

  /** Severity rank: 1=Low, 2=Medium, 3=High, 4=Urgent. */
  @ApiPropertyOptional({ type: "integer" })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(4)
  priority?: number;

  /** Replaces the todo's label set entirely. */
  @ApiPropertyOptional({ type: [String], format: "uuid" })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID("4", { each: true })
  labelIds?: string[];
}
