import { ApiPropertyOptional, OmitType } from "@nestjs/swagger";
import { IsString, MaxLength, ValidateIf } from "class-validator";
import { UpdateTodoDto } from "./update-todo.dto";

/**
 * Body of `PATCH /:id/fields`, the AI connector's update tool: the same fields
 * as `UpdateTodoDto`, but a description can only be replaced, never cleared
 * (clearing is its own approval-gated route).
 */
export class UpdateTodoFieldsDto extends OmitType(UpdateTodoDto, [
  "description",
] as const) {
  /** Replaces the description; absent leaves it unchanged. Not nullable. */
  @ApiPropertyOptional({ type: String, nullable: false, maxLength: 5000 })
  // IsOptional would also let null through; only undefined may skip validation.
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(5000)
  description?: string;
}
