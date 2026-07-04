import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ForwardedIdentityGuard } from "../authz/forwarded-identity.guard";
import { CurrentIdentity } from "../authz/identity.decorator";
import type { Identity } from "../authz/identity";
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
  list(@CurrentIdentity() identity: Identity) {
    return this.labels.list(identity.userId);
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
