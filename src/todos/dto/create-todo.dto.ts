import {
  ArrayUnique,
  IsArray,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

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
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  /** Severity rank: 1=Low, 2=Medium, 3=High, 4=Urgent. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(4)
  priority?: number;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID("4", { each: true })
  labelIds?: string[];
}
