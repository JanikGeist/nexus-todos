import { ApiProperty } from "@nestjs/swagger";
import { LabelView } from "../../labels/dto/label.view";

/** A repeating todo (template) as the API returns it. */
export class RecurringTodoView {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiProperty({ type: String })
  ownerUserId!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: "integer", description: "1 Low … 4 Urgent." })
  priority!: number;

  @ApiProperty({ type: String, enum: ["DAILY", "WEEKLY", "MONTHLY"] })
  frequency!: string;

  @ApiProperty({ type: "integer" })
  interval!: number;

  @ApiProperty({
    type: [Number],
    description: "Weekdays, 0 = Sunday … 6 = Saturday (WEEKLY).",
  })
  byWeekday!: number[];

  @ApiProperty({ type: "integer", nullable: true })
  dayOfMonth!: number | null;

  @ApiProperty({ type: String, format: "date-time" })
  startDate!: string;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  endDate!: string | null;

  @ApiProperty({ type: Boolean })
  active!: boolean;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  lastMaterializedDate!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;

  @ApiProperty({ type: () => [LabelView] })
  labels!: LabelView[];
}

export class RecurringTodoPage {
  @ApiProperty({ type: () => [RecurringTodoView] })
  items!: RecurringTodoView[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: "Pass as cursor for the next page; null on the last one.",
  })
  nextCursor!: string | null;
}
