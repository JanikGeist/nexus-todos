import { ApiProperty } from "@nestjs/swagger";

/** A label as the API returns it. */
export class LabelView {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiProperty({ type: String })
  ownerUserId!: string;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: String, nullable: true, description: "Hex color." })
  color!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;
}

/** `GET /labels/:id`: a label with how many todos use it. */
export class LabelDetailView extends LabelView {
  @ApiProperty({ type: "integer" })
  todoCount!: number;

  @ApiProperty({ type: "integer" })
  recurringTodoCount!: number;
}

export class LabelPage {
  @ApiProperty({ type: () => [LabelView] })
  items!: LabelView[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: "Pass as cursor for the next page; null on the last one.",
  })
  nextCursor!: string | null;
}
