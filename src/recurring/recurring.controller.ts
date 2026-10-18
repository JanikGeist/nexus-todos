import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  HttpCode,
  Param,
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
} from "@janikgeist/nexus-authz";
import { RecurringService } from "./recurring.service";
import { PageQueryDto } from "../common/page.dto";
import { CreateRecurringTodoDto } from "./dto/create-recurring-todo.dto";
import { UpdateRecurringTodoDto } from "./dto/update-recurring-todo.dto";

@Controller("recurring")
@UseGuards(ForwardedIdentityGuard)
export class RecurringController {
  constructor(private readonly recurring: RecurringService) {}

  @Post()
  create(
    @CurrentIdentity() identity: Identity,
    @Body() dto: CreateRecurringTodoDto,
  ) {
    return this.recurring.create(identity.userId, dto);
  }

  @Get()
  list(@CurrentIdentity() identity: Identity, @Query() query: PageQueryDto) {
    return this.recurring.list(identity.userId, query);
  }

  @Get(":id")
  get(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.recurring.get(identity.userId, id);
  }

  @Patch(":id")
  update(
    @CurrentIdentity() identity: Identity,
    @Param("id") id: string,
    @Body() dto: UpdateRecurringTodoDto,
  ) {
    return this.recurring.update(identity.userId, id, dto);
  }

  @Delete(":id")
  @HttpCode(204)
  delete(
    @CurrentIdentity() identity: Identity,
    @Param("id") id: string,
    @Query("purgeFuture", new DefaultValuePipe(false), ParseBoolPipe)
    purgeFuture: boolean,
  ) {
    return this.recurring.delete(identity.userId, id, purgeFuture);
  }
}
