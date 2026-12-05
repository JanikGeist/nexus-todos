import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  HttpCode,
  ParseBoolPipe,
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
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
} from "@nestjs/swagger";
import {
  RecurringTodoPage,
  RecurringTodoView,
} from "./dto/recurring-todo.view";
import { RecurringService } from "./recurring.service";
import { PageQueryDto } from "../common/page.dto";
import { CreateRecurringTodoDto } from "./dto/create-recurring-todo.dto";
import { UpdateRecurringTodoDto } from "./dto/update-recurring-todo.dto";

@Controller("recurring")
@UseGuards(ForwardedIdentityGuard)
export class RecurringController {
  constructor(private readonly recurring: RecurringService) {}

  @Post()
  @ApiCreatedResponse({ type: RecurringTodoView })
  @McpTool({
    name: "recurring_create",
    description:
      "Creates a repeating todo (a template): the service then creates one todo per matching day, today and the next two weeks at once and later every night. " +
      'Use it for "every Monday take out the trash"; for a single todo use todos_create. ' +
      "frequency is DAILY, WEEKLY (needs byWeekday) or MONTHLY (needs dayOfMonth); interval repeats every N periods (default 1). " +
      "byWeekday uses 0 = Sunday, 1 = Monday … 6 = Saturday. Examples: every Monday = WEEKLY + byWeekday [1]; Mon/Wed/Fri = WEEKLY + [1,3,5]; every other week on Friday = WEEKLY + interval 2 + [5]; " +
      "the 1st of every month = MONTHLY + dayOfMonth 1 (months without that day are skipped); every day = DAILY. " +
      "startDate is the first day it may produce a todo (YYYY-MM-DD, Europe/Berlin; today's date comes from nexus_whoami), endDate optionally the last. " +
      "priority is 1 = Low … 4 = Urgent (default 2); labelIds are ids from todos_labels. Returns the template; see todos_recurring_list for the user's existing ones before adding a duplicate.",
    scope: "todos:write",
  })
  create(
    @CurrentIdentity() identity: Identity,
    @Body() dto: CreateRecurringTodoDto,
  ) {
    return this.recurring.create(identity.userId, dto);
  }

  @Get()
  @ApiOkResponse({ type: RecurringTodoPage })
  @McpTool({
    name: "recurring_list",
    description:
      "Lists the user's repeating todos (templates) with their rule (frequency, interval, byWeekday, dayOfMonth, startDate, endDate), labels and whether they are active; newest first. " +
      "Returns { items, nextCursor }: pass nextCursor as cursor for more. Use an id for todos_recurring_get, todos_recurring_pause or todos_recurring_delete.",
  })
  list(@CurrentIdentity() identity: Identity, @Query() query: PageQueryDto) {
    return this.recurring.list(identity.userId, query);
  }

  @Get(":id")
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ type: RecurringTodoView })
  @McpTool({
    name: "recurring_get",
    description:
      "One of the user's repeating todos by its id (from todos_recurring_list), with its rule, labels and active flag.",
  })
  get(@CurrentIdentity() identity: Identity, @UuidParam("id") id: string) {
    return this.recurring.get(identity.userId, id);
  }

  @Patch(":id")
  @ApiParam({ name: "id", format: "uuid" })
  update(
    @CurrentIdentity() identity: Identity,
    @UuidParam("id") id: string,
    @Body() dto: UpdateRecurringTodoDto,
  ) {
    return this.recurring.update(identity.userId, id, dto);
  }

  /** The AI connector's way to stop a repeating todo: PATCH carries many more fields. */
  @Post(":id/pause")
  @HttpCode(200)
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ type: RecurringTodoView })
  @McpTool({
    name: "recurring_pause",
    description:
      "Pauses one of the user's repeating todos (id from todos_recurring_list): no new todos are created from it, and its open todos from today on are removed (todos already done or overdue stay; open todos the user edited are removed too). " +
      'Use it for "stop the weekly gym todo" when it may come back; todos_recurring_delete removes the template itself. ' +
      "The user approves every pause on an approval page first; if the result says approval is needed, tell them and call this again with the same id once they approved.",
    scope: "todos:write",
    sensitive: true,
    preview: {
      path: "/api/todos/recurring/{id}",
      title: "title",
      details: ["frequency", "interval", "byWeekday", "dayOfMonth", "active"],
    },
    destructiveHint: true,
    idempotentHint: true,
  })
  pause(@CurrentIdentity() identity: Identity, @UuidParam("id") id: string) {
    return this.recurring.pause(identity.userId, id);
  }

  @Delete(":id")
  @HttpCode(204)
  @ApiParam({ name: "id", format: "uuid" })
  @ApiQuery({ name: "purgeFuture", type: Boolean, required: false })
  @McpTool({
    name: "recurring_delete",
    description:
      "Deletes one of the user's repeating todos (the template, id from todos_recurring_list) for good, so nothing new is created. " +
      "Todos it already created stay as ordinary todos; pass purgeFuture=true to also delete its open todos from today on (done and overdue ones stay; open todos the user edited are removed too). To stop it only for now, use todos_recurring_pause. " +
      "The user approves every deletion on an approval page first; if the result says approval is needed, tell them and call this again with the same arguments once they approved.",
    scope: "todos:write",
    sensitive: true,
    preview: {
      path: "/api/todos/recurring/{id}",
      title: "title",
      details: ["frequency", "interval", "byWeekday", "dayOfMonth", "active"],
    },
    destructiveHint: true,
    idempotentHint: true,
  })
  delete(
    @CurrentIdentity() identity: Identity,
    @UuidParam("id") id: string,
    @Query("purgeFuture", new DefaultValuePipe(false), ParseBoolPipe)
    purgeFuture: boolean,
  ) {
    return this.recurring.delete(identity.userId, id, purgeFuture);
  }
}
