import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsUUID,
} from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

/** One approval may cover at most this many todos (TKT-102). */
export const MAX_BATCH_DELETE = 20;

export class BatchDeleteTodosDto {
  /** The todos to delete: all of them, or none if one isn't the caller's. */
  @ApiProperty({
    type: [String],
    format: "uuid",
    minItems: 1,
    maxItems: MAX_BATCH_DELETE,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BATCH_DELETE)
  @ArrayUnique()
  @IsUUID("4", { each: true })
  ids!: string[];
}
