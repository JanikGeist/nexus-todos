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
import { UuidParam } from "@nexusofconstructs/http";
import {
  CurrentIdentity,
  ForwardedIdentityGuard,
  type Identity,
} from "@nexusofconstructs/authz";
import { ApiCreatedResponse, ApiOkResponse, ApiParam } from "@nestjs/swagger";
import { TodoPage, TodoView } from "./dto/todo.view";
import { McpTool } from "@nexusofconstructs/authz/mcp";
import { TodosService } from "./todos.service";
import { CreateTodoDto } from "./dto/create-todo.dto";
import { UpdateTodoDto } from "./dto/update-todo.dto";
import { UpdateTodoFieldsDto } from "./dto/update-todo-fields.dto";
import { QueryTodosDto } from "./dto/query-todos.dto";
import { BatchDeleteTodosDto } from "./dto/batch-delete-todos.dto";

// Traefik strips the whole `/api/todos` prefix, so the primary todos resource
// is mounted at the root (`/api/todos` → list). Todo ids are UUIDs; the `:id`
// routes are constrained to a UUID shape so the sibling controllers served
// under the same stripped prefix (/labels, /recurring, /health) are never
// captured as an id, regardless of controller registration order.
const ID = ":id";

@Controller("")
@UseGuards(ForwardedIdentityGuard)
export class TodosController {
  constructor(private readonly todos: TodosService) {}

  @Post()
  @ApiCreatedResponse({ type: TodoView })
  @McpTool({
    name: "create",
    description:
      "Creates a todo for the user. dueDate is the day it is due (YYYY-MM-DD, Europe/Berlin; today's date comes from nexus_whoami); leave it out for a backlog item without a day. " +
      "A todo due today also sends the user a push notification. " +
      "priority is 1 = Low, 2 = Medium, 3 = High, 4 = Urgent (default 2). labelIds are ids from todos_labels. " +
      "For repeating todos (every Monday, every month) use todos_recurring_create instead. " +
      "Groceries and shopping items belong in meals_shopping_add, not here.",
    scope: "todos:write",
  })
  create(@CurrentIdentity() identity: Identity, @Body() dto: CreateTodoDto) {
    return this.todos.create(identity.userId, dto);
  }

  @Get()
  @ApiOkResponse({ type: TodoPage })
  @McpTool({
    name: "list",
    description:
      'Lists the user\'s todos. Find a todo by words in its title or description with q (case and accent insensitive, e.g. q=steuer finds "Steuererklärung"). ' +
      "Filter by day (YYYY-MM-DD, the day a todo is due; not together with from/to), by a from/to range of due days, by undated=true (only backlog todos without a due day), " +
      "by status (OPEN or DONE; pass status=OPEN unless the user asks for finished todos, otherwise both come back), by priority (1 = Low, 2 = Medium, 3 = High, 4 = Urgent) or by labelId. " +
      'To see what was finished, pass completedFrom and/or completedTo (YYYY-MM-DD, inclusive): "what did I finish yesterday" is completedFrom=completedTo=<yesterday>; these list finished todos newest first and can\'t be combined with status=OPEN. ' +
      "For today's todos pass day=<today>; for overdue ones pass to=<yesterday> and status=OPEN. Days are Europe/Berlin (call nexus_whoami for today's date). " +
      "Returns { items, nextCursor }: at most limit todos (default 50, max 200), without their description (todos_get has it); when nextCursor is not null, pass it as cursor for the next page.",
  })
  list(@CurrentIdentity() identity: Identity, @Query() query: QueryTodosDto) {
    return this.todos.list(identity.userId, query);
  }

