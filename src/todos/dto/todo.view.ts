import { ApiProperty } from "@nestjs/swagger";
import { LabelView } from "../../labels/dto/label.view";

/** A todo as the API returns it (a list row has no `description`). */
export class TodoView {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiProperty({ type: String })
  ownerUserId!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description: "Only on a single todo, not in a list.",
  })
  description?: string | null;

  @ApiProperty({
    type: String,
    format: "date-time",
    nullable: true,
    description:
      "The day it is due (midnight UTC of that date); null = backlog.",
  })
  dueDate!: string | null;

  @ApiProperty({
    type: "integer",
    description: "1 Low, 2 Medium, 3 High, 4 Urgent.",
  })
  priority!: number;

  @ApiProperty({ type: String, enum: ["OPEN", "DONE"] })
  status!: string;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  completedAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  recurringTodoId!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;

  @ApiProperty({ type: () => [LabelView] })
  labels!: LabelView[];
}

export class TodoPage {
  @ApiProperty({ type: () => [TodoView] })
  items!: TodoView[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: "Pass as cursor for the next page; null on the last one.",
  })
  nextCursor!: string | null;
}
