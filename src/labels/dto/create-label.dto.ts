import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsHexColor,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";

export class CreateLabelDto {
  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: 100,
    description: "The label's name; names are unique per user",
  })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: false,
    pattern: "^#[0-9a-fA-F]{6}$",
    description: "Hex color like #22c55e; leave out for none",
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsHexColor()
  color?: string;
}
