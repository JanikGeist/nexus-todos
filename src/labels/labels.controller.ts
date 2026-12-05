import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  CurrentIdentity,
  ForwardedIdentityGuard,
  type Identity,
} from "@nexusofconstructs/authz";
import { McpTool } from "@nexusofconstructs/authz/mcp";
import { UuidParam } from "@nexusofconstructs/http";
import { ApiCreatedResponse, ApiOkResponse, ApiParam } from "@nestjs/swagger";
import { LabelDetailView, LabelPage, LabelView } from "./dto/label.view";
import { PageQueryDto } from "../common/page.dto";
import { LabelsService } from "./labels.service";
import { CreateLabelDto } from "./dto/create-label.dto";
import { UpdateLabelDto } from "./dto/update-label.dto";

@Controller("labels")
@UseGuards(ForwardedIdentityGuard)
export class LabelsController {
  constructor(private readonly labels: LabelsService) {}

  @Post()
  @ApiCreatedResponse({ type: LabelView })
  @McpTool({
    name: "label_create",
    description:
      'Creates a todo label (e.g. "Garden"); label names are unique per user, so an existing name is refused with 409 (look in todos_labels first). ' +
      "color is an optional hex color like #22c55e. Use the returned id as labelId or in labelIds of todos_create, todos_update and todos_recurring_create.",
    scope: "todos:write",
  })
  create(@CurrentIdentity() identity: Identity, @Body() dto: CreateLabelDto) {
    return this.labels.create(identity.userId, dto);
  }

  @Get()
  @ApiOkResponse({ type: LabelPage })
  @McpTool({
    name: "labels",
    description:
      "Lists the user's todo labels (id, name, color); use an id as labelId when listing todos. " +
      "Returns { items, nextCursor }; pass nextCursor as cursor for more.",
  })
  list(@CurrentIdentity() identity: Identity, @Query() query: PageQueryDto) {
    return this.labels.list(identity.userId, query);
  }

  @Get(":id")
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ type: LabelDetailView })
  @McpTool({
    name: "label_get",
    description:
      "One of the user's labels by its id (from todos_labels), with todoCount, the number of todos that carry it, and recurringTodoCount.",
  })
  get(@CurrentIdentity() identity: Identity, @UuidParam("id") id: string) {
    return this.labels.get(identity.userId, id);
  }

  @Patch(":id")
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ type: LabelView })
  @McpTool({
    name: "label_rename",
    description:
      "Renames one of the user's labels and/or changes its color (id from todos_labels); only the fields passed change, color null removes the color. " +
      "The label stays on its todos. A name that another label already has is refused with 409.",
    scope: "todos:write",
    destructiveHint: true,
    idempotentHint: true,
  })
  update(
    @CurrentIdentity() identity: Identity,
    @UuidParam("id") id: string,
    @Body() dto: UpdateLabelDto,
  ) {
    return this.labels.update(identity.userId, id, dto);
  }

  @Delete(":id")
  @HttpCode(204)
  @ApiParam({ name: "id", format: "uuid" })
  @McpTool({
    name: "label_delete",
    description:
      "Deletes one of the user's labels (id from todos_labels). The todos that carry it are kept, only without the label. " +
      "The user approves every deletion on an approval page first; if the result says approval is needed, tell them and call this again with the same id once they approved.",
    scope: "todos:write",
    sensitive: true,
    preview: {
      path: "/api/todos/labels/{id}",
      title: "name",
      details: ["todoCount", "recurringTodoCount"],
    },
    destructiveHint: true,
    idempotentHint: true,
  })
  delete(@CurrentIdentity() identity: Identity, @UuidParam("id") id: string) {
    return this.labels.delete(identity.userId, id);
  }
}
