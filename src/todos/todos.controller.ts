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
import { ForwardedIdentityGuard } from "../authz/forwarded-identity.guard";
import { CurrentIdentity } from "../authz/identity.decorator";
import type { Identity } from "../authz/identity";
import { TodosService } from "./todos.service";
import { CreateTodoDto } from "./dto/create-todo.dto";
import { UpdateTodoDto } from "./dto/update-todo.dto";
import { QueryTodosDto } from "./dto/query-todos.dto";

@Controller("todos")
@UseGuards(ForwardedIdentityGuard)
export class TodosController {
  constructor(private readonly todos: TodosService) {}

  @Post()
  create(@CurrentIdentity() identity: Identity, @Body() dto: CreateTodoDto) {
    return this.todos.create(identity.userId, dto);
  }

  @Get()
  list(@CurrentIdentity() identity: Identity, @Query() query: QueryTodosDto) {
    return this.todos.list(identity.userId, query);
  }

  @Get(":id")
  get(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.todos.get(identity.userId, id);
  }

  @Patch(":id")
  update(
    @CurrentIdentity() identity: Identity,
    @Param("id") id: string,
    @Body() dto: UpdateTodoDto,
  ) {
    return this.todos.update(identity.userId, id, dto);
  }

  @Delete(":id")
  @HttpCode(204)
  delete(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.todos.delete(identity.userId, id);
  }

  @Post(":id/complete")
  complete(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.todos.complete(identity.userId, id);
  }

  @Post(":id/uncomplete")
  uncomplete(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.todos.uncomplete(identity.userId, id);
  }
}
