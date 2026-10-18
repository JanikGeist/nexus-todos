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
import { McpTool } from "@janikgeist/nexus-authz/mcp";
import { PageQueryDto } from "../common/page.dto";
import { LabelsService } from "./labels.service";
import { CreateLabelDto } from "./dto/create-label.dto";
import { UpdateLabelDto } from "./dto/update-label.dto";

@Controller("labels")
@UseGuards(ForwardedIdentityGuard)
export class LabelsController {
  constructor(private readonly labels: LabelsService) {}

  @Post()
  create(@CurrentIdentity() identity: Identity, @Body() dto: CreateLabelDto) {
    return this.labels.create(identity.userId, dto);
  }

  @Get()
  @McpTool({
    name: "labels",
    description:
      "Lists the user's todo labels (id, name, color); use an id as labelId when listing todos. " +
      "Returns { items, nextCursor }; pass nextCursor as cursor for more.",
  })
  list(@CurrentIdentity() identity: Identity, @Query() query: PageQueryDto) {
    return this.labels.list(identity.userId, query);
  }

  @Patch(":id")
  update(
    @CurrentIdentity() identity: Identity,
    @Param("id") id: string,
    @Body() dto: UpdateLabelDto,
  ) {
    return this.labels.update(identity.userId, id, dto);
  }

  @Delete(":id")
  @HttpCode(204)
  delete(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.labels.delete(identity.userId, id);
  }
}