  @Get(ID)
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ type: TodoView })
  @McpTool({
    name: "get",
    description:
      "One of the user's todos by its id, with its labels and description. Only needed for an id from elsewhere or to read the description: todos_list returns todos without their description.",
  })
  get(@CurrentIdentity() identity: Identity, @UuidParam("id") id: string) {
    return this.todos.get(identity.userId, id);
  }

  /** The web app's update: `description: null` clears the description. */
  @Patch(ID)
  @ApiParam({ name: "id", format: "uuid" })
  update(
    @CurrentIdentity() identity: Identity,
    @UuidParam("id") id: string,
    @Body() dto: UpdateTodoDto,
  ) {
    return this.todos.update(identity.userId, id, dto);
  }

  @Patch(`${ID}/fields`)
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ type: TodoView })
  @McpTool({
    name: "update",
    description:
      "Changes one of the user's todos; only the fields passed change. dueDate is YYYY-MM-DD, or null to move the todo to the backlog; " +
      "description replaces the text but cannot be cleared here (use todos_clear_description); priority is 1 = Low … 4 = Urgent; labelIds replaces all labels (ids from todos_labels).",
    scope: "todos:write",
    destructiveHint: true,
    idempotentHint: true,
  })
  updateFields(
    @CurrentIdentity() identity: Identity,
    @UuidParam("id") id: string,
    @Body() dto: UpdateTodoFieldsDto,
  ) {
    return this.todos.update(identity.userId, id, dto);
  }

  @Post(`${ID}/description/clear`)
  @HttpCode(200)
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ type: TodoView })
  @McpTool({
    name: "clear_description",
    description:
      "Clears the description of one of the user's todos. The user approves every clearing on an approval page first; " +
      "if the result says approval is needed, tell them and call this again with the same id once they approved. " +
      "To replace the description with other text, use todos_update.",
    scope: "todos:write",
    sensitive: true,
    preview: {
      path: "/api/todos/{id}",
      title: "title",
      details: ["description", "dueDate"],
    },
    destructiveHint: true,
    idempotentHint: true,
  })
  clearDescription(
    @CurrentIdentity() identity: Identity,
    @UuidParam("id") id: string,
  ) {
    return this.todos.clearDescription(identity.userId, id);
  }

  @Delete(ID)
  @HttpCode(204)
  @ApiParam({ name: "id", format: "uuid" })
  @McpTool({
    name: "delete",
    description:
      "Deletes one of the user's todos for good. The user approves every deletion on an approval page first; " +
      "if the result says approval is needed, tell them and call this again with the same id once they approved. " +
      "To delete several todos, use todos_delete_many instead: one approval for all of them.",
    scope: "todos:write",
    sensitive: true,
    preview: { path: "/api/todos/{id}", title: "title", details: ["dueDate"] },
    destructiveHint: true,
    idempotentHint: true,
  })
  delete(@CurrentIdentity() identity: Identity, @UuidParam("id") id: string) {
    return this.todos.delete(identity.userId, id);
  }

  @Post("batch-delete")
  @HttpCode(204)
  @McpTool({
    name: "delete_many",
    description:
      "Deletes several of the user's todos (up to 20) for good, all or none: if one id isn't theirs, nothing is deleted. " +
      "The user approves the whole list once on an approval page; if the result says approval is needed, tell them and " +
      "call this again with exactly the same ids once they approved. For a single todo use todos_delete.",
    scope: "todos:write",
    sensitive: true,
    preview: {
      path: "/api/todos/{ids}",
      title: "title",
      details: ["dueDate"],
    },
    destructiveHint: true,
    idempotentHint: false,
  })
  deleteMany(
    @CurrentIdentity() identity: Identity,
    @Body() dto: BatchDeleteTodosDto,
  ) {
    return this.todos.deleteMany(identity.userId, dto.ids);
  }

  @Post(`${ID}/complete`)
  @ApiParam({ name: "id", format: "uuid" })
  @ApiCreatedResponse({ type: TodoView })
  @McpTool({
    name: "complete",
    description:
      "Marks one of the user's todos as done. Does nothing if it is already done, so repeating it is safe.",
    scope: "todos:write",
    destructiveHint: false,
    idempotentHint: true,
  })
  complete(@CurrentIdentity() identity: Identity, @UuidParam("id") id: string) {
    return this.todos.complete(identity.userId, id);
  }

  @Post(`${ID}/uncomplete`)
  @ApiParam({ name: "id", format: "uuid" })
  @ApiCreatedResponse({ type: TodoView })
  @McpTool({
    name: "uncomplete",
    description:
      "Marks one of the user's done todos as open again. Does nothing if it is already open.",
    scope: "todos:write",
    destructiveHint: false,
    idempotentHint: true,
  })
  uncomplete(
    @CurrentIdentity() identity: Identity,
    @UuidParam("id") id: string,
  ) {
    return this.todos.uncomplete(identity.userId, id);
  }
}
