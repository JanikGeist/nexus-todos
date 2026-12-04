import { ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsHexColor,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";

export class UpdateLabelDto {
  // IsOptional would also let null through; only undefined may skip validation.
  @ApiPropertyOptional({
    type: String,
    minLength: 1,
    maxLength: 100,
    nullable: false,
    description: "The new name; names are unique per user",
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  /** Pass null to clear the color. */
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    pattern: "^#[0-9a-fA-F]{6}$",
    description: "Hex color like #22c55e; null removes the color",
  })
  @IsOptional()
  @IsHexColor()
  color?: string | null;
}
