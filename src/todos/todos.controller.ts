import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  CurrentIdentity,
  ForwardedIdentityGuard,
  type Identity,
} from "@janikgeist/nexus-authz";
import { ApiParam } from "@nestjs/swagger";
import { McpTool } from "@janikgeist/nexus-authz/mcp";
import { TodosService } from "./todos.service";
import { CreateTodoDto } from "./dto/create-todo.dto";
import { UpdateTodoDto } from "./dto/update-todo.dto";
import { QueryTodosDto } from "./dto/query-todos.dto";

// Traefik strips the whole `/api/todos` prefix, so the primary todos resource
// is mounted at the root (`/api/todos` → list). Todo ids are UUIDs; the `:id`
// routes are constrained to a UUID shape so the sibling controllers served
// under the same stripped prefix (/labels, /recurring, /health) are never
// captured as an id, regardless of controller registration order.
const ID =
  ":id([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})";

@Controller("")
@UseGuards(ForwardedIdentityGuard)
export class TodosController {
  constructor(private readonly todos: TodosService) {}

  @Post()
  create(@CurrentIdentity() identity: Identity, @Body() dto: CreateTodoDto) {
    return this.todos.create(identity.userId, dto);
  }

  @Get()
  @McpTool({
    name: "list",
    description:
      "Lists the user's todos. Filter by day (YYYY-MM-DD, the day a todo is due), by a from/to range, by status (OPEN or DONE), by priority (1 = highest, 4 = lowest) or by labelId. " +
      "For today's todos pass day=<today>; for overdue ones pass to=<yesterday> and status=OPEN. Days are Europe/Berlin.",
  })
  list(@CurrentIdentity() identity: Identity, @Query() query: QueryTodosDto) {
    return this.todos.list(identity.userId, query);
  }

  @Get(ID)
  @ApiParam({ name: "id", format: "uuid" })
  @McpTool({
    name: "get",
    description: "One of the user's todos by its id, with its labels.",
  })
  get(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.todos.get(identity.userId, id);
  }

  @Patch(ID)
  update(
    @CurrentIdentity() identity: Identity,
    @Param("id") id: string,
    @Body() dto: UpdateTodoDto,
  ) {
    return this.todos.update(identity.userId, id, dto);
  }

  @Delete(ID)
  @HttpCode(204)
  delete(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.todos.delete(identity.userId, id);
  }

  @Post(`${ID}/complete`)
  complete(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.todos.complete(identity.userId, id);
  }

  @Post(`${ID}/uncomplete`)
  uncomplete(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.todos.uncomplete(identity.userId, id);
  }
}
